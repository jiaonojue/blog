import { fileURLToPath, URL } from 'node:url'
import { readFileSync, existsSync, readdirSync } from 'node:fs'
import { join, normalize } from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import vue from '@vitejs/plugin-vue'

// 站点部署在 GitHub Pages 的项目仓库下，路径形如 https://<用户名>.github.io/blog/
// 这个前缀必须与仓库名一致，改了仓库名就要改这里（同时改 src/data/site.config.ts 的 base）。
const BASE = '/blog/'

/**
 * 告诉 vite-ssg 还要预渲染哪些动态路由。
 *
 * 【为什么需要这一段】
 *   vite-ssg 只能自动发现"固定路径"的路由（/posts、/about 这些）。
 *   文章详情页是 /posts/:year/:slug，它不知道到底有多少篇文章，
 *   所以默认一个都不渲染——构建出来的 dist 里根本没有文章页。
 *   后果有两个：搜索引擎抓不到文章内容；有人直接打开文章链接会 404。
 *
 *   这里读一遍 content.json（构建文章索引时已经生成好了），
 *   把每篇文章的真实路径交给 vite-ssg。
 */
function includePostRoutes(): string[] {
  const file = fileURLToPath(new URL('./src/generated/content.json', import.meta.url))
  if (!existsSync(file)) return []
  try {
    const data = JSON.parse(readFileSync(file, 'utf8')) as { posts?: { path?: string }[] }
    return (data.posts ?? [])
      .map((p) => p.path)
      .filter((p): p is string => typeof p === 'string' && p.length > 0)
  } catch {
    return []
  }
}

/**
 * 动漫年表的详情页路由：每个作品一条 /anime/{id}。
 * 0.8.0 起 items/ 住进数据仓库，本地按目录扫描（最准）；
 * 远端构建没有 data-repo/，退回读 build-anime-data.mjs 生成的 id 清单。
 */
function includeAnimeItemRoutes(): string[] {
  const dirs = [
    fileURLToPath(new URL('./data-repo/data/anime/items', import.meta.url)),
    // 迁移期旧位置：数据还没从主仓库删干净时也能扫
    fileURLToPath(new URL('./public/data/anime/items', import.meta.url)),
  ]
  for (const dir of dirs) {
    if (!existsSync(dir)) continue
    try {
      return readdirSync(dir)
        .filter((f) => f.endsWith('.json'))
        .map((f) => `/anime/${f.slice(0, -5)}`)
    } catch {
      /* 换下一个来源 */
    }
  }
  try {
    const manifest = fileURLToPath(new URL('./src/data/anime-item-meta.json', import.meta.url))
    const metas = JSON.parse(readFileSync(manifest, 'utf8')) as { id: string }[]
    return metas.map((m) => `/anime/${m.id}`)
  } catch {
    return []
  }
}

/**
 * 开发期直读 data-repo/bms/ 的轻量中间件（仅 vite serve 生效，不进生产包）。
 * 本地还没把 data-repo/bms 推上 blog-data 仓库时，npm run dev 也能立刻看到 1470 张谱面。
 */
