/**
 * BMS 4K 谱面数据打包脚本。
 *
 * 【它做什么】
 *   1. 读取 4K_全谱_BMS 源目录里的汇总 CSV、音频清单 CSV 与全部 .bms 谱面
 *   2. 按约 50 张一片打包成 30 个 JSON 分片，写入 data-repo/bms/chunks/cXX.json
 *      （避免平添 1470 个碎文件拖慢 Git/Pages；线上经 GitHub Pages 自动 gzip 后每片仅 ~65KB）
 *   3. 按字节均衡把有音频的曲目对半划到双音频仓分片 a / b（各 ~490MB，远低于 1GB 上限），
 *      写入 data-repo/bms/index.json 与 data-repo/bms/audio-shards.json
 *   4. 传入 --stage-audio <目录> 时，一并生成可直接推送到
 *      blog-audio-a / blog-audio-b 的两个发布目录（含 .nojekyll 与说明）
 *
 * 【用法】
 *   node scripts/build-bms-data.mjs --src "<4K_全谱_BMS 目录>"
 *   node scripts/build-bms-data.mjs --src "<4K_全谱_BMS 目录>" --stage-audio tmp/bms-audio-repos
 */

import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const OUT_DIR = join(ROOT, 'data-repo', 'bms')
const CHUNKS_DIR = join(OUT_DIR, 'chunks')
const CHUNK_SIZE = 50

/* ── CLI 参数解析 ───────────────────────────────────────── */

function parseArgs(argv) {
  const opts = { src: process.env.BMS_SRC || '', stageAudio: '' }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--src' && argv[i + 1]) {
      opts.src = argv[++i]
    } else if (a.startsWith('--src=')) {
      opts.src = a.slice(6)
    } else if (a === '--stage-audio' && argv[i + 1]) {
      opts.stageAudio = argv[++i]
    } else if (a.startsWith('--stage-audio=')) {
      opts.stageAudio = a.slice(14)
    }
  }
  return opts
}

/* ── RFC 4180 CSV 解析（支持 UTF-8 BOM 与双引号转义）──────── */

function parseCsv(text) {
  const clean = text.replace(/^\uFEFF/, '')
  const rows = []
  let row = []
  let field = ''
  let inQuotes = false

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i]
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"'
          i++
        } else {
          inQuotes = false
        }
      } else {
        field += ch
      }
    } else if (ch === '"') {
      inQuotes = true
    } else if (ch === ',') {
      row.push(field)
      field = ''
    } else if (ch === '\r') {
      /* 跳过 CR，由 LF 收行 */
    } else if (ch === '\n') {
      row.push(field)
      if (row.some((cell) => cell !== '')) rows.push(row)
      row = []
      field = ''
    } else {
      field += ch
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field)
    if (row.some((cell) => cell !== '')) rows.push(row)
  }

  const header = rows[0] ?? []
  return rows.slice(1).map((cols) => {
    const obj = {}
    for (let i = 0; i < header.length; i++) {
      obj[header[i]] = cols[i] ?? ''
    }
    return obj
  })
}

/* ── 主流程 ─────────────────────────────────────────────── */

