#!/usr/bin/env node
/**
 * 抓 Bangumi 番剧简介（name / name_cn / summary）。
 *
 * 本机 api.bgm.tv 被 SNI 阻断（换真实 IP 后 TLS 仍被 reset），所以本脚本会先试直连，
 * 不通就自动走 GitHub Actions 的境外网络：触发 fetch-bgm.yml → 等结果 → 下载 artifact。
 * 抓取结果落到 raw/anime/bgm/{id}.json，供文案管道直接复制原文。
 *
 * 用法：
 *   node scripts/anime/fetch-bgm.mjs --ids 2,1313,21878
 *   GITHUB_TOKEN=xxx node scripts/anime/fetch-bgm.mjs --ids 2   # CI 里跳过直连探测
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const OUT_DIR = join('raw', 'anime', 'bgm')
const API = 'https://api.bgm.tv/v0/subjects'
const REPO = 'jiaonojue/blog'
const WORKFLOW = 'fetch-bgm.yml'

function parseArgs(argv) {
  const args = { ids: [], forceCi: false, timeout: 300 }
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--ids' && argv[i + 1]) args.ids = argv[++i].split(/[,\s]+/).filter(Boolean)
    else if (argv[i] === '--ci') args.forceCi = true
    else if (argv[i] === '--timeout' && argv[i + 1]) args.timeout = Number(argv[++i])
  }
  return args
}

function getToken() {
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN
  try {
    const out = execFileSync('git', ['credential', 'fill'], {
      input: 'protocol=https\nhost=github.com\n\n',
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'ignore'],
    })
    const line = out.split(/\r?\n/).find((s) => s.startsWith('password='))
    return line ? line.slice('password='.length) : null
  } catch {
    return null
  }
}

async function gh(path, { token, method = 'GET', body } = {}) {
  const res = await fetch(`https://api.github.com${path}`, {
    method,
    headers: {
      Accept: 'application/vnd.github+json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(30_000),
  })
  const text = await res.text()
  if (!res.ok) throw new Error(`${method} ${path} → HTTP ${res.status}: ${text.slice(0, 300)}`)
  return text ? JSON.parse(text) : null
}

function saveSubject(raw) {
  mkdirSync(OUT_DIR, { recursive: true })
  const data = {
    id: raw.id,
    name: raw.name,
    name_cn: raw.name_cn,
    summary: raw.summary,
    date: raw.date,
    platform: raw.platform,
  }
  writeFileSync(join(OUT_DIR, `${raw.id}.json`), `${JSON.stringify(data, null, 2)}\n`)
  return data
}

async function tryDirect(id) {
  try {
    const res = await fetch(`${API}/${id}`, {
      headers: { 'User-Agent': 'myfirhtml/0.4 (anime chronicle)', Accept: 'application/json' },
      signal: AbortSignal.timeout(8_000),
    })
    if (!res.ok) return null
    return saveSubject(await res.json())
  } catch {
    return null
  }
}

/** 触发 Actions 抓取，轮询到完成，下载并解压 artifact。 */
async function fetchViaActions(ids, token, timeoutSec) {
  if (!token)
    throw new Error(
      '本机直连 Bangumi 不通，且没有 GitHub token；请设置 GITHUB_TOKEN 或配置 git credential',
    )
  console.log('本机直连不通，改用 GitHub Actions 抓取…')
  const before = await gh(`/repos/${REPO}/actions/workflows/${WORKFLOW}/runs?per_page=1`, { token })
  const latestId = before.workflow_runs?.[0]?.id ?? 0
  await gh(`/repos/${REPO}/actions/workflows/${WORKFLOW}/dispatches`, {
    token,
    method: 'POST',
    body: { ref: 'main', inputs: { subjects: ids.join(',') } },
  })

  const deadline = Date.now() + timeoutSec * 1000
  let run = null
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 5000))
    const runs = await gh(`/repos/${REPO}/actions/workflows/${WORKFLOW}/runs?per_page=5`, { token })
    run = (runs.workflow_runs || []).find((r) => r.id > latestId)
    if (run?.status === 'completed') break
    process.stdout.write('.')
  }
  console.log('')
  if (!run || run.status !== 'completed') throw new Error(`Actions 抓取超时（${timeoutSec}s）`)
  console.log(`Actions 运行 ${run.id}：${run.conclusion}`)
  if (run.conclusion !== 'success') throw new Error(`Actions 抓取失败：${run.conclusion}`)

  const artifacts = await gh(`/repos/${REPO}/actions/runs/${run.id}/artifacts`, { token })
  const artifact = (artifacts.artifacts || []).find((a) => a.name === 'bgm-subjects')
  if (!artifact) throw new Error('Actions 没有产出 bgm-subjects artifact')

  const zip = await fetch(artifact.archive_download_url, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' },
    signal: AbortSignal.timeout(60_000),
  })
  if (!zip.ok) throw new Error(`下载 artifact 失败：HTTP ${zip.status}`)
  mkdirSync('tmp', { recursive: true })
  const zipPath = join('tmp', `bgm-${run.id}.zip`)
  writeFileSync(zipPath, Buffer.from(await zip.arrayBuffer()))
  mkdirSync(OUT_DIR, { recursive: true })
  execFileSync('unzip', ['-o', '-q', zipPath, '-d', OUT_DIR], { stdio: 'inherit' })
  console.log(`已解压到 ${OUT_DIR}`)
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  if (!args.ids.length) {
    console.error('用法：node scripts/anime/fetch-bgm.mjs --ids 2,1313,21878')
    process.exit(1)
  }
  mkdirSync(OUT_DIR, { recursive: true })

  let saved = 0
  if (!args.forceCi) {
    console.log(`先试本机直连（${args.ids.length} 条）…`)
    for (const id of args.ids) {
      const data = await tryDirect(id)
      if (data) {
        saved += 1
        console.log(
          `${id} OK  ${data.name_cn || data.name}  summary=${data.summary?.length ?? 0} 字`,
        )
      }
    }
  }

  if (saved === args.ids.length) {
    console.log('本机直连全部成功，无需 Actions。')
    return
  }

  const pending = args.ids.filter((id) => !existsSync(join(OUT_DIR, `${id}.json`)))
  if (!pending.length) {
    console.log('缺失的条目已从缓存补齐。')
    return
  }
  await fetchViaActions(pending, getToken(), args.timeout)
  for (const id of pending) {
    const path = join(OUT_DIR, `${id}.json`)
    if (existsSync(path)) {
      const d = JSON.parse(readFileSync(path, 'utf8'))
      console.log(`${id} OK  ${d.name_cn || d.name}  summary=${d.summary?.length ?? 0} 字`)
    } else {
      console.error(`${id} 仍未取到`)
    }
  }
}

main().catch((err) => {
  console.error(err.message)
  process.exit(1)
})