function devBmsDataPlugin(): Plugin {
  const bmsRoot = fileURLToPath(new URL('./data-repo/bms', import.meta.url))
  const dataRoot = fileURLToPath(new URL('./data-repo/data', import.meta.url))
  const terraRoot = fileURLToPath(new URL('./tmp/blog-terra', import.meta.url))
  const terraBgRoot = normalize('E:/blog-assets/blog-terra-bg')
  const terraChRoot = normalize('E:/blog-assets/blog-terra-ch')
  const terraAudioRoot = normalize('E:/blog-assets/blog-terra-audio')
  const kivotosRoot = normalize('E:/blog-assets/blog-kivotos')
  const jpRoot = normalize('E:/blog-assets/blog-jp')
  const assetsVaultRoot = normalize('E:/blog-assets')

  const serveStaticDir = (
    rootDir: string,
    reqUrl: string | undefined,
    res: { setHeader: (k: string, v: string) => void; end: (b: Buffer) => void },
    next: () => void,
  ) => {
    let rawPath = (reqUrl || '/').split('?')[0] || '/'
    try {
      rawPath = decodeURIComponent(rawPath)
    } catch {
      /* keep raw */
    }
    const rel = normalize(rawPath).replace(/^[/\\]+/, '')
    if (!rel || rel.includes('..')) {
      next()
      return
    }
    const full = join(rootDir, rel)
    if (!full.startsWith(rootDir) || !existsSync(full)) {
      next()
      return
    }
    const low = full.toLowerCase()
    const ctype = low.endsWith('.webp')
      ? 'image/webp'
      : low.endsWith('.mp3')
        ? 'audio/mpeg'
        : low.endsWith('.ogg')
          ? 'audio/ogg'
          : low.endsWith('.wav')
            ? 'audio/wav'
            : low.endsWith('.skel')
              ? 'application/octet-stream'
              : low.endsWith('.atlas')
                ? 'text/plain; charset=utf-8'
                : low.endsWith('.jpg') || low.endsWith('.jpeg')
                  ? 'image/jpeg'
                  : low.endsWith('.png')
                    ? 'image/png'
                    : 'application/json; charset=utf-8'
    res.setHeader('Content-Type', ctype)
    res.end(readFileSync(full))
  }

  return {
    name: 'dev-bms-data',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__dev_bms__', (req, res, next) =>
        serveStaticDir(bmsRoot, req.url, res, next),
      )
      server.middlewares.use('/__dev_data__', (req, res, next) =>
        serveStaticDir(dataRoot, req.url, res, next),
      )
      server.middlewares.use('/__dev_terra__', (req, res, next) =>
        serveStaticDir(terraRoot, req.url, res, next),
      )
      server.middlewares.use('/__dev_terra_bg__', (req, res, next) =>
        serveStaticDir(terraBgRoot, req.url, res, next),
      )
      server.middlewares.use('/__dev_terra_ch__', (req, res, next) =>
        serveStaticDir(terraChRoot, req.url, res, next),
      )
      server.middlewares.use('/__dev_terra_audio__', (req, res, next) =>
        serveStaticDir(terraAudioRoot, req.url, res, next),
      )
      server.middlewares.use('/__dev_kivotos__', (req, res, next) =>
        serveStaticDir(kivotosRoot, req.url, res, next),
      )
      server.middlewares.use('/__dev_jp__', (req, res, next) =>
        serveStaticDir(jpRoot, req.url, res, next),
      )
      server.middlewares.use('/__dev_kivotos_shard__', (req, res, next) => {
        const cleanUrl = (req.url || '/').replace(/^\/+/, '')
        const slashIdx = cleanUrl.indexOf('/')
        if (slashIdx <= 0) {
          next()
          return
        }
        const repoName = cleanUrl.slice(0, slashIdx)
        if (!/^blog-kivotos-[a-z0-9-]+$/i.test(repoName)) {
          next()
          return
        }
        serveStaticDir(join(assetsVaultRoot, repoName), cleanUrl.slice(slashIdx), res, next)
      })
    },
  }
}

export default defineConfig({
  base: BASE,
  plugins: [vue(), devBmsDataPlugin()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  build: {
    // 首屏 JS 预算 130KB（gzip），超过就报警
    chunkSizeWarningLimit: 500,
    // 按路由与懒加载组件拆分 CSS，首页不再背负工具箱/摸鱼/地牢/查谱的全部样式
    cssCodeSplit: true,
  },
  ssgOptions: {
    script: 'async',
    formatting: 'minify',
    // 关掉"把首屏 CSS 内联进 HTML"这个优化。
    // 它在 base 不是 '/' 时找不到样式文件路径，会刷一堆警告；
    // 我们的 CSS 只有一个文件（约 30KB），外链反而更好缓存。
    beastiesOptions: false,
    // 把每篇文章的真实路径也加进去，文章页才会被预渲染成静态 HTML。
    // 注意要把 "/posts/:year/:slug" 这种带参数的模板路由去掉——
    // 否则 vite-ssg 会试图建一个名叫 ":year" 的目录，直接报错。
    // 另外显式加一个 /404：catch-all 路由不会被自动发现，
    // 而 GitHub Pages 需要一个真的 404.html（见 scripts/postbuild.mjs）。
    includedRoutes: (paths: string[]) => [
      ...paths.filter((p) => !p.includes(':')),
      '/404',
      ...includePostRoutes(),
      ...includeAnimeItemRoutes(),
    ],
  },
})
