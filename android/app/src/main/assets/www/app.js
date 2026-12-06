/*
 * Studio 手机版 —— 前端逻辑。
 *
 * 【两种模式】
 *   remote：所有请求经 StudioNative.httpRequest 转发到电脑上的 Studio。
 *           读写、构建、发布都在电脑上跑，行为和电脑版一致。
 *   offline：读写 App 内部目录里的稿件（StudioNative.readDraft / writeDraft）。
 *           没有构建与发布——那两件事需要完整的仓库，手机上做不了。
 *
 * 【为什么请求要走原生】
 * 页面是 file:///android_asset，直接 fetch 局域网地址会被判为跨域。
 * StudioNative.httpRequest 由 Java 代发，没有这层限制。
 *
 * 【凭据】
 * GitHub 令牌与 client_id 只通过 StudioNative 存进应用私有
 * SharedPreferences。这个文件里不出现任何密钥，也从不写进稿件。
 */
;(function () {
  'use strict'

  var $ = function (id) {
    return document.getElementById(id)
  }

  /* ── 状态 ─────────────────────────────────────────── */
  var MODE = 'offline' // 'remote' | 'offline'
  var remoteBase = ''
  var posts = []
  var currentPath = ''
  var dirty = false
  var md = window.markdownit ? window.markdownit({ html: false, linkify: true }) : null

  /*
   * 原生桥替身。
   *
   * 在电脑浏览器里直接打开这个 index.html 时没有 StudioNative，
   * 这时用一个 localStorage 版顶上，界面和逻辑照常能跑 ——
   * 否则测试没法在浏览器里做。真正的 App 里桥已存在，不执行这段。
   *
   * 标记 realBridge：只有真桥能代发 HTTP。替身没有网络能力，
   * httpJson 见到它就退回 fetch（同源直连电脑 Studio 时正好能用）。
   */
  var realBridge = typeof window.StudioNative !== 'undefined'
  if (!realBridge) {
    var LS = window.localStorage
    // drafts_index 里存的是稿件路径数组，坏了就当空
    var readIndex = function () {
      try {
        var arr = JSON.parse(LS.getItem('drafts_index') || '[]')
        return Array.isArray(arr) ? arr : []
      } catch {
        return []
      }
    }
    window.StudioNative = {
      httpRequest: function () {
        return JSON.stringify({ ok: false, status: 0, error: '浏览器里没有原生 HTTP 代理' })
      },
      httpRequestAsync: function (payload, id) {
        setTimeout(function () {
          window.studioHttpDone(id, JSON.stringify({ ok: false, status: 0, error: '同上' }))
        }, 0)
      },
      setToken: function (v) {
        LS.setItem('gh_token', v || '')
      },
      getToken: function () {
        return LS.getItem('gh_token') || ''
      },
      clearToken: function () {
        LS.removeItem('gh_token')
      },
      setClientId: function (v) {
        LS.setItem('gh_client_id', v || '')
      },
      getClientId: function () {
        return LS.getItem('gh_client_id') || ''
      },
      setRemoteUrl: function (v) {
        LS.setItem('remote_url', v || '')
      },
      getRemoteUrl: function () {
        return LS.getItem('remote_url') || ''
      },
      setLanToken: function (v) {
        LS.setItem('lan_token', v || '')
      },
      getLanToken: function () {
        return LS.getItem('lan_token') || ''
      },
      listDrafts: function () {
        return JSON.stringify(
          readIndex().map(function (name) {
            return { path: name, mtime: 0, size: (LS.getItem('draft:' + name) || '').length }
          }),
        )
      },
      readDraft: function (name) {
        return LS.getItem('draft:' + name) || ''
      },
      writeDraft: function (name, content) {
        var idx = readIndex()
        if (idx.indexOf(name) < 0) idx.push(name)
        LS.setItem('drafts_index', JSON.stringify(idx))
        LS.setItem('draft:' + name, content)
        return true
      },
      deleteDraft: function (name) {
        var idx = readIndex()
        LS.setItem(
          'drafts_index',
          JSON.stringify(
            idx.filter(function (n) {
              return n !== name
            }),
          ),
        )
        LS.removeItem('draft:' + name)
        return true
      },
      exportDraft: function (name, content) {
        var blob = new Blob([content], { type: 'text/markdown;charset=utf-8' })
        var a = document.createElement('a')
        a.href = URL.createObjectURL(blob)
        a.download = String(name).split('/').pop()
        a.click()
        setTimeout(function () {
          URL.revokeObjectURL(a.href)
        }, 1000)
      },
      platformInfo: function () {
        return JSON.stringify({ platform: 'browser', sdk: 0, model: '桌面浏览器', version: 'dev' })
      },
    }
  }

  var hasNative = true // 走到这里一定有（要么真桥，要么替身）  /* ── 小工具 ───────────────────────────────────────── */
  function toast(msg, kind) {
    var el = $('toast')
    el.textContent = msg
    el.className = 'toast show ' + (kind || '')
    clearTimeout(toast._t)
    toast._t = setTimeout(function () {
      el.className = 'toast ' + (kind || '')
    }, 2600)
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
    })
  }

  /*
   * 离线稿件的存储名。
   *
   * 手机上按名字扁平存放（filesDir/drafts/<名字>），不能建子目录，
   * 所以把路径里的 / 换成 __：posts/2026/foo.md → posts__2026__foo.md。
   *
   * 界面上一律用真实路径，只有读写原生存储时才换算 ——
   * 否则列表和标题里会冒出带 __ 的怪名字。
   */
  function storeName(path) {
    return String(path).replace(/^\/+/, '').replace(/\//g, '__')
  }

  function realPath(name) {
    return String(name).replace(/__/g, '/')
  }

  /** 去掉 frontmatter，只留正文给预览 */
  function stripFrontmatter(text) {
    if (text.slice(0, 3) !== '---') return text
    var end = text.indexOf('\n---', 3)
    if (end === -1) return text
    return text.slice(text.indexOf('\n', end + 1) + 1)
  }

  /** 从 frontmatter 里抠出几个字段（不引 yaml 库，够用就行） */
  function readFrontmatter(text) {
    var out = {}
    if (text.slice(0, 3) !== '---') return out
    var end = text.indexOf('\n---', 3)
    if (end === -1) return out
    var block = text.slice(3, end)
    block.split('\n').forEach(function (line) {
      var m = line.match(/^([A-Za-z_][\w-]*)\s*:\s*(.*)$/)
      if (!m) return
      var key = m[1]
      var val = m[2].trim()
      if (
        (val.charAt(0) === '"' && val.charAt(val.length - 1) === '"') ||
        (val.charAt(0) === "'" && val.charAt(val.length - 1) === "'")
      ) {
        val = val.slice(1, -1)
      }
      if (val.charAt(0) === '[') {
        try {
          out[key] = JSON.parse(val.replace(/'/g, '"'))
        } catch {
          out[key] = val
        }
      } else {
        out[key] = val
      }
    })
    return out
  }

  /* ── 请求层：远程与离线共用一套接口 ───────────────── */

  /* ── 请求层：远程与离线共用一套接口 ───────────────── */

  /** 局域网令牌：由电脑端 Studio 启动时打印，填一次存在本机 */
  function lanToken() {
    if (hasNative) return window.StudioNative.getLanToken() || ''
    return localStorage.getItem('studio_lan_token') || ''
  }

  /**
   * 组装一次请求的载荷。
   *
   * 令牌只要有就带上，不看当前模式：探测连接时 MODE 还是 offline，
   * 要是按模式判断，第一次连电脑就永远 401。离线模式下压根不发请求，
   * 多带一个头没有副作用。
   */
  function buildPayload(url, options) {
    options = options || {}
    var headers = { 'Content-Type': 'application/json' }
    var t = lanToken()
    if (t) headers['X-Studio-Token'] = t
    if (options.headers) {
      Object.keys(options.headers).forEach(function (k) {
        headers[k] = options.headers[k]
      })
    }
    return {
      url: url,
      method: options.method || 'GET',
      body: options.body || '',
      headers: headers,
      timeoutMs: options.timeoutMs || 120000,
    }
  }

  /** 把原生返回的 {ok,status,body,error} 拆成 Promise */
  function unwrapNative(raw) {
    var res
    try {
      res = JSON.parse(raw)
    } catch {
      return Promise.reject(new Error('原生返回无法解析'))
    }
    if (res.error) return Promise.reject(new Error(res.error))
    if (!res.ok) {
      var msg = 'HTTP ' + res.status
      if (res.status === 401) {
        msg = '令牌不对或已过期（电脑重开 Studio 会换令牌）'
      } else {
        try {
          var j = JSON.parse(res.body)
          if (j.error) msg = j.error
        } catch {
          /* 非 JSON 错误体，保留状态码 */
        }
      }
      return Promise.reject(new Error(msg))
    }
    try {
      return Promise.resolve(JSON.parse(res.body))
    } catch {
      return Promise.reject(new Error('返回不是 JSON'))
    }
  }

  /**
   * 同步请求：几秒内能回来的用这个（列表、读文件、保存）。
   * 在桌面浏览器里调试时退回 fetch。
   */
  function httpJson(url, options) {
    var payload = buildPayload(url, options)
    if (!realBridge) {
      var init = { method: payload.method, headers: payload.headers }
      if (payload.body) init.body = payload.body
      return fetch(url, init).then(function (r) {
        return r.text().then(function (t) {
          return unwrapNative(JSON.stringify({ ok: r.ok, status: r.status, body: t }))
        })
      })
    }
    return unwrapNative(window.StudioNative.httpRequest(JSON.stringify(payload)))
  }

  /**
   * 异步请求：构建与发布这类要跑好几分钟的走这个。
   * 原生开线程去做，结果由 window.studioHttpDone 送回。
   * 同步版会把 WebView 的 JS 线程占死，界面整个冻住。
   */
  var asyncSeq = 0
  var asyncPending = {}

  function httpJsonAsync(url, options) {
    if (!realBridge) return httpJson(url, options)
    var payload = buildPayload(url, options)
    var id = 'r' + ++asyncSeq
    return new Promise(function (resolve, reject) {
      asyncPending[id] = { resolve: resolve, reject: reject }
      window.StudioNative.httpRequestAsync(JSON.stringify(payload), id)
    })
  }

  // 原生线程完成后回调到这里。对不上 id 就当没发生（页面可能已经重开）。
  window.studioHttpDone = function (id, raw) {
    var slot = asyncPending[id]
    if (!slot) return
    delete asyncPending[id]
    unwrapNative(raw).then(slot.resolve, slot.reject)
  }

  function api(path, options) {
    return httpJson(remoteBase + path, options)
  }

  function apiAsync(path, options) {
    return httpJsonAsync(remoteBase + path, options)
  }

  /* ── 模式切换 ─────────────────────────────────────── */
  function setModeChip() {
    var chip = $('mode-chip')
    var text = $('mode-text')
    if (MODE === 'remote') {
      chip.className = 'mode-chip remote'
      text.textContent = '已连接电脑'
    } else {
      chip.className = 'mode-chip offline'
      text.textContent = '离线'
    }
    $('e-export').hidden = MODE === 'remote'
    $('pub-state').textContent =
      MODE === 'remote'
        ? '构建与发布在电脑上执行。'
        : '离线模式没有构建与发布——这两件事需要完整的仓库，请在电脑上做。'
    ;['pub-index', 'pub-full', 'pub-go'].forEach(function (id) {
      $(id).disabled = MODE !== 'remote'
    })
  }

  function probeRemote(base) {
    return httpJson(base + '/api/health').then(function (d) {
      if (!d.ok) throw new Error('健康检查失败')
      return d
    })
  }

  function useRemote(base) {
    return probeRemote(base).then(function () {
      remoteBase = base
      MODE = 'remote'
      if (hasNative) window.StudioNative.setRemoteUrl(base)
      setModeChip()
      toast('已连接电脑 Studio', 'ok')
      return loadPosts()
    })
  }

  function useOffline() {
    MODE = 'offline'
    remoteBase = ''
    if (hasNative) window.StudioNative.setRemoteUrl('')
    setModeChip()
    return loadPosts()
  }

  /* ── 文章列表 ─────────────────────────────────────── */

  function loadPosts() {
    if (MODE === 'remote') {
      return api('/api/posts').then(function (d) {
        posts = d.posts || []
        renderPosts()
      })
    }
    // 离线：稿件存在应用目录，文件名就是路径（扁平存放）
    var raw = hasNative ? window.StudioNative.listDrafts() : '[]'
    var files
    try {
      files = JSON.parse(raw)
    } catch {
      files = []
    }
    posts = files
      .map(function (f) {
        var text = hasNative ? window.StudioNative.readDraft(f.path) : ''
        var fm = readFrontmatter(text)
        // 存储名还原成真实路径（见 storeName）
        var shown = realPath(f.path)
        return {
          path: shown,
          title: fm.title || shown,
          date: fm.date || new Date(f.mtime).toISOString().slice(0, 10),
          category: fm.category || '',
          tags: Array.isArray(fm.tags) ? fm.tags : [],
          offline: true,
        }
      })
      .sort(function (a, b) {
        return String(b.date).localeCompare(String(a.date))
      })
    renderPosts()
  }

  function renderPosts() {
    var q = $('p-filter').value.trim().toLowerCase()
    var list = posts.filter(function (p) {
      return !q || (p.title + ' ' + p.path).toLowerCase().indexOf(q) >= 0
    })
    if (!list.length) {
      $('p-list').innerHTML =
        '<p class="empty">' +
        (q
          ? '没有匹配的文章'
          : MODE === 'remote'
            ? '电脑上没有文章'
            : '还没有离线稿件，点「新建」开始') +
        '</p>'
      return
    }
    $('p-list').innerHTML = list
      .map(function (p) {
        return (
          '<button data-path="' +
          esc(p.path) +
          '" class="' +
          (p.path === currentPath ? 'on' : '') +
          '">' +
          '<div class="t">' +
          esc(p.title || '(无标题)') +
          '</div>' +
          '<div class="s">' +
          esc((p.date || '无日期') + ' · ' + (p.category || '无分类') + ' · ' + p.path) +
          '</div>' +
          (p.tags && p.tags.length
            ? '<div class="chips">' +
              p.tags
                .map(function (t) {
                  return '<span class="chip">' + esc(t) + '</span>'
                })
                .join('') +
              '</div>'
            : '') +
          '</button>'
        )
      })
      .join('')
    Array.prototype.forEach.call($('p-list').querySelectorAll('button'), function (btn) {
      btn.onclick = function () {
        if (btn.dataset.path === currentPath && !dirty) return
        if (!confirmDiscard()) return
        openPost(btn.dataset.path)
      }
    })
  }

  function markActive() {
    Array.prototype.forEach.call($('p-list').querySelectorAll('button'), function (b) {
      b.classList.toggle('on', b.dataset.path === currentPath)
    })
  }

  function confirmDiscard() {
    if (!dirty) return true
    if (!confirm('当前文章有未保存的改动，继续会丢掉这些改动。\n继续？')) return false
    dirty = false
    return true
  }

  /* ── 打开 / 保存 / 删除 ───────────────────────────── */

  function openPost(path) {
    var p
    if (MODE === 'remote') {
      p = api('/api/post?path=' + encodeURIComponent(path)).then(function (d) {
        return d.content
      })
    } else {
      p = Promise.resolve(hasNative ? window.StudioNative.readDraft(storeName(path)) : '')
    }
    return p.then(function (content) {
      currentPath = path
      $('editor-card').hidden = false
      $('e-title').textContent = path.split('/').pop()
      $('e-path').value = path
      $('e-body').value = content
      $('e-render').hidden = true
      $('e-render').innerHTML = ''
      $('e-status').textContent = ''
      dirty = false
      markActive()
      // 手机屏幕小，打开后直接滚到编辑器
      $('editor-card').scrollIntoView({ behavior: 'smooth', block: 'start' })
    })
  }

  function savePost() {
    var path = $('e-path').value.trim()
    var body = $('e-body').value
    if (!path) return toast('先填文件路径', 'err')
    if (!body.trim()) return toast('正文是空的', 'err')
    var fm = readFrontmatter(body)
    if (!fm.title) return toast('frontmatter 里缺少 title', 'err')

    $('e-save').disabled = true
    var job
    if (MODE === 'remote') {
      job = api('/api/post', {
        method: 'POST',
        body: JSON.stringify({ path: path, content: body }),
      }).then(function (d) {
        $('e-status').textContent = '已保存' + (d.backup ? ' · 旧版已备份' : '')
        toast(d.warnings && d.warnings.length ? '已保存，但有提醒' : '已保存', 'ok')
        if (d.warnings && d.warnings.length) console.warn(d.warnings.join('；'))
      })
    } else {
      var ok = hasNative ? window.StudioNative.writeDraft(storeName(path), body) : false
      job = ok
        ? Promise.resolve().then(function () {
            $('e-status').textContent = '已存到手机'
            toast('已存到手机', 'ok')
          })
        : Promise.reject(new Error('写入失败'))
    }
    return job
      .then(function () {
        dirty = false
        return loadPosts()
      })
      .then(function () {
        // 两边都记真实路径：列表里比对的是 p.path（也是真实路径）
        currentPath = path
        markActive()
      })
      .catch(function (err) {
        toast(err.message, 'err')
      })
      .then(function () {
        $('e-save').disabled = false
      })
  }

  function deletePost() {
    if (!currentPath) return toast('先选择一篇', 'err')
    if (!confirm('删除「' + currentPath.split('/').pop() + '」？')) return
    $('e-delete').disabled = true
    var job
    if (MODE === 'remote') {
      job = api('/api/post', {
        method: 'DELETE',
        body: JSON.stringify({ path: currentPath }),
      }).then(function () {
        toast('已删除，记得重建索引', 'ok')
      })
    } else {
      var ok = hasNative ? window.StudioNative.deleteDraft(storeName(currentPath)) : false
      job = ok
        ? Promise.resolve().then(function () {
            toast('已删除', 'ok')
          })
        : Promise.reject(new Error('删除失败'))
    }
    return job
      .then(function () {
        currentPath = ''
        $('editor-card').hidden = true
        $('e-body').value = ''
        $('e-path').value = ''
        $('e-title').textContent = '未选择'
        dirty = false
        return loadPosts()
      })
      .catch(function (err) {
        toast(err.message, 'err')
      })
      .then(function () {
        $('e-delete').disabled = false
      })
  }

  function newPost() {
    if (!confirmDiscard()) return
    var today = new Date().toISOString().slice(0, 10)
    var slug = prompt('文件名（英文/数字/短横线）', 'my-new-post')
    if (!slug) return
    var clean = String(slug)
      .trim()
      .replace(/[^a-zA-Z0-9-]/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-+|-+$/g, '')
    if (!clean) return toast('文件名不能为空', 'err')
    var path = 'posts/' + today.slice(0, 4) + '/' + clean + '.md'
    var content =
      '---\ntitle: 新文章\ndate: ' +
      today +
      '\ncategory: essay\ntags: []\nsummary: \n---\n\n正文从这里开始。\n'
    currentPath = ''
    $('editor-card').hidden = false
    $('e-title').textContent = clean + '.md'
    $('e-path').value = path
    $('e-body').value = content
    $('e-status').textContent = '尚未保存'
    $('e-render').hidden = true
    dirty = true
    markActive()
    $('editor-card').scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  /* ── 预览 ─────────────────────────────────────────── */
  function preview() {
    var text = $('e-body').value
    var box = $('e-render')
    box.hidden = false
    box.scrollIntoView({ behavior: 'smooth', block: 'start' })

    /*
     * 远程模式用电脑端的 /api/preview：那里跑的是和线上同一套
     * markdown-it-async + Shiki，代码块颜色、结构都和最终页面一致。
     * 手机自带的 markdown-it 只有基础渲染，看不出代码高亮对不对。
     * 离线模式没有电脑可问，才退回本地渲染。
     */
    if (MODE === 'remote') {
      box.innerHTML = '<p class="muted">渲染中…</p>'
      api('/api/preview', {
        method: 'POST',
        body: JSON.stringify({ markdown: stripFrontmatter(text) }),
      })
        .then(function (d) {
          box.innerHTML = d.html || '<p class="muted">没有内容</p>'
        })
        .catch(function (err) {
          // 电脑连不上时不要留白：本地渲染一份，至少能看结构
          box.innerHTML =
            '<p class="muted" style="color: var(--warn)">电脑渲染失败（' +
            esc(err.message) +
            '），下面是手机端渲染的近似效果</p>' +
            (md
              ? md.render(stripFrontmatter(text))
              : '<pre>' + esc(stripFrontmatter(text)) + '</pre>')
        })
      return
    }

    var body = stripFrontmatter(text)
    if (md) {
      box.innerHTML = md.render(body)
    } else {
      // 没有 markdown-it 时退化成纯文本，至少能看见内容
      box.innerHTML = '<pre>' + esc(body) + '</pre>'
    }
  }

  /* ── 发布（仅远程）───────────────────────────────── */
  /*
   * 构建要跑几分钟，所以走 httpJsonAsync + 较长的原生读超时。
   * 同步发的话，页面在这段时间里完全没有响应，用户会以为崩了。
   */
  function runBuild(task) {
    if (MODE !== 'remote') return toast('离线模式不能构建', 'err')
    var full = task === 'full'
    $('pub-log').textContent = full
      ? '正在完整构建（约 8—12 分钟，期间页面可以正常滚动）…'
      : '正在重建内容索引（约 1 分钟）…'
    $('pub-index').disabled = true
    $('pub-full').disabled = true
    return apiAsync('/api/build', {
      method: 'POST',
      body: JSON.stringify({ task: task }),
      timeoutMs: full ? 1000000 : 400000,
    })
      .then(function (d) {
        $('pub-log').textContent = d.output || '完成'
        toast(d.ok ? '构建完成' : '构建失败，看日志', d.ok ? 'ok' : 'err')
      })
      .catch(function (err) {
        $('pub-log').textContent = err.message
        toast(err.message, 'err')
      })
      .then(function () {
        $('pub-index').disabled = false
        $('pub-full').disabled = false
      })
  }

  function publish() {
    if (MODE !== 'remote') return toast('离线模式不能发布', 'err')
    if (!confirm('发布 = 依次提交并推送数据仓库与主站，线上 2—5 分钟后生效。\n现在发布？')) return
    $('pub-log').textContent = '正在发布…先推数据仓库，再推主站。'
    $('pub-go').disabled = true
    return apiAsync('/api/publish', { method: 'POST', body: '{}', timeoutMs: 900000 })
      .then(function (d) {
        $('pub-log').textContent =
          (d.steps || [])
            .map(function (s) {
              return '[' + (s.ok ? '✓' : '✗') + '] ' + s.name + '\n' + String(s.output || '').trim()
            })
            .join('\n\n') + (d.error ? '\n\n' + d.error : '\n\n发布完成，GitHub Pages 正在构建。')
        toast(d.ok ? '发布完成，2—5 分钟后生效' : '发布未完成，看日志', d.ok ? 'ok' : 'err')
      })
      .catch(function (err) {
        $('pub-log').textContent = '发布失败：' + err.message
        toast(err.message, 'err')
      })
      .then(function () {
        $('pub-go').disabled = false
      })
  }

  /* ── GitHub Device Flow ────────────────────────────
   *
   * 流程（OAuth Device Flow，RFC 8628）：
   *   1. POST https://github.com/login/device/code  { client_id, scope }
   *      → device_code, user_code, verification_uri, interval
   *   2. 把 user_code 显示给用户，让他在 github.com/login/device 输入
   *   3. 每隔 interval 秒 POST https://github.com/login/oauth/access_token
   *      → 待授权时返回 authorization_pending，成功后返回 access_token
   *
   * 为什么用它：手机上打不了「复制粘贴一长串 PAT」的苦工，
   * Device Flow 只需要输入 8 位码，且令牌是 GitHub 直接发给 App 的。
   * client_id 不是密钥（公开可见），真正的令牌才需要保密。
   */
  var GH_CODE_URL = 'https://github.com/login/device/code'
  var GH_TOKEN_URL = 'https://github.com/login/oauth/access_token'
  var GH_SCOPE = 'repo'

  var deviceTimer = 0
  var deviceState = null

  function postForm(url, fields) {
    // GitHub 这两个端点要 form-urlencoded，不是 JSON
    var body = Object.keys(fields)
      .map(function (k) {
        return encodeURIComponent(k) + '=' + encodeURIComponent(fields[k])
      })
      .join('&')
    if (hasNative) {
      var raw = window.StudioNative.httpRequest(
        JSON.stringify({
          url: url,
          method: 'POST',
          body: body,
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            Accept: 'application/json',
          },
        }),
      )
      var res = JSON.parse(raw)
      if (res.error) return Promise.reject(new Error(res.error))
      try {
        var j = JSON.parse(res.body)
        if (j.error && j.error !== 'authorization_pending') {
          return Promise.reject(new Error(j.error_description || j.error))
        }
        return Promise.resolve(j)
      } catch {
        return Promise.reject(new Error('授权服务返回无法解析'))
      }
    }
    return fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: body,
    }).then(function (r) {
      return r.json()
    })
  }

  function startDeviceFlow() {
    var clientId =
      $('s-client-id').value.trim() || (hasNative ? window.StudioNative.getClientId() : '')
    if (!clientId) {
      toast('先填 OAuth App 的 client_id', 'err')
      $('s-client-id').focus()
      return
    }
    if (hasNative) window.StudioNative.setClientId(clientId)

    $('dev-hint').textContent = '正在请求设备码…'
    $('dev-code').textContent = '──────'
    $('dev-status').textContent = ''
    openSheet(true)

    postForm(GH_CODE_URL, { client_id: clientId, scope: GH_SCOPE })
      .then(function (d) {
        if (!d.device_code) throw new Error('没有拿到 device_code')
        deviceState = {
          code: d.device_code,
          interval: Math.max(5, d.interval || 5),
          clientId: clientId,
        }
        $('dev-code').textContent = d.user_code
        $('dev-hint').textContent = '在 GitHub 页面输入下面这串码，然后点 Authorize。'
        $('dev-status').textContent = '等待授权…'
        $('dev-open').onclick = function () {
          window.open(d.verification_uri || 'https://github.com/login/device', '_blank')
        }
        $('dev-open').dataset.uri = d.verification_uri || 'https://github.com/login/device'
        pollDeviceToken()
      })
      .catch(function (err) {
        $('dev-hint').textContent = '拿不到设备码'
        $('dev-status').textContent = err.message
        toast(err.message, 'err')
      })
  }

  function pollDeviceToken() {
    clearTimeout(deviceTimer)
    if (!deviceState) return
    postForm(GH_TOKEN_URL, {
      client_id: deviceState.clientId,
      device_code: deviceState.code,
      grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
    })
      .then(function (d) {
        if (d.access_token) {
          if (hasNative) window.StudioNative.setToken(d.access_token)
          $('dev-status').textContent = '已授权。'
          $('dev-hint').textContent = '授权完成，可以关掉这个面板了。'
          $('dev-code').textContent = '✓'
          toast('GitHub 已授权', 'ok')
          deviceState = null
          refreshTokenState()
          return
        }
        if (d.error === 'authorization_pending') {
          deviceTimer = setTimeout(pollDeviceToken, deviceState.interval * 1000)
          return
        }
        if (d.error === 'slow_down') {
          deviceState.interval += 5
          deviceTimer = setTimeout(pollDeviceToken, deviceState.interval * 1000)
          return
        }
        if (d.error === 'expired_token') {
          $('dev-status').textContent = '设备码过期了，重新点「授权」。'
          deviceState = null
          return
        }
        if (d.error === 'access_denied') {
          $('dev-status').textContent = '你在 GitHub 上拒绝了授权。'
          deviceState = null
          return
        }
        $('dev-status').textContent = d.error_description || d.error || '未知状态'
        deviceTimer = setTimeout(pollDeviceToken, deviceState.interval * 1000)
      })
      .catch(function (err) {
        $('dev-status').textContent = err.message
        deviceTimer = setTimeout(pollDeviceToken, deviceState.interval * 1000)
      })
  }

  function refreshTokenState() {
    var token = hasNative ? window.StudioNative.getToken() : ''
    var clientId = hasNative ? window.StudioNative.getClientId() : ''
    $('s-client-id').value = clientId || ''
    $('s-token-state').textContent = token ? '已授权（令牌存在本机）' : '未授权'
    $('gh-state').textContent = token ? '已授权，可以直接推送' : '未授权'
    // 直传本来就不依赖电脑，离线模式下才最有用，所以只看有没有令牌
    $('gh-push').disabled = !token
  }

  function openSheet(on) {
    $('sheet-scrim').classList.toggle('on', on)
    $('dev-sheet').classList.toggle('on', on)
    // 收起来时摘出无障碍树，否则读屏会把没打开的对话框念出来
    $('dev-sheet').setAttribute('aria-hidden', on ? 'false' : 'true')
  }

  /* ── GitHub 直传 ────────────────────────────────────
   *
   * 【为什么不用电脑】
   * 远程模式要电脑开着、同 Wi-Fi。人在外面时这两条都不成立，
   * 但手机里已经写好了稿子 —— 那就直接调 GitHub API 提交。
   *
   * 【怎么提交】
   * 走 Git Data API 的三步，而不是逐个文件调 Contents API：
   *   1. GET  /git/ref/heads/main        取当前 commit 的 sha
   *   2. GET  /git/commits/<sha>         取它的 tree sha
   *   3. POST /git/trees                 建新 tree（带 base_tree，只写变化的文件）
   *   4. POST /git/commits               建新 commit
   *   5. PATCH /git/refs/heads/main      把分支指过去
   * 逐文件提交会产生 N 个 commit，GitHub Actions 会触发 N 次构建；
   * 这里一次提交解决，只触发一次。
   *
   * 【能推什么】
   * 只有稿件（.md）。图片、小说、漫画动辄几十 MB，走 API 又慢又容易断，
   * 那种还是回电脑用 git push。
   */
  var GH_API = 'https://api.github.com'
  var GH_OWNER = 'jiaonojue'
  // 只推主站仓库。图片 / 小说 / 漫画在 blog-data，动辄几十 MB，
  // 走 API 又慢又容易断，那种还是回电脑用 git push。
  var GH_BLOG = 'blog'
  // 开发时指向本机假服务，验证调用顺序用；正常永远是上面那个。
  // 优先读 window.__GH_API__，其次读地址栏 ?ghApi=（只对 localhost 生效，
  // 免得有人用链接把请求导到别处）
  if (window.__GH_API__) {
    GH_API = window.__GH_API__
  } else if (
    /^(127\.0\.0\.1|localhost)$/.test(location.hostname) &&
    /[?&]ghApi=/.test(location.search)
  ) {
    GH_API = decodeURIComponent(location.search.match(/[?&]ghApi=([^&]*)/)[1])
  }

  function ghRequest(url, options) {
    options = options || {}
    var token = window.StudioNative.getToken()
    if (!token) return Promise.reject(new Error('还没有授权 GitHub'))
    /*
     * 走 httpJson 而不是直接调原生桥：这样同一段逻辑在电脑浏览器里
     * 也能用 fetch 跑（验证时很有用），App 里仍然走原生代发。
     * 注意别带 X-Studio-Token —— 那是电脑 Studio 的令牌，不该发给 GitHub。
     */
    return httpJson(url, {
      method: options.method || 'GET',
      body: options.body ? JSON.stringify(options.body) : '',
      headers: {
        Accept: 'application/vnd.github+json',
        Authorization: 'Bearer ' + token,
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'Studio-Mobile',
      },
      timeoutMs: 120000,
    })
  }

  /**
   * 把一批文件提交到某个仓库的 main 分支。
   * files: [{ path: 'content/posts/2026/x.md', content: '...' }]
   */
  function ghCommitFiles(repo, files, message) {
    var headSha, treeSha
    return ghRequest(GH_API + '/repos/' + GH_OWNER + '/' + repo + '/git/ref/heads/main')
      .then(function (ref) {
        headSha = ref.object.sha
        return ghRequest(GH_API + '/repos/' + GH_OWNER + '/' + repo + '/git/commits/' + headSha)
      })
      .then(function (commit) {
        treeSha = commit.tree.sha
        return ghRequest(GH_API + '/repos/' + GH_OWNER + '/' + repo + '/git/trees', {
          method: 'POST',
          body: {
            base_tree: treeSha,
            tree: files.map(function (f) {
              return { path: f.path, mode: '100644', type: 'blob', content: f.content }
            }),
          },
        })
      })
      .then(function (tree) {
        return ghRequest(GH_API + '/repos/' + GH_OWNER + '/' + repo + '/git/commits', {
          method: 'POST',
          body: { message: message, tree: tree.sha, parents: [headSha] },
        })
      })
      .then(function (commit) {
        return ghRequest(GH_API + '/repos/' + GH_OWNER + '/' + repo + '/git/refs/heads/main', {
          method: 'PATCH',
          body: { sha: commit.sha, force: false },
        })
      })
  }

  /**
   * 直传当前这篇稿子。
   *
   * 稿件进主仓库的 content/posts/：那是文章的源文件所在。
   * 推上去之后 GitHub Actions 会自动构建，2—5 分钟后线上就有了。
   */
  function ghPushCurrent() {
    var token = window.StudioNative.getToken()
    if (!token) return toast('先授权 GitHub', 'err')

    var path = $('e-path').value.trim()
    var body = $('e-body').value
    if (!path) return toast('先选择或新建一篇', 'err')
    if (!body.trim()) return toast('正文是空的', 'err')

    // 只允许推 content/posts/ 下的 .md：别的路径不该从手机端改
    var rel = path.replace(/^\/+/, '')
    if (rel.indexOf('posts/') !== 0) rel = 'posts/' + rel
    if (!/\.md$/.test(rel)) rel += '.md'
    var repoPath = 'content/' + rel

    var fm = readFrontmatter(body)
    if (!fm.title) return toast('frontmatter 里缺少 title', 'err')

    var msg =
      'content: ' +
      (fm.title || rel) +
      '\n\n从 Studio 手机版直传（' +
      new Date().toISOString().slice(0, 16).replace('T', ' ') +
      '）\n'

    $('gh-push').disabled = true
    $('gh-status').textContent = '正在提交 ' + repoPath + ' …'
    var log = $('gh-log')
    log.hidden = false
    log.textContent = ''

    ghCommitFiles(GH_BLOG, [{ path: repoPath, content: body }], msg)
      .then(function () {
        $('gh-status').textContent = '已提交，GitHub Actions 正在构建（2—5 分钟）'
        log.textContent = '✓ ' + repoPath + '\n\n线上地址（构建完成后）：\n' + postUrlOf(rel)
        toast('已直传 GitHub', 'ok')
      })
      .catch(function (err) {
        $('gh-status').textContent = '直传失败'
        log.textContent = '✗ ' + err.message
        toast(err.message, 'err')
      })
      .then(function () {
        $('gh-push').disabled = false
      })
  }

  /** 由 posts/2026/x.md 推出线上路径，方便作者自己点开确认 */
  function postUrlOf(rel) {
    var m = rel.match(/^posts\/(\d{4})\/(.+)\.md$/)
    if (!m) return 'https://jiaonojue.github.io/blog/'
    return 'https://jiaonojue.github.io/blog/posts/' + m[1] + '/' + m[2]
  }

  /* ── 设置与连接 ───────────────────────────────────── */
  function connect() {
    var base = $('s-remote').value.trim().replace(/\/+$/, '')
    if (!base) return toast('先填电脑地址', 'err')
    if (!/^https?:\/\//.test(base)) base = 'http://' + base
    // 令牌先落盘再探测：buildPayload 读的是存储里的那份
    var token = $('s-token').value.trim()
    if (hasNative) window.StudioNative.setLanToken(token)
    else localStorage.setItem('studio_lan_token', token)

    $('s-status').textContent = '正在连接 ' + base + ' …'
    useRemote(base)
      .then(function () {
        $('s-status').textContent = '已连接：' + base
      })
      .catch(function (err) {
        $('s-status').textContent =
          '连不上：' + err.message + '（检查电脑是否开着 Studio、是否同一 Wi-Fi、令牌对不对）'
        toast('连接失败', 'err')
      })
  }

  /* ── 启动 ─────────────────────────────────────────── */
  function boot() {
    // 视图切换
    Array.prototype.forEach.call(document.querySelectorAll('.tabs button'), function (btn) {
      btn.onclick = function () {
        Array.prototype.forEach.call(document.querySelectorAll('.tabs button'), function (b) {
          b.classList.toggle('on', b === btn)
        })
        var target = 'view-' + btn.dataset.view
        Array.prototype.forEach.call(document.querySelectorAll('.view'), function (v) {
          v.classList.toggle('on', v.id === target)
        })
      }
    })

    // 文章面板
    $('p-new').onclick = newPost
    $('p-filter').oninput = renderPosts
    $('e-save').onclick = savePost
    $('e-delete').onclick = deletePost
    $('e-preview').onclick = preview
    $('e-export').onclick = function () {
      if (!hasNative) return toast('只有 App 里才能导出', 'err')
      window.StudioNative.exportDraft($('e-path').value || 'untitled.md', $('e-body').value)
      toast('选择保存位置')
    }
    $('e-body').addEventListener('input', function () {
      dirty = true
    })
    $('e-path').addEventListener('input', function () {
      dirty = true
    })

    // 发布面板
    $('pub-index').onclick = function () {
      runBuild('index')
    }
    $('pub-full').onclick = function () {
      runBuild('full')
    }
    $('pub-go').onclick = publish

    // 设置面板
    $('s-connect').onclick = connect
    $('s-offline').onclick = function () {
      useOffline().then(function () {
        $('s-status').textContent = '已切到离线模式'
        toast('离线模式', 'ok')
      })
    }
    $('s-gh-login').onclick = startDeviceFlow
    $('gh-push').onclick = ghPushCurrent
    $('gh-login').onclick = function () {
      // 从发布页也能直接开授权
      Array.prototype.forEach.call(document.querySelectorAll('.tabs button'), function (b) {
        b.classList.toggle('on', b.dataset.view === 'settings')
      })
      Array.prototype.forEach.call(document.querySelectorAll('.view'), function (v) {
        v.classList.toggle('on', v.id === 'view-settings')
      })
      startDeviceFlow()
    }
    $('s-gh-logout').onclick = function () {
      if (!hasNative) return
      window.StudioNative.clearToken()
      refreshTokenState()
      toast('已清除令牌', 'ok')
    }
    $('dev-close').onclick = function () {
      openSheet(false)
      clearTimeout(deviceTimer)
      deviceState = null
    }
    $('dev-scrim').onclick = function () {
      openSheet(false)
    }
    $('sheet-scrim').onclick = function () {
      openSheet(false)
    }
    $('dev-copy').onclick = function () {
      var code = $('dev-code').textContent
      if (!code || code === '──────') return
      if (navigator.clipboard) {
        navigator.clipboard.writeText(code).then(function () {
          toast('已复制', 'ok')
        })
      } else {
        toast('复制失败，请手动记下', 'err')
      }
    }
    $('btn-config').onclick = function () {
      Array.prototype.forEach.call(document.querySelectorAll('.tabs button'), function (b) {
        b.classList.toggle('on', b.dataset.view === 'settings')
      })
      Array.prototype.forEach.call(document.querySelectorAll('.view'), function (v) {
        v.classList.toggle('on', v.id === 'view-settings')
      })
    }

    // 系统返回键：先关面板
    window.studioHandleBack = function () {
      if ($('dev-sheet').classList.contains('on')) {
        openSheet(false)
        clearTimeout(deviceTimer)
        return true
      }
      return false
    }

    // 被其他应用「打开方式」带进来的文件
    window.studioReceiveImport = function (name, text) {
      if (!confirmDiscard()) return
      var today = new Date().toISOString().slice(0, 10)
      var base = String(name || 'imported.md').replace(/\.[^.]+$/, '')
      var clean = base
        .replace(/[^\w\u4e00-\u9fa5-]/g, '-')
        .replace(/-+/g, '-')
        .slice(0, 40)
      var path = 'posts/' + today.slice(0, 4) + '/' + (clean || 'imported') + '.md'
      var hasFm = text.slice(0, 3) === '---'
      var body = hasFm
        ? text
        : '---\ntitle: ' +
          (base || '导入的文档') +
          '\ndate: ' +
          today +
          '\ncategory: essay\ntags: []\nsummary: \n---\n\n' +
          text
      currentPath = ''
      $('editor-card').hidden = false
      $('e-title').textContent = (clean || 'imported') + '.md'
      $('e-path').value = path
      $('e-body').value = body
      $('e-status').textContent = '从其他应用导入，点「保存」存到手机'
      dirty = true
      markActive()
      toast('已导入「' + (base || '文档') + '」')
    }

    // 平台信息
    if (hasNative) {
      try {
        var info = JSON.parse(window.StudioNative.platformInfo())
        $('about-text').textContent =
          'Studio 手机版 ' +
          (info.version || '') +
          ' · Android ' +
          (info.sdk || '') +
          ' · ' +
          (info.model || '')
      } catch {
        $('about-text').textContent = 'Studio 手机版'
      }
    } else {
      $('about-text').textContent = 'Studio 手机版（桌面浏览器调试模式）'
    }

    // 恢复上次的连接
    var saved = hasNative ? window.StudioNative.getRemoteUrl() : ''
    var savedToken = hasNative ? window.StudioNative.getLanToken() : ''
    if (savedToken) $('s-token').value = savedToken
    if (saved) {
      $('s-remote').value = saved
      probeRemote(saved)
        .then(function () {
          remoteBase = saved
          MODE = 'remote'
          setModeChip()
          return loadPosts()
        })
        .catch(function () {
          // 连不上就退回离线，不打扰用户
          MODE = 'offline'
          setModeChip()
          return loadPosts()
        })
    } else {
      MODE = 'offline'
      setModeChip()
      loadPosts()
    }

    refreshTokenState()
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot)
  } else {
    boot()
  }
})()