function main() {
  const opts = parseArgs(process.argv.slice(2))
  if (!opts.src) {
    console.error('请通过 --src "<4K_全谱_BMS 路径>" 或环境变量 BMS_SRC 指定源目录')
    process.exit(1)
  }

  const srcDir = resolve(opts.src)
  const summaryCsv = join(srcDir, '4K_全谱_谱面汇总.csv')
  const audioCsv = join(srcDir, 'audio_manifest.csv')
  const bmsDir = join(srcDir, 'bms')
  const audioDir = join(srcDir, 'audio')

  for (const p of [summaryCsv, audioCsv, bmsDir]) {
    if (!existsSync(p)) {
      console.error(`找不到必需源路径：${p}`)
      process.exit(1)
    }
  }

  const chartRows = parseCsv(readFileSync(summaryCsv, 'utf8'))
  const audioRows = parseCsv(readFileSync(audioCsv, 'utf8'))

  // 1. 统计所有实际存在的音频文件，按字节均衡切成双仓库分片 a / b
  const audioEntries = []
  const audioByPt = new Map()
  for (const r of audioRows) {
    const pt = (r.pt_name || '').trim()
    const file = (r.audio || '').trim()
    const srcLabel = (r.audio_source || '').trim()
    const hasFile = file && existsSync(join(audioDir, file))
    const bytes = hasFile ? statSync(join(audioDir, file)).size : 0
    const kind = srcLabel.startsWith('_m') ? '_m' : srcLabel.startsWith('_s') ? '_s' : ''
    const info = { pt, file: hasFile ? file : '', bytes, kind, shard: '' }
    audioByPt.set(pt, info)
    if (hasFile) audioEntries.push(info)
  }

  audioEntries.sort((x, y) => x.file.localeCompare(y.file, 'en'))
  const totalAudioBytes = audioEntries.reduce((sum, e) => sum + e.bytes, 0)
  const halfBytes = totalAudioBytes / 2

  let accBytes = 0
  const shardA = []
  const shardB = []
  let bytesA = 0
  let bytesB = 0

  for (const e of audioEntries) {
    if (accBytes + e.bytes / 2 <= halfBytes) {
      e.shard = 'a'
      shardA.push(e.file)
      bytesA += e.bytes
    } else {
      e.shard = 'b'
      shardB.push(e.file)
      bytesB += e.bytes
    }
    accBytes += e.bytes
  }

  // 2. 打包 1470 张谱面元数据与分片
  mkdirSync(OUT_DIR, { recursive: true })
  if (existsSync(CHUNKS_DIR)) rmSync(CHUNKS_DIR, { recursive: true, force: true })
  mkdirSync(CHUNKS_DIR, { recursive: true })

  const indexCharts = []
  let chunkIndex = 0
  let currentChunk = {}
  let currentCount = 0
  let missingBms = 0
  let totalChunkBytes = 0

  function flushChunk() {
    if (currentCount === 0) return
    const key = `c${String(chunkIndex).padStart(2, '0')}`
    const outPath = join(CHUNKS_DIR, `${key}.json`)
    const json = JSON.stringify(currentChunk)
    writeFileSync(outPath, json, 'utf8')
    totalChunkBytes += Buffer.byteLength(json, 'utf8')
    chunkIndex++
    currentChunk = {}
    currentCount = 0
  }

  for (const r of chartRows) {
    const file = (r['BMS文件'] || '').trim()
    const bmsPath = join(bmsDir, file)
    if (!file || !existsSync(bmsPath)) {
      missingBms++
      continue
    }

    const chunkKey = `c${String(chunkIndex).padStart(2, '0')}`
    const pt = (r.pt_name || '').trim()
    const audioInfo = audioByPt.get(pt)

    currentChunk[file] = readFileSync(bmsPath, 'utf8')
    currentCount++

    indexCharts.push({
      file,
      title: (r['曲名'] || '').trim(),
      artist: (r['曲师'] || '').trim(),
      diff: (r['难度'] || '').trim(),
      level: Number(r['星级']) || 0,
      bpm: (r['BPM'] || '').trim(),
      notes: Number(r['音符数']) || 0,
      longs: Number(r['长条数']) || 0,
      dur: Number(r['时长秒']) || 0,
      chunk: chunkKey,
      audio: audioInfo?.file || '',
      audioShard: audioInfo?.shard || '',
      audioSource: audioInfo?.kind || '',
    })

    if (currentCount >= CHUNK_SIZE) flushChunk()
  }
  flushChunk()

  const indexPayload = {
    version: 1,
    generatedAt: new Date().toISOString(),
    totalCharts: indexCharts.length,
    totalAudio: audioEntries.length,
    chunkCount: chunkIndex,
    charts: indexCharts,
  }
  const indexJson = JSON.stringify(indexPayload)
  writeFileSync(join(OUT_DIR, 'index.json'), indexJson, 'utf8')

  const shardsPayload = {
    generatedAt: indexPayload.generatedAt,
    strategy: 'A1-dual-github-pages',
    totalFiles: audioEntries.length,
    totalMB: Number((totalAudioBytes / 1048576).toFixed(2)),
    shards: {
      a: {
        repo: 'blog-audio-a',
        count: shardA.length,
        mb: Number((bytesA / 1048576).toFixed(2)),
        first: shardA[0] || '',
        last: shardA[shardA.length - 1] || '',
        files: shardA,
      },
      b: {
        repo: 'blog-audio-b',
        count: shardB.length,
        mb: Number((bytesB / 1048576).toFixed(2)),
        first: shardB[0] || '',
        last: shardB[shardB.length - 1] || '',
        files: shardB,
      },
    },
  }
  writeFileSync(join(OUT_DIR, 'audio-shards.json'), JSON.stringify(shardsPayload, null, 2) + '\n')

  console.log('')
  console.log('[build-bms-data] 完成 ─────────────────────────')
  console.log(
    `  谱面：${indexCharts.length} 张（跳过缺失 ${missingBms}），分 ${chunkIndex} 片，总计 ${(totalChunkBytes / 1048576).toFixed(2)} MB`,
  )
  console.log(
    `  索引：data-repo/bms/index.json（${(Buffer.byteLength(indexJson) / 1024).toFixed(1)} KB）`,
  )
  console.log(
    `  音频分片 A（blog-audio-a）：${shardA.length} 首 / ${shardsPayload.shards.a.mb} MB（${shardA[0]} .. ${shardA[shardA.length - 1]}）`,
  )
  console.log(
    `  音频分片 B（blog-audio-b）：${shardB.length} 首 / ${shardsPayload.shards.b.mb} MB（${shardB[0]} .. ${shardB[shardB.length - 1]}）`,
  )

  // 3. 可选：把双音频仓目录一并分拣就位，方便直接 git push
  if (opts.stageAudio) {
    const stageRoot = resolve(ROOT, opts.stageAudio)
    for (const [key, list, meta] of [
      ['a', shardA, shardsPayload.shards.a],
      ['b', shardB, shardsPayload.shards.b],
    ]) {
      const repoDir = join(stageRoot, meta.repo)
      const destAudio = join(repoDir, 'audio')
      mkdirSync(destAudio, { recursive: true })
      writeFileSync(join(repoDir, '.nojekyll'), '')
      writeFileSync(
        join(repoDir, 'README.md'),
        `# ${meta.repo}\n\n回声记录 · 摸鱼分区 4K BMS 查谱音频分片（Shard ${key.toUpperCase()}）。\n\n- 曲目数：${meta.count}\n- 体积：${meta.mb} MB\n- 范围：\`${meta.first}\` ~ \`${meta.last}\`\n`,
        'utf8',
      )
      for (const f of list) {
        const dst = join(destAudio, f)
        if (!existsSync(dst)) copyFileSync(join(audioDir, f), dst)
      }
      console.log(`  已分拣音频仓目录：${repoDir}（${list.length} 首）`)
    }
  }
  console.log('')
}

main()
