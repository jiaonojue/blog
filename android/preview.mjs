/*
 * 手机 Studio 前端的本地预览服务器（只开发用，不进 APK）。
 *
 * 用途：在电脑浏览器里验证 android/app/src/main/assets/www 的界面与逻辑。
 * App 里页面是 file:///android_asset，没有服务器；这里起一个只为看效果。
 *
 *   node android/preview.mjs        打开 http://127.0.0.1:4399
 */
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { dirname, extname, join, normalize, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), 'app', 'src', 'main', 'assets', 'www')
const PORT = Number(process.env.PREVIEW_PORT) || 4399

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
}

createServer(async (req, res) => {
  let p = decodeURIComponent((req.url || '/').split('?')[0])
  if (p === '/') p = '/index.html'
  // normalize 之后再判前缀，挡掉 ../ 穿越
  const file = normalize(join(ROOT, p))
  if (!file.startsWith(ROOT)) {
    res.writeHead(403)
    res.end('403')
    return
  }
  try {
    const data = await readFile(file)
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream' })
    res.end(data)
  } catch {
    res.writeHead(404)
    res.end('404')
  }
}).listen(PORT, '127.0.0.1', () => {
  console.log(`[preview] 手机 Studio 预览：http://127.0.0.1:${PORT}`)
  console.log('[preview] 用浏览器开发者工具的移动视图（390×844）看更接近真机')
})
