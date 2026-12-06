#!/usr/bin/env node
/**
 * 构建 Studio 手机版 APK —— 不用 Gradle。
 *
 * 【为什么手写这条流水线】
 * 本机访问不了 dl.google.com，Android Gradle Plugin 拉不下来。
 * 但 SDK 里的命令行工具（aapt2 / d8 / zipalign / apksigner）都在，
 * 足够把纯 framework 的 App 编出来。代价是不能用 AndroidX，
 * 所以 Java 侧只依赖 android.jar 里的类。
 *
 * 流水线：
 *   1. aapt2 compile   res/ → .flat
 *   2. aapt2 link      .flat + assets → 未签名的 base APK（含 R.java）
 *   3. javac           Java 源码 + R.java → .class
 *   4. d8              .class → classes.dex
 *   5. 打包            classes.dex 塞回 APK
 *   6. zipalign        4 字节对齐（Android 要求的）
 *   7. apksigner       签名
 *
 * 用法：
 *   node android/build-apk.mjs            构建 debug（自签名，可直接装）
 *   node android/build-apk.mjs --release  构建 release
 *
 * 工具链路径通过环境变量或默认值指定：
 *   ANDROID_SDK   SDK 根目录（默认 tmp/apk-build/sdk）
 *   JAVA_HOME     JDK 根目录（默认 tmp/apk-build/jdk/jdk-21.0.2）
 */
import { spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, '..')

const SDK = process.env.ANDROID_SDK || join(ROOT, 'tmp', 'apk-build', 'sdk')
const JAVA_HOME = process.env.JAVA_HOME || join(ROOT, 'tmp', 'apk-build', 'jdk', 'jdk-21.0.2')
const BUILD_TOOLS = join(SDK, 'build-tools', 'android-R')
const PLATFORM = join(SDK, 'platforms', 'android-R', 'android.jar')
const JAVA = join(JAVA_HOME, 'bin', 'java.exe')
const JAVAC = join(JAVA_HOME, 'bin', 'javac.exe')

const APP = join(HERE, 'app')
const SRC = join(APP, 'src', 'main')
const MANIFEST = join(SRC, 'AndroidManifest.xml')
const OUT = join(ROOT, 'tmp', 'apk-out')

const release = process.argv.includes('--release')
const buildType = release ? 'release' : 'debug'

/* ── 工具定位 ───────────────────────────────────────────── */

function tool(name) {
  const exe = name.endsWith('.exe') || name.endsWith('.bat') ? name : name + '.exe'
  const p = join(BUILD_TOOLS, exe)
  if (!existsSync(p)) throw new Error(`找不到 ${exe}，检查 ${BUILD_TOOLS}`)
  return p
}

/** 跑一个命令；失败就把输出全打出来，方便看是哪一步断的 */
function run(cmd, args, opts = {}) {
  // .bat / .cmd 必须经 cmd.exe 转交：Windows 不允许直接 CreateProcess 一个批处理
  const isBatch = /\.(bat|cmd)$/i.test(cmd)
  const realCmd = isBatch ? process.env.COMSPEC || 'cmd.exe' : cmd
  const realArgs = isBatch ? ['/c', cmd, ...args] : args
  const shown = [relative(ROOT, cmd) || cmd, ...args].join(' ')
  console.log('  → ' + shown.slice(0, 160) + (shown.length > 160 ? ' …' : ''))
  const r = spawnSync(realCmd, realArgs, {
    cwd: opts.cwd || ROOT,
    encoding: 'utf8',
    stdio: opts.capture ? 'pipe' : 'inherit',
    env: { ...process.env, JAVA_HOME },
  })
  if (r.status !== 0) {
    const out = [r.stdout, r.stderr].filter(Boolean).join('\n')
    throw new Error(`${cmd} 失败（exit ${r.status}）\n${out.slice(-4000)}`)
  }
  return r
}

function step(title) {
  console.log(`\n[${title}]`)
}

