# Studio 手机版

一个独立的 Android App，用来在手机上改这个站的文章。

它不依赖电脑也能写稿（稿件存在 App 私有目录里），
也能连上电脑上的 Studio 用完整功能（读写仓库文件、重建索引、发布）。

---

## 一、它能做什么

| 功能          | 离线模式          | 连着电脑                      |
| ------------- | ----------------- | ----------------------------- |
| 写 / 改文章   | ✅ 存手机内部     | ✅ 直接写仓库文件             |
| Markdown 预览 | ✅ 手机本地渲染   | ✅ 和线上同一套 Shiki         |
| 删文章        | ✅ 删手机里的稿   | ✅ 移进 `.studio-backups/`    |
| 导出成 md     | ✅ 存到「下载」   | —（不需要，文件已经在电脑上） |
| 重建内容索引  | ❌                | ✅                            |
| 完整构建      | ❌                | ✅                            |
| 提交并发布    | ❌                | ✅                            |
| 直接推 GitHub | ✅ 走 API，只要网 | ✅ 同一个按钮                 |

「重建索引 / 完整构建 / 提交并发布」必须连电脑：它们要跑 npm 脚本、要访问
两个仓库、要用本机的 git 凭据。手机上做不了，也不该做。

「直接推 GitHub」是给「人在外面、电脑没开」准备的：只推文章 `.md`，
走 GitHub API 一次提交，GitHub Actions 收到后照常构建上线。
图片、小说、漫画不在这条路上（太大，走 API 又慢又容易断）。

---

## 二、构建 APK

```bash
node android/build-apk.mjs
```

产物在 `tmp/apk-out/studio-<版本>-debug.apk`，直接拷到手机安装
（要允许「安装未知来源应用」）。

版本号在 `android/version.json`，构建时会被写进 `BuildConfigVersion.java`。
每次发新版把 `code` 加一，否则 Android 会认为是同一个包、装不上。

### 为什么没有 Gradle

这台机器访问不了 `dl.google.com`，Android Gradle Plugin 拉不下来。
所以构建脚本直接用 SDK 自带的命令行工具串了七步：

```
aapt2 compile  →  aapt2 link  →  javac  →  d8  →  打包  →  zipalign  →  apksigner
```

代价是不能用 AndroidX，Java 侧只依赖 `android.jar` 里的类。
好处是构建全程离线，几秒钟出包，APK 只有 70KB。

工具链默认在 `tmp/apk-build/`（不进仓库），可用环境变量覆盖：

```bash
ANDROID_SDK=/path/to/sdk JAVA_HOME=/path/to/jdk node android/build-apk.mjs
```

### release 包

```bash
STUDIO_STOREPASS=口令 STUDIO_KEYPASS=口令 node android/build-apk.mjs --release
```

密钥库默认找 `android/keystore/studio-release.jks`（`*.jks` 已被 .gitignore 挡住，
不会进仓库）。第一次要自己生成，脚本报错时会把生成命令打印出来。

**debug 包用的是公开口令的调试证书**，只适合自己装来用；
要分发给别人必须用 release 包和只有你自己有的密钥库，
否则别人可以签一个同包名的 APK 覆盖安装。

---

## 三、连接电脑 Studio

1. 电脑上以局域网模式启动 Studio：

   ```bash
   STUDIO_LAN=1 npm run studio
   ```

   终端会打印三个东西：局域网地址（形如 `http://192.168.1.10:4318`）、
   一串访问令牌、一句「别在公共 Wi-Fi 下开这个模式」。

2. 手机和电脑连同一个 Wi-Fi。

3. App 里 设置 → 连接电脑 Studio → 填地址和令牌 → 连接。

令牌每次重启 Studio 都会换，换了要重新填。
回环地址（`127.0.0.1`）不需要令牌，所以桌面浏览器照常直接用。

### 令牌是干什么的

`/api/publish` 会直接推线上仓库。局域网模式把服务开到了整个 Wi-Fi，
不设门槛的话，同一个网络里任何人打开浏览器就能发你的站。
所以非本机请求一律要求带令牌，令牌每次启动随机生成。

CORS 头是无条件加的（手机 App 走原生代发其实不需要，但开发时
在电脑浏览器里打开手机版页面去连局域网地址需要）。

---

## 四、GitHub 授权（用于「直接推 GitHub」）

用的是 OAuth Device Flow：不用复制粘贴一长串 Personal Access Token，
只要在 GitHub 页面上输入 8 位码。

1. 先在 GitHub 建一个 OAuth App：
   Settings → Developer settings → OAuth Apps → New OAuth App。
   - Application name：随便，比如 `Studio Mobile`
   - Homepage URL：`https://jiaonojue.github.io/blog/`
   - Authorization callback URL：不用填（Device Flow 不回调），
     但表单要求必填，填同一个网址即可。
   - 建好后把 **Client ID** 抄下来（不是 Client Secret，Secret 这里用不到）。

2. App 里 设置 → GitHub 授权 → 填 Client ID → 点「授权」。

