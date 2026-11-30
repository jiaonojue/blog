#!/usr/bin/env node
/**
 * 下载 manami-project/anime-offline-database 的 release 数据到 raw/anime/manami/。
 *
 * 本机直连 raw.githubusercontent.com / release download 被重置，默认走 ghproxy.net 镜像；
 * 网络正常的环境可加 --direct 直接走官方地址（失败会自动回退镜像）。
 * 数据文件不进仓库（raw/ 已 gitignore）。
 *
 * 用法：
 *   node scripts/anime/fetch-manami.mjs              # 下载 anilist-minified.json（~1.6MB）
 *   node scripts/anime/fetch-manami.mjs --full       # 加下全量库 zst（~6MB，自动解压）
 *   node scripts/anime/fetch-manami.mjs --version 2026-27
 *   node scripts/anime/fetch-manami.mjs --direct     # 优先官方地址
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const BASE = 'https://github.com/manami-project/anime-offline-database/releases/download'
const PROXY = 'https://ghproxy.net/'

function parseArgs(argv) {
  const args = { version: '2026-27', full: false, direct: false, force: false }
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--full') args.full = true
    else if (argv[i] === '--direct') args.direct = true
    else if (argv[i] === '--force') args.force = true
    else if (argv[i] === '--version' && argv[i + 1]) args.version = argv[++i]
  }
  return args
}

function curl(url, dest) {
  console.log(`下载 ${url}`)
  execFileSync(
    'curl',
    [
      '-fL',
      '--retry',
      '5',
      '--retry-all-errors',
      '--retry-delay',
      '3',
      '--connect-timeout',
      '20',
      '-o',
      dest,
      url,
    ],
    { stdio: 'inherit' },
  )
}

function fetchFile(version, name, dest, direct, force) {
  if (!force && existsSync(dest) && statSync(dest).size > 0) {
    console.log(`已存在，跳过：${dest}`)
    return
  }
  const official = `${BASE}/${version}/${name}`
  try {
    curl(direct ? official : `${PROXY}${official}`, dest)
  } catch (err) {
    if (!direct) throw err
    console.warn('官方地址失败，改用 ghproxy 镜像…')
    curl(`${PROXY}${official}`, dest)
  }
}

function main() {
  const args = parseArgs(process.argv.slice(2))
  const dir = join('raw', 'anime', 'manami')
  mkdirSync(dir, { recursive: true })

  fetchFile(
    args.version,
    'anilist-minified.json',
    join(dir, 'anilist-minified.json'),
    args.direct,
    args.force,
  )
  if (args.full) {
    const zstName = `anime-offline-database-${args.version}-minified.json.zst`
    const zst = join(dir, zstName)
    fetchFile(
      args.version,
      'anime-offline-database-minified.json.zst',
      zst,
      args.direct,
      args.force,
    )
    const json = join(dir, 'anime-offline-database-minified.json')
    if (!existsSync(json) || args.force) {
      console.log('解压 zst…')
      execFileSync('zstd', ['-d', '-f', zst, '-o', json], { stdio: 'inherit' })
    }
  }
  console.log('完成。')
}

main()