/* ── 版本号 ─────────────────────────────────────────────── */

/** 从 android/version.json 读版本，再写进 Java 常量 */
function applyVersion() {
  const file = join(HERE, 'version.json')
  const v = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { name: '0.1.0', code: 1 }
  const javaFile = join(SRC, 'java', 'com', 'echo', 'studio', 'BuildConfigVersion.java')
  writeFileSync(
    javaFile,
    `package com.echo.studio;

/** 由 android/build-apk.mjs 从 version.json 写入，不要手改 */
public final class BuildConfigVersion {
    public static final String NAME = "${v.name}";
    public static final int CODE = ${v.code};
}
`,
    'utf8',
  )
  console.log(`  版本 ${v.name} (${v.code})`)
  return v
}

/* ── 密钥库 ─────────────────────────────────────────────── */

/**
 * debug 用固定口令的调试签名；release 要求外部提供密钥库。
 *
 * 为什么要密钥库：Android 只安装已签名的 APK。调试签名不是"不安全"，
 * 它只是公开的——任何人都能用同一个调试密钥签一个 APK，所以正式分发
 * 必须用自己生成的密钥库，并且那个文件不能进仓库（.gitignore 已挡 *.jks）。
 */
function ensureKeystore() {
  const dir = join(HERE, 'keystore')
  mkdirSync(dir, { recursive: true })
  if (release) {
    const path = process.env.STUDIO_KEYSTORE || join(dir, 'studio-release.jks')
    if (!existsSync(path)) {
      throw new Error(
        `release 需要密钥库：${path}\n` +
          '生成方法：\n' +
          `  "${join(JAVA_HOME, 'bin', 'keytool.exe')}" -genkeypair -v \\\n` +
          `    -keystore "${path}" -alias studio -keyalg RSA -keysize 2048 -validity 10000 \\\n` +
          '    -storepass <口令> -keypass <口令> -dname "CN=Studio, O=Studio, C=CN"\n' +
          '然后把口令通过 STUDIO_STOREPASS / STUDIO_KEYPASS 传进来。',
      )
    }
    return {
      path,
      pass: process.env.STUDIO_STOREPASS || '',
      alias: process.env.STUDIO_KEYALIAS || 'studio',
      keypass: process.env.STUDIO_KEYPASS || process.env.STUDIO_STOREPASS || '',
    }
  }
  const path = join(dir, 'studio-debug.jks')
  if (!existsSync(path)) {
    console.log('  生成调试密钥库（只用于本地安装）…')
    run(join(JAVA_HOME, 'bin', 'keytool.exe'), [
      '-genkeypair',
      '-v',
      '-keystore',
      path,
      '-alias',
      'studiodebug',
      '-keyalg',
      'RSA',
      '-keysize',
      '2048',
      '-validity',
      '10000',
      '-storepass',
      'studiodebug',
      '-keypass',
      'studiodebug',
      '-dname',
      'CN=Studio Debug, O=Studio, C=CN',
    ])
  }
  return { path, pass: 'studiodebug', alias: 'studiodebug', keypass: 'studiodebug' }
}

/* ── 修正 assets 条目名 ───────────────────────────────── */

/**
 * aapt2 在 Windows 上把 assets 的条目名写成了反斜杠。
 *
 * 生成的 APK 里是 "assets/www\app.js" 而不是 "assets/www/app.js"，
 * WebView 按 file:///android_asset/www/app.js 去找会 404 —— 整个界面
 * 一片空白，而且不会有任何报错提示。这是 aapt2 Windows 版的老问题。
 *
 * 修法是原地把条目名里的 \ 换成 /：两者都是单字节，长度不变，
 * 所以所有偏移量、CRC、后续的 zipalign 都不受影响，只动名字。
 * 只改 local file header 和 central directory 里的名字，不碰数据。
 */