3. 弹出面板显示 8 位码，点「打开 GitHub」在浏览器里输入，确认授权。

4. 回到 App，面板会变成 ✓，令牌已经存在手机里了。

### 令牌存在哪

`SharedPreferences`，路径是 `/data/data/com.echo.studio/shared_prefs/studio_prefs.xml`，
只有这个 App 读得到。manifest 里 `allowBackup="false"`，所以也不会被
系统备份到云端。仓库里、assets 里、日志里都没有它。

Client ID 不算密钥（它本来就在网页的授权链接里），所以也存本地，
只是为了不用每次重填。

要撤销授权：GitHub → Settings → Applications → 找到这个 OAuth App → Revoke。
App 里点「清除令牌」只是删掉本机那份。

---

## 五、代码结构

```
android/
├── build-apk.mjs              七步构建脚本（不用 Gradle）
├── preview.mjs                电脑浏览器预览手机界面（只开发用）
├── version.json               版本号，构建时写进 Java 常量
├── keystore/                  密钥库（.gitignore 挡住，不进仓库）
└── app/src/main/
    ├── AndroidManifest.xml    minSdk 24、targetSdk 30、只要网络权限
    ├── assets/www/            前端：一个 index.html + app.js + markdown-it
    │   ├── index.html         界面与样式（纸色令牌，和电脑版一套）
    │   ├── app.js             全部逻辑
    │   └── markdown-it.min.js Markdown 渲染（离线模式预览用）
    ├── java/com/echo/studio/
    │   ├── MainActivity.java    WebView 壳、返回键、SAF 导出
    │   ├── ImportActivity.java  接「用其他应用打开」的 txt/md
    │   ├── NativeBridge.java    JS 桥：HTTP 代理、凭据、离线稿件
    │   ├── ExportHolder.java    导出时暂存内容
    │   └── BuildConfigVersion.java  构建时自动生成
    └── res/                     图标、主题、字符串、网络安全配置
```

### 为什么请求要走原生桥

页面是 `file:///android_asset/www/index.html`。在这个源下直接 `fetch`
局域网地址会被 WebView 判成跨域，连不上。由 Java 的 `HttpURLConnection`
代发就没有这层限制。

桥上有两个 HTTP 方法，别用错：

- `httpRequest(json)` —— 同步，几秒内回来的用（列表、读文件、保存）
- `httpRequestAsync(json, id)` —— 异步，结果回调 `window.studioHttpDone(id, result)`

**构建和发布必须用异步的那一个。** 同步调用会把 WebView 的 JS 线程整个占住，
`npm run build` 跑 8—12 分钟，这期间界面完全没反应，用户会以为崩了。

### 为什么页面里没有构建进度条

`/api/build` 是一次性返回全部输出的，中间没有流式进度。
所以构建期间只显示「正在…」，完成后一次性把日志贴出来。
要做流式进度得改 Studio 的接口（改成 SSE 或轮询日志文件），
现在没做，因为手机上构建本来就是不得已才用。

---

## 六、几个坑（改代码前看一眼）

**aapt2 在 Windows 上把 assets 路径写成反斜杠。**
生成的 APK 里条目名会是 `assets/www\app.js`，WebView 按
`file:///android_asset/www/app.js` 找不到，界面一片空白且没有报错。
`build-apk.mjs` 里有 `fixAssetSeparators()` 在签名前修掉它。
如果哪天升级了 build-tools，先确认这个问题还在不在。

**d8.bat / apksigner.bat 依赖 find_java.bat，而这个包里没带。**
直接执行会静默退出，不报错也不产出，看起来像成功。所以脚本直接
`java -cp d8.jar com.android.tools.r8.D8` 和 `java -jar apksigner.jar`。

**javac 用 21 编，-source 8 会丢参数名，d8 读 MethodParameters 时空指针。**
所以编译命令里带 `-parameters`。

**不能用 `-bootclasspath android.jar`。**
`android.jar` 里没有 `LambdaMetafactory`，一用 lambda 就编排不出来。
把 `android.jar` 只放 `-classpath`，`java.*` 走 JDK，lambda 由 d8 脱糖。

**系统返回键先问页面。**
`MainActivity` 调 `window.studioHandleBack()`，返回 true 表示页面自己处理了
（比如关掉授权面板），false 才往下传到 `webView.goBack()` / `finish()`。

---

## 七、预览界面（不装 App 也能看）

```bash
node android/preview.mjs      # 然后打开 http://127.0.0.1:4399
```

浏览器里没有 `StudioNative`，`app.js` 会自动装一个 localStorage 版替身，
界面和离线模式的逻辑都能跑。远程模式会退回 `fetch`，
所以如果 Studio 没开 CORS 就连不上 —— 但现在它无条件加 CORS 头，所以能连。

用浏览器开发者工具的移动视图（390×844）看更接近真机。

调试直传时可以把 GitHub API 指向本机假服务：

```
http://127.0.0.1:4399/?ghApi=http%3A%2F%2F127.0.0.1%3A4400
```

这个入口只对 `localhost` / `127.0.0.1` 生效，防止有人用链接把请求导走。
