import type { RouteRecordRaw } from 'vue-router'

/**
 * 页面路由表。
 *
 * 【想加一个新页面】
 *   1. 在 src/pages/ 下新建一个 .vue 文件
 *   2. 在下面 routes 里加一条
 *   3. 想让它在导航里出现，就去 src/data/site.config.ts 的 navItems 加一项
 */
const routes: RouteRecordRaw[] = [
  {
    path: '/',
    name: 'home',
    component: () => import('@/pages/Home.vue'),
  },
  {
    path: '/posts',
    name: 'posts',
    component: () => import('@/pages/Posts.vue'),
  },
  {
    path: '/posts/:year/:slug',
    name: 'post',
    component: () => import('@/pages/PostDetail.vue'),
    props: true,
  },
  {
    path: '/favorites',
    name: 'favorites',
    component: () => import('@/pages/Favorites.vue'),
  },
  {
    path: '/anime',
    name: 'anime',
    component: () => import('@/pages/AnimeChronicle.vue'),
  },
  {
    path: '/anime/:id',
    name: 'anime-item',
    component: () => import('@/pages/AnimeItem.vue'),
    props: true,
  },
  {
    path: '/gallery',
    name: 'gallery',
    component: () => import('@/pages/Gallery.vue'),
  },
  {
    path: '/tools',
    name: 'tools',
    component: () => import('@/pages/Tools.vue'),
  },
  {
    /**
     * 建站教程课表。
     *
     * 内容不是独立格式：教程就是文章，frontmatter 里写了
     * tutorialGroup 的会被 /tutorials 按组收进课表。
     * 点进单篇还是 PostDetail，目录、高亮、批注都是现成的。
     */
    path: '/tutorials',
    name: 'tutorials',
    component: () => import('@/pages/Tutorials.vue'),
  },
  {
    path: '/now',
    name: 'now',
    component: () => import('@/pages/Now.vue'),
  },
  {
    path: '/about',
    name: 'about',
    component: () => import('@/pages/About.vue'),
  },
  {
    path: '/changelog',
    name: 'changelog',
    component: () => import('@/pages/Changelog.vue'),
  },
  {
    path: '/credits',
    name: 'credits',
    component: () => import('@/pages/Credits.vue'),
  },
  {
    path: '/secret',
    name: 'secret',
    component: () => import('@/pages/Secret.vue'),
  },
  {
    /**
     * 节奏地牢 —— 隐藏页。
     *
     * 【为什么这里要写注释说明它不在导航里】
     *   加了路由不等于加了入口。这一页故意不出现在 navItems、
     *   siteSections、sitemap 里，只能靠搜索框输入 lingjueding
     *   或直接访问 /blog/rhythm 进来。
     */
    path: '/rhythm',
    name: 'rhythm',
    component: () => import('@/pages/Rhythm.vue'),
  },
  {
    path: '/:pathMatch(.*)*',
    name: 'not-found',
    component: () => import('@/pages/NotFound.vue'),
  },
]

/**
 * 路由配置。
 *
 * 【为什么没有写 history】
 *   vite-ssg 会自己决定用哪种路由历史：
 *     构建时（Node 里）用内存路由，浏览器里才用地址栏。
 *   base 由它统一设置，所以我们只需要给它 routes。
 *
 * 【想加一个新页面】
 *   1. 在 src/pages/ 下新建一个 .vue 文件
 *   2. 在下面 routes 里加一条
 *   3. 想让它在导航里出现，就去 src/data/site.config.ts 的 navItems 加一项
 */
export const routerOptions = {
  base: import.meta.env.BASE_URL,
  routes,
  scrollBehavior(to: { hash: string }, _from: unknown, savedPosition: unknown) {
    if (savedPosition) return savedPosition
    if (to.hash) return { el: to.hash, behavior: 'smooth' as const, top: 96 }
    return { top: 0 }
  },
}