function fixAssetSeparators(apkPath) {
  const buf = readFileSync(apkPath)
  let fixed = 0

  const fixName = (offset, length) => {
    for (let i = 0; i < length; i++) {
      if (buf[offset + i] === 0x5c) {
        buf[offset + i] = 0x2f
        fixed++
      }
    }
  }

  for (let i = 0; i < buf.length - 4; i++) {
    const sig = buf.readUInt32LE(i)
    // 本地文件头 0x04034b50：名字在 +30，长度在 +26
    if (sig === 0x04034b50) {
      fixName(i + 30, buf.readUInt16LE(i + 26))
      continue
    }
    // 中央目录 0x02014b50：名字在 +46，长度在 +28
    if (sig === 0x02014b50) {
      fixName(i + 46, buf.readUInt16LE(i + 28))
    }
  }

  if (fixed) {
    writeFileSync(apkPath, buf)
    console.log(`  修正 ${fixed} 处反斜杠路径`)
  }
}

/* ── 签名 ──────────────────────────────────────────────── */

/**
 * 用 apksigner.jar 签名。
 *
 * 不调 apksigner.bat：和 d8.bat 一样，它要先找 java 才肯干活，
 * 找不到就安静退出，看起来像成功。直接跑 jar 没有这层不确定性。
 */
function signApk(input, output, ks) {
  const jar = join(BUILD_TOOLS, 'lib', 'apksigner.jar')
  if (!existsSync(jar)) throw new Error('找不到 apksigner.jar：' + jar)
  run(JAVA, [
    '-jar',
    jar,
    'sign',
    '--ks',
    ks.path,
    '--ks-key-alias',
    ks.alias,
    '--ks-pass',
    'pass:' + ks.pass,
    '--key-pass',
    'pass:' + ks.keypass,
    '--out',
    output,
    input,
  ])
}

/* ── 主流程 ─────────────────────────────────────────────── */

function main() {
  console.log(`\nStudio 手机版 · ${buildType} 构建`)
  console.log(`  SDK  ${SDK}`)
  console.log(`  JDK  ${JAVA_HOME}`)

  if (!existsSync(PLATFORM)) throw new Error(`找不到 android.jar：${PLATFORM}`)

  const version = applyVersion()

  rmSync(OUT, { recursive: true, force: true })
  const dirs = {
    flat: join(OUT, 'flat'),
    gen: join(OUT, 'gen'),
    classes: join(OUT, 'classes'),
    dex: join(OUT, 'dex'),
  }
  Object.values(dirs).forEach((d) => mkdirSync(d, { recursive: true }))

  /* 1. 编译资源 */
  /*
   * 一次编译整个 res/：aapt2 --dir 期望传的是资源根目录，
   * 它自己去下面找 mipmap-hdpi / values / xml 这些类型目录。
   * 逐个传子目录会得到空 zip（里面没有可识别的类型），
   * 到 link 阶段才报 "magic value is 0x06054b50"，很难看出是这个原因。
   */
  step('1/7 aapt2 compile')
  const resDir = join(SRC, 'res')
  const resZip = join(OUT, 'res.zip')
  run(tool('aapt2'), ['compile', '--dir', resDir, '-o', resZip])

  /* 2. 链接资源 + assets，产出未签名 APK 与 R.java */
  step('2/7 aapt2 link')
  const unsigned = join(OUT, 'app-unsigned.apk')
  run(tool('aapt2'), [
    'link',
    '-o',
    unsigned,
    '-I',
    PLATFORM,
    '--manifest',
    MANIFEST,
    '--java',
    dirs.gen,
    '-A',
    join(SRC, 'assets'),
    '--min-sdk-version',
    '24',
    '--target-sdk-version',
    '30',
    '--version-code',
    String(version.code),
    '--version-name',
    version.name,
    resZip,
  ])

  /* 3. 编译 Java */
  step('3/7 javac')
  const javaFiles = []
  const walk = (dir) => {
    for (const entry of readdirSync(dir)) {
      const p = join(dir, entry)
      if (statSync(p).isDirectory()) walk(p)
      else if (entry.endsWith('.java')) javaFiles.push(p)
    }
  }
  walk(join(SRC, 'java'))
  walk(dirs.gen)
  console.log(`  ${javaFiles.length} 个源文件`)
  /*
   * 这里不用 -bootclasspath android.jar：android.jar 里没有
   * java.lang.invoke.LambdaMetafactory，一用 lambda 就报
   * "找不到符号 metafactory"。改成只把 android.jar 放 classpath，
   * java.* 走 JDK 自带的 —— lambda 由 d8 负责脱糖成匿名类，
   * 运行时不需要 LambdaMetafactory。
   */
  run(JAVAC, [
    // 让 javac 用英文报错：Windows 上它默认按 GBK 输出中文，
    // 在 UTF-8 终端里全是乱码，反而看不清是哪一行
    '-J-Duser.language=en',
    '-encoding',
    'UTF-8',
    '-source',
    '8',
    '-target',
    '8',
    '-parameters',
    '-Xlint:-options',
    '-classpath',
    PLATFORM,
    '-d',
    dirs.classes,
    ...javaFiles,
  ])

  /* 4. dex */
  step('4/7 d8')
  const classFiles = []
  const walkClass = (dir) => {
    for (const entry of readdirSync(dir)) {
      const p = join(dir, entry)
      if (statSync(p).isDirectory()) walkClass(p)
      else if (entry.endsWith('.class')) classFiles.push(p)
    }
  }
  walkClass(dirs.classes)
  /*
   * 不用 d8.bat：它靠 tools/lib/find_java.bat 定位 java，
   * 而这个 build-tools 包里没带那个文件，于是它 goto :EOF 静默退出，
   * 一句错误都不报、也什么都不产出。直接调 d8.jar 更可靠。
   */
  const d8Jar = join(BUILD_TOOLS, 'lib', 'd8.jar')
  if (!existsSync(d8Jar)) throw new Error('找不到 d8.jar：' + d8Jar)
  run(JAVA, [
    '-Xmx1024M',
    '-cp',
    d8Jar,
    'com.android.tools.r8.D8',
    '--min-api',
    '24',
    '--output',
    dirs.dex,
    '--lib',
    PLATFORM,
    ...classFiles,
  ])

  /* 5. 把 dex 塞进 APK */
  step('5/7 打包 dex')
  const dexFile = join(dirs.dex, 'classes.dex')
  if (!existsSync(dexFile)) throw new Error('d8 没有产出 classes.dex')
  // APK 是 zip，用 jar 工具追加；-f 指定 manifest 之外的输出文件
  run(join(JAVA_HOME, 'bin', 'jar.exe'), ['-uf', unsigned, '-C', dirs.dex, 'classes.dex'])

  // 签名前修一次：aapt2 在 Windows 上给 assets 用了反斜杠
  fixAssetSeparators(unsigned)

  /* 6. 对齐 */
  step('6/7 zipalign')
  const aligned = join(OUT, `studio-${version.name}-${buildType}-aligned.apk`)
  run(tool('zipalign'), ['-f', '-p', '4', unsigned, aligned])

  /* 7. 签名 */
  step('7/7 apksigner')
  const ks = ensureKeystore()
  const finalApk = join(OUT, `studio-${version.name}-${buildType}.apk`)
  rmSync(finalApk, { force: true })
  signApk(aligned, finalApk, ks)

  const size = (statSync(finalApk).size / 1024 / 1024).toFixed(2)
  console.log(`\n✅ 构建完成：${relative(ROOT, finalApk)}（${size} MB）`)
  console.log('   安装：adb install -r "' + finalApk + '"')
  console.log('   或者把文件拷到手机上点开安装（要允许「安装未知来源应用」）\n')
}

try {
  main()
} catch (err) {
  console.error('\n❌ 构建失败：')
  console.error(String(err.message || err))
  process.exit(1)
}
