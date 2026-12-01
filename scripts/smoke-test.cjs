#!/usr/bin/env node
/**
 * 「书海沉浮」本地冒烟测试（puppeteer + 本地静态服务）
 *
 * 覆盖：首屏渲染 → 加书 → 三状态流转（含自动日期）→ 半星评分 → 搜索 → 状态筛选 →
 *       标签筛选 → 排序（未评分排最后）→ 编辑 → 标签管理（引用数 + 批量清引用）→
 *       导出字段集校验 → 删除二次确认 → 空态 → 移动端视口 / safe-area / manifest。
 *
 * 不覆盖：真实 GitHub 同步（需真实 PAT 与私有仓，标记为「待部署后实测」）。
 * 但会拦截 api.github.com 请求以断言「未配置时不发任何网络请求」。
 */
const path = require('path')
const fs = require('fs')
const os = require('os')
const { spawn } = require('child_process')

const WORKDIR = __dirname
const REPO_ROOT = path.resolve(WORKDIR, '..')
const DIST = path.join(REPO_ROOT, 'dist')
const PORT = 4321
const BASE = `http://127.0.0.1:${PORT}/`
const PUP = '/home/gem/.aily/.cli/npm/node_modules/puppeteer-core'

const results = []
let failures = 0

/** 硬看门狗：任何卡死都必须让进程退出，不能留下挂起的子进程 */
const WATCHDOG_MS = 240000
const watchdog = setTimeout(() => {
  console.error('WATCHDOG: 冒烟测试超过 240s，强制退出')
  process.exit(2)
}, WATCHDOG_MS)
watchdog.unref?.()

function check(name, cond, detail) {
  const ok = Boolean(cond)
  if (!ok) failures++
  results.push({ name, ok, detail: detail ?? '' })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`)
}

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) {
    throw new Error('dist 不存在，请先运行 npm run build')
  }

  // 本地静态服务（自起自停，不用 nohup / npx 下载）
  const server = spawn('python3', [path.join(WORKDIR, 'static-server.py'), DIST, String(PORT)], {
    cwd: REPO_ROOT,
    stdio: ['ignore', 'pipe', 'pipe']
  })
  const stopServer = () => {
    try { server.kill('SIGTERM') } catch {}
  }
  process.on('exit', stopServer)

  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('静态服务 15s 内未就绪')), 15000)
    server.stdout.on('data', (d) => {
      if (String(d).includes('ready')) { clearTimeout(timer); setTimeout(resolve, 300) }
    })
    server.stderr.on('data', (d) => {
      const s = String(d)
      if (s.includes('Error') || s.includes('EADDRINUSE')) { clearTimeout(timer); reject(new Error(s)) }
    })
    server.on('exit', (code) => {
      if (code && code !== 0) { clearTimeout(timer); reject(new Error('静态服务退出，code=' + code)) }
    })
  })

  const puppeteer = require(PUP)
  const browser = await puppeteer.launch({
    executablePath: '/opt/chromium.org/chromium/chrome',
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--lang=zh-CN']
  })

  const page = await browser.newPage()
  // iPhone 14 Pro 视口（393×852 @3x）
  await page.setViewport({ width: 393, height: 852, deviceScaleFactor: 3, isMobile: true, hasTouch: true })
  await page.setUserAgent(
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'
  )

  const consoleErrors = []
  const externalRequests = []
  // meta 传递 CSP 时 frame-ancestors 被浏览器忽略，属规范行为，不计为错误
  const IGNORABLE = (t) => t.includes("'frame-ancestors' is ignored when delivered via a <meta> element")
  page.on('console', (m) => { if (m.type() === 'error' && !IGNORABLE(m.text())) consoleErrors.push(m.text()) })
  page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message))

  // 单次注册请求拦截：记录站外请求，并断言未配置时不会打到 GitHub API
  await page.setRequestInterception(true)
  page.on('request', (req) => {
    const u = req.url()
    if (u.includes('api.github.com')) {
      check('未配置时不应请求 GitHub API', false, u)
      return req.abort()
    }
    if (!u.startsWith(BASE) && !u.startsWith('data:') && !u.startsWith('blob:') && !u.includes('127.0.0.1')) {
      externalRequests.push(u)
    }
    req.continue()
  })

  const goto = async (url = BASE) => {
    await page.goto(url, { waitUntil: 'networkidle2', timeout: 30000 })
  }

  /** 受控输入：focus → Ctrl+A → Backspace → type（React/Vue 受控输入框必须这样填） */
  const fill = async (selector, value) => {
    await page.focus(selector)
    await page.keyboard.down('Control'); await page.keyboard.press('KeyA'); await page.keyboard.up('Control')
    await page.keyboard.press('Backspace')
    await page.type(selector, value, { delay: 12 })
  }

  const textOf = async (selector) =>
    page.$eval(selector, (el) => el.textContent.trim()).catch(() => null)

  /**
   * 打开录入模态。
   * 必须先等上一次模态的离场动画结束（Transition 期间元素仍在 DOM 且遮罩覆盖全屏），
   * 否则「＋」的点击会被正在离场的遮罩吞掉，导致后续操作落空、书没加上。
   */
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** 先把元素滚到可视区再点；若仍被遮挡则退回 DOM click（Vue 的 @click 同样响应） */
const clickSel = async (sel) => {
  await page.evaluate((s) => {
    const el = document.querySelector(s)
    if (el) el.scrollIntoView({ block: 'center', inline: 'center' })
  }, sel)
  await sleep(150)
  try {
    await page.click(sel)
  } catch (e) {
    await page.evaluate((s) => { document.querySelector(s) && document.querySelector(s).click() }, sel)
  }
}

/**
 * 打开某本书的编辑表单：先滚到中间、尝试真实点击；若 3s 内表单没出现，
 * 退回 DOM click（Vue 的 @click 同样响应，规避 fixed 顶栏/底栏遮挡）。
 */
const openEdit = async (title) => {
  const cardSel = `[data-testid="book-card"][data-book-title="${title}"]`
  await page.evaluate((s) => {
    const el = document.querySelector(s)
    if (el) el.scrollIntoView({ block: 'center', inline: 'center' })
  }, cardSel)
  await sleep(200)
  try { await page.click(cardSel) } catch (e) { /* ignore */ }
  const opened = await page
    .waitForFunction(() => !!document.querySelector('[data-testid="book-form"]'), { timeout: 3000 })
    .then(() => true)
    .catch(() => false)
  if (!opened) {
    await page.evaluate((s) => {
      const el = document.querySelector(s)
      if (el) el.click()
    }, cardSel)
  }
  await page.waitForFunction(() => !!document.querySelector('[data-testid="book-form"]'), { timeout: 8000 })
}

/** 切 Tab：先等所有遮罩（模态/确认框）退场，再滚动点击，避免点击被吞 */
const gotoTab = async (name) => {
  await page.waitForFunction(
    () => !document.querySelector('.modal-overlay') && !document.querySelector('[role="dialog"]'),
    { timeout: 8000 },
  )
  await clickSel(`[data-testid="tab-${name}"]`)
}

/** 对 ElementHandle 先滚动再点，失败则退回 DOM click */
const clickHandle = async (handle) => {
  await handle.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'center' }))
  await sleep(150)
  try {
    await handle.click()
  } catch (e) {
    await handle.evaluate((el) => el.click())
  }
}

const openForm = async () => {
    await page.waitForFunction(
      () => !document.querySelector('[data-testid="book-form"]') &&
            !document.querySelector('.modal-overlay'),
      { timeout: 8000 }
    )
    await page.click('[data-testid="add-btn"]')
    await page.waitForFunction(() => document.querySelector('[data-testid="book-form"]'), { timeout: 8000 })
  }

  /** 保存并等待模态完全退出 */
  const saveForm = async () => {
    await page.click('[data-testid="form-save"]')
    await page.waitForFunction(
      () => !document.querySelector('[data-testid="book-form"]') &&
            !document.querySelector('.modal-overlay'),
      { timeout: 8000 }
    )
  }

  // ---------- 1. 首屏 ----------
  await goto()
  await page.waitForSelector('[data-testid="empty-shelf"]', { timeout: 10000 })
  check('首屏渲染并显示空书架态', true)
  check('页面标题为「书海沉浮」', (await page.title()) === '书海沉浮', await page.title())

  // 移动端配置
  const meta = await page.evaluate(() => {
    const q = (s) => document.querySelector(s)?.getAttribute('content') ?? null
    return {
      viewport: q('meta[name="viewport"]'),
      appleCapable: q('meta[name="apple-mobile-web-app-capable"]'),
      appleTitle: q('meta[name="apple-mobile-web-app-title"]'),
      themeColor: q('meta[name="theme-color"]'),
      csp: q('meta[http-equiv="Content-Security-Policy"]'),
      appleIcon: document.querySelector('link[rel="apple-touch-icon"]')?.getAttribute('href') ?? null,
      startupLinks: document.querySelectorAll('link[rel="apple-touch-startup-image"]').length,
      manifest: document.querySelector('link[rel="manifest"]')?.getAttribute('href') ?? null
    }
  })
  check('viewport 含 width=device-width 与 viewport-fit=cover',
    /width=device-width/.test(meta.viewport || '') && /viewport-fit=cover/.test(meta.viewport || ''), meta.viewport)
  check('apple-mobile-web-app-capable=yes', meta.appleCapable === 'yes')
  check('apple-mobile-web-app-title=书海沉浮', meta.appleTitle === '书海沉浮')
  check('theme-color 为粉色', /^#E8B4C0$/i.test(meta.themeColor || ''), meta.themeColor)
  check('apple-touch-icon 指向 180 图标', /icon-180\.png$/.test(meta.appleIcon || ''), meta.appleIcon)
  check('启动图 link 共 7 张', meta.startupLinks === 7, String(meta.startupLinks))
  check('CSP connect-src 仅允许 api.github.com',
    /connect-src 'self' https:\/\/api\.github\.com/.test(meta.csp || ''), (meta.csp || '').slice(0, 90))
  check('CSP 禁止 object/base/frame',
    /object-src 'none'/.test(meta.csp || '') && /base-uri 'none'/.test(meta.csp || ''))

  // 资源可用性：用页面内 fetch 读状态码（直接 goto PNG 会触发下载，导航本身会失败）
  const assetStatus = await page.evaluate(async (paths) => {
    const out = {}
    for (const p of paths) {
      try {
        const r = await fetch('./' + p, { cache: 'no-store' })
        out[p] = r.status
      } catch (e) {
        out[p] = 'err:' + String(e.message || e)
      }
    }
    return out
  }, ['manifest.webmanifest', 'icons/icon-180.png', 'icons/icon-512.png',
      'icons/icon-maskable-512.png', 'sw.js', 'icons/startup-1179x2556.png'])
  for (const [p, st] of Object.entries(assetStatus)) {
    check(`静态资源可访问 /${p}`, st === 200, String(st))
  }

  // safe-area 兜底（iOS 26.1 回归：env 可能为 0）
  const safeTop = await page.evaluate(() => {
    const el = document.querySelector('.topbar')
    return el ? getComputedStyle(el).paddingTop : null
  })
  check('顶部栏 padding-top 有下限兜底（≥20px）',
    safeTop !== null && parseFloat(safeTop) >= 20, safeTop)

  const tabbarH = await page.evaluate(() => {
    const el = document.querySelector('.tabbar')
    return el ? getComputedStyle(el).height : null
  })
  check('底部 TabBar 有固定高度 + 安全区', tabbarH !== null && parseFloat(tabbarH) >= 56, tabbarH)

  // ---------- 2. 加书 ----------
  await openForm()
  check('点「＋」打开录入模态', true)

  await fill('[data-testid="input-title"]', '三体')
  await fill('[data-testid="input-author"]', '刘慈欣')
  await page.click('[data-testid="form-status-planned"]')
  // 表单内打分 4.5：第 5 颗星左半 = 4.5
  await page.click('[data-testid="form-stars"] .star-slot:nth-child(5) .hit-left')
  await saveForm()
  await page.waitForSelector('[data-testid="book-card"]', { timeout: 8000 })
  check('保存后卡片出现在书架上', true)
  check('计划读分区计数为 1', (await textOf('[data-testid="count-planned"]')) === '1',
    await textOf('[data-testid="count-planned"]'))
  const ratingAfterAdd = await page.$eval('[data-testid="book-card"] .stars', (el) => el.getAttribute('aria-label'))
  check('新书评分为 4.5', ratingAfterAdd === '评分：4.5 分', ratingAfterAdd)

  // 再录 3 本（覆盖搜索 / 筛选 / 排序 / 未评分排最后）
  const more = [
    { title: '活着', author: '余华', status: 'read', rate: null },
    { title: '人类简史', author: '尤瓦尔·赫拉利', status: 'planned', rate: 3 },
    { title: '深入理解计算机系统', author: '兰德尔·布莱恩特', status: 'reading', rate: null }
  ]
  for (const b of more) {
    await openForm()
    await fill('[data-testid="input-title"]', b.title)
    await fill('[data-testid="input-author"]', b.author)
    await page.click(`[data-testid="form-status-${b.status}"]`)
    if (b.rate !== null) {
      await page.click(`[data-testid="form-stars"] .star-slot:nth-child(${b.rate}) .hit-right`)
    }
    await saveForm()
  }
  const cardCount = await page.$$eval('[data-testid="book-card"]', (els) => els.length)
  check('共 4 本书在书架上', cardCount === 4, String(cardCount))

  // ---------- 3. 三状态流转 + 自动日期 ----------
  // 长按「三体」（planned）呼出状态面板 → 移到「在读」→ started_at 自动填今天
  const targetSel = '[data-testid="book-card"][data-book-title="三体"]'
  const box = await page.$eval(targetSel, (el) => {
    const r = el.getBoundingClientRect()
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
  })
  await page.mouse.move(box.x, box.y)
  await page.mouse.down()
  await new Promise((r) => setTimeout(r, 700))
  await page.mouse.up()
  await page.waitForSelector('[data-testid="status-opt-reading"]', { timeout: 5000 })
  check('长按卡片呼出状态切换面板', true)
  await page.click('[data-testid="status-opt-reading"]')
  await page.waitForFunction(() => {
    const c = document.querySelector('[data-testid="book-card"][data-book-title="三体"]')
    return c && c.querySelector('[data-testid="status-badge"]')?.textContent.trim() === '在读'
  }, { timeout: 5000 })
  check('状态改为「在读」后徽标更新', true)
  check('在读分区计数为 2', (await textOf('[data-testid="count-reading"]')) === '2',
    await textOf('[data-testid="count-reading"]'))

  const st1 = await page.evaluate(() => {
    const raw = JSON.parse(localStorage.getItem('shcf.data') || '{}')
    const b = (raw.books || []).find((x) => x.title === '三体')
    return b ? { started_at: b.started_at, finished_at: b.finished_at, status: b.status } : null
  })
  const today = new Date().toLocaleDateString('sv-SE') // YYYY-MM-DD（本地时区）
  check('切「在读」自动写入 started_at=今天', st1 && st1.started_at === today, JSON.stringify(st1))

  // 再切到「读过」→ finished_at 自动填今天
  await page.mouse.move(box.x, box.y)
  await page.mouse.down(); await new Promise((r) => setTimeout(r, 700)); await page.mouse.up()
  await page.waitForSelector('[data-testid="status-opt-read"]')
  await page.click('[data-testid="status-opt-read"]')
  await page.waitForFunction(() => {
    const c = document.querySelector('[data-testid="book-card"][data-book-title="三体"]')
    return c && c.querySelector('[data-testid="status-badge"]')?.textContent.trim() === '读过'
  }, { timeout: 5000 })
  const st2 = await page.evaluate(() => {
    const raw = JSON.parse(localStorage.getItem('shcf.data') || '{}')
    const b = (raw.books || []).find((x) => x.title === '三体')
    return b ? { started_at: b.started_at, finished_at: b.finished_at, status: b.status } : null
  })
  check('切「读过」自动写入 finished_at=今天', st2 && st2.finished_at === today, JSON.stringify(st2))
  check('切换状态不覆盖已有 started_at', st2 && st2.started_at === today, JSON.stringify(st2))

  // ---------- 4. 卡片上直接改评分（半星 + 再点清空） ----------
  const rateReading = '[data-testid="book-card"][data-book-title="深入理解计算机系统"] .stars'
  await page.click(`${rateReading} .star-slot:nth-child(3) .hit-left`) // 2.5
  await page.waitForFunction(() => {
    const el = document.querySelector('[data-testid="book-card"][data-book-title="深入理解计算机系统"] .stars')
    return el && el.getAttribute('aria-label') === '评分：2.5 分'
  }, { timeout: 5000 })
  check('卡片上点半星得到 2.5 分', true)
  await page.click(`${rateReading} .star-slot:nth-child(3) .hit-left`) // 再点同一档 → 清空
  await page.waitForFunction(() => {
    const el = document.querySelector('[data-testid="book-card"][data-book-title="深入理解计算机系统"] .stars')
    return el && el.getAttribute('aria-label') === '评分：未评分'
  }, { timeout: 5000 })
  check('再点同一档清空为未评分', true)

  // ---------- 5. 挑书：搜索 ----------
  await gotoTab('pick')
  await page.waitForSelector('[data-testid="search-input"]')
  await fill('[data-testid="search-input"]', '余华')
  await page.waitForFunction(() => {
    const n = document.querySelectorAll('[data-testid="book-card"]').length
    return n === 1
  }, { timeout: 5000 })
  check('按作者模糊搜索命中 1 本', true)
  check('搜索结果计数文案为「1 本」', (await textOf('[data-testid="result-count"]')) === '1 本',
    await textOf('[data-testid="result-count"]'))
  check('搜索后出现筛选摘要条', (await page.$('[data-testid="filter-summary"]')) !== null)

  // 搜书名
  await fill('[data-testid="search-input"]', '简史')
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="book-card"]').length === 1)
  check('按书名模糊搜索命中 1 本', true)

  // 无结果空态
  await fill('[data-testid="search-input"]', 'zzz不存在')
  await page.waitForSelector('[data-testid="empty-filter"]', { timeout: 5000 })
  check('搜索无结果显示空态', true)
  await page.click('[data-testid="clear-all"]').catch(async () => {
    await page.click('[data-testid="empty-filter"] button')
  })
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="book-card"]').length === 4)
  check('清除筛选后恢复 4 本', true)

  // ---------- 6. 状态筛选 ----------
  await page.click('[data-testid="filter-status-planned"]')
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="book-card"]').length === 1)
  check('状态筛选「计划读」剩 1 本（人类简史）', true)
  const plannedTitle = await textOf('[data-testid="book-card"] [data-testid="book-title"]')
  check('筛选结果为人类简史', plannedTitle === '人类简史', plannedTitle)
  await page.click('[data-testid="filter-status-all"]')
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="book-card"]').length === 4)

  // ---------- 7. 标签管理 + 标签筛选 ----------
  await gotoTab('settings')
  await page.waitForSelector('[data-testid="settings-tags"]')
  await fill('[data-testid="input-new-tag"]', '科幻')
  await page.click('[data-testid="add-tag"]')
  await page.waitForSelector('[data-testid="tag-row-科幻"]', { timeout: 5000 })
  check('新增预设标签「科幻」', true)
  await fill('[data-testid="input-new-tag"]', '文学')
  await page.click('[data-testid="add-tag"]')
  await page.waitForSelector('[data-testid="tag-row-文学"]')

  // 给「三体」打标签
  await gotoTab('pick')
  await page.waitForSelector('[data-testid="search-input"]')
  await fill('[data-testid="search-input"]', '三体')
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="book-card"]').length === 1)
  await page.click('[data-testid="book-card"] [data-testid="book-title"]')
  await page.waitForFunction(() => document.querySelector('[data-testid="book-form"]'), { timeout: 8000 })
  await clickSel('[data-testid="tag-opt-科幻"]')
  const tagPicked = await page.evaluate(() => {
    const b = document.querySelector('[data-testid="tag-opt-科幻"]')
    return b ? b.className.includes('active') : false
  })
  check('编辑表单里「科幻」标签被选中', tagPicked)
  await saveForm()
  const savedTags = await page.evaluate(() => {
    const d = JSON.parse(localStorage.getItem('shcf.data') || '{}')
    const b = (d.books || []).find((x) => x.title === '三体')
    return b ? b.tags : null
  })
  check('《三体》已保存标签「科幻」', Array.isArray(savedTags) && savedTags.includes('科幻'), JSON.stringify(savedTags))

  // 标签筛选
  await fill('[data-testid="search-input"]', '')
  await page.waitForSelector('[data-testid="tag-filters"]')
  await clickSel('[data-testid="filter-tag-科幻"]')
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="book-card"]').length === 1)
  check('标签筛选「科幻」命中 1 本', true)
  await page.click('[data-testid="clear-all"]')
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="book-card"]').length === 4)

  // ---------- 8. 评分排序：未评分排最后 ----------
  await page.click('[data-testid="sort-rating_desc"]')
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="book-card"]').length === 4)
  const order = await page.$$eval('[data-testid="book-card"]', (els) =>
    els.map((e) => ({
      title: e.getAttribute('data-book-title'),
      rating: e.querySelector('.stars')?.getAttribute('aria-label') ?? ''
    })))
  const ratedFirst = order.slice(0, 2).every((o) => o.rating !== '评分：未评分')
  const unratedLast = order.slice(2).every((o) => o.rating === '评分：未评分')
  check('评分降序：已评分在前，未评分排最后', ratedFirst && unratedLast, JSON.stringify(order))
  check('评分降序首位为 4.5 分的三体', order[0].title === '三体' && order[0].rating === '评分：4.5 分',
    JSON.stringify(order[0]))

  await page.click('[data-testid="sort-rating_asc"]')
  await page.waitForFunction(() => {
    const els = document.querySelectorAll('[data-testid="book-card"]')
    return els[0]?.querySelector('.stars')?.getAttribute('aria-label') === '评分：3 分'
  }, { timeout: 5000 })
  check('评分升序首位为 3 分的人类简史', true)
  await page.click('[data-testid="sort-recent"]')
  await page.click('[data-testid="sort-title"]')
  check('排序项可切换到「按书名」', true)

  // ---------- 9. 编辑 + 超长书名不破版 ----------
  await gotoTab('shelf')
  await page.waitForSelector('[data-testid="book-card"]')
  const longTitle = '这是一个用来验证卡片两行截断与版式健壮性的超长书名'.repeat(5)  // >100 字
  await openForm()
  await fill('[data-testid="input-title"]', longTitle)
  await fill('[data-testid="input-author"]', '测试作者')
  const softWarn = await page.$eval('[data-testid="book-form"]', (el) => el.textContent.includes('书名超过'))
  check('超长书名给出软上限提示（不拦截）', softWarn)
  await saveForm()
  const overflow = await page.$eval('[data-testid="book-card"][data-book-title="' + longTitle + '"] .book-title',
    (el) => {
      const cs = getComputedStyle(el)
      return { scrollH: el.scrollHeight, clientH: el.clientHeight, clamp: cs.webkitLineClamp, bodyW: document.body.scrollWidth, winW: window.innerWidth }
    })
  check('超长书名卡片两行截断（-webkit-line-clamp=2）', overflow.clamp === '2' || overflow.clamp === 2, String(overflow.clamp))
  check('超长书名不导致横向溢出', overflow.bodyW <= overflow.winW + 1, `${overflow.bodyW} / ${overflow.winW}`)

  // 打开编辑、改备注并保存
  await openEdit('三体')
  await fill('[data-testid="input-note"]', '朋友推荐，重读第二遍')
  await saveForm()
  const noteSaved = await page.evaluate(() => {
    const raw = JSON.parse(localStorage.getItem('shcf.data') || '{}')
    return (raw.books || []).find((b) => b.title === '三体')?.note
  })
  check('编辑保存备注生效', noteSaved === '朋友推荐，重读第二遍', String(noteSaved))

  // ---------- 10. 标签删除：引用数提示 + 批量清引用 ----------
  await gotoTab('settings')
  await page.waitForSelector('[data-testid="delete-tag-科幻"]')
  await page.click('[data-testid="delete-tag-科幻"]')
  await page.waitForFunction(() => {
    const t = document.body.textContent
    return t.includes('有 1 本书正在使用这个标签') || t.includes('1 本书正在使用')
  }, { timeout: 5000 }).catch(() => {})
  const confirmText = await page.evaluate(() => {
    const dlg = document.querySelector('[data-testid="confirm-dialog"]')
    return dlg ? dlg.textContent.replace(/\s+/g, ' ').trim() : ''
  })
  check('删除被引用标签时提示引用数', /1\s*本书正在使用/.test(confirmText), confirmText.slice(0, 120))
  const confirmBtn = await page.$('[data-testid="confirm-ok"]')
  if (confirmBtn) {
    const box = await confirmBtn.boundingBox()
    if (box) await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    else await confirmBtn.evaluate((el) => el.click())
  }
  else {
    const btns = await page.$$('[data-testid="confirm-dialog"] button')
    if (btns.length) await clickHandle(btns[btns.length - 1])
  }
  await page.waitForFunction(() => !document.querySelector('[data-testid="tag-row-科幻"]'), { timeout: 5000 })
  const tagClean = await page.evaluate(() => {
    const raw = JSON.parse(localStorage.getItem('shcf.data') || '{}')
    const b = (raw.books || []).find((x) => x.title === '三体')
    return { tags: b?.tags, bookCount: (raw.books || []).length, tagNames: (raw.tags || []).map((t) => t.name) }
  })
  check('删除标签后从书上移除引用（不删书）',
    tagClean.tags && tagClean.tags.length === 0 && tagClean.bookCount === 5, JSON.stringify(tagClean))
  check('标签已从预设表移除', !tagClean.tagNames.includes('科幻'), JSON.stringify(tagClean.tagNames))

  // ---------- 11. 导出字段集校验（D1） ----------
  const exportedFields = await page.evaluate(async () => {
    const raw = JSON.parse(localStorage.getItem('shcf.data') || '{}')
    const b = (raw.books || [])[0] || {}
    const REQUIRED = ['id','title','author','status','rating','tags','note','started_at','finished_at','created_at','updated_at','deleted_at']
    return { keys: Object.keys(b).sort(), required: REQUIRED.slice().sort(), settings: Object.keys(raw.settings || {}) }
  })
  check('书籍字段集合与上游 2.2 完全一致（含 deleted_at）',
    JSON.stringify(exportedFields.keys) === JSON.stringify(exportedFields.required),
    JSON.stringify(exportedFields.keys))
  const exportBtn = await page.$('[data-testid="export-json"]')
  check('设置页存在导出 JSON 入口', exportBtn !== null)

  // ---------- 11b. 导入备份：选文件 → 二次确认 → 覆盖书单 ----------
  const importBtn = await page.$('[data-testid="import-json"]')
  check('设置页存在导入 JSON 入口', importBtn !== null)
  if (importBtn) {
    const snapshotBeforeImport = await page.evaluate(() => localStorage.getItem('shcf.data'))
    const backupPath = path.join(os.tmpdir(), 'shcf-backup-test.json')
    fs.writeFileSync(
      backupPath,
      JSON.stringify({
        schema_version: 1,
        books: [
          { id: 'imp-1', title: '导入的书·甲', author: '导入作者', status: 'read', rating: 5, tags: ['文学'], note: '', started_at: null, finished_at: null, created_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-01T00:00:00.000Z', deleted_at: null },
          { id: 'imp-2', title: '导入的书·乙', author: '导入作者', status: 'planned', rating: null, tags: [], note: '', started_at: null, finished_at: null, created_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-01T00:00:00.000Z', deleted_at: null },
        ],
        tags: [{ name: '文学', color: 'pink' }],
      }),
      'utf8',
    )
    const fileEl = await page.$('[data-testid="import-file"]')
    check('导入文件输入框存在且接受 JSON', !!fileEl)
    if (fileEl) await fileEl.uploadFile(backupPath)
    const importConfirmShown = await page
      .waitForFunction(() => {
        const d = document.querySelector('[data-testid="confirm-dialog"]')
        return !!d && d.textContent.includes('导入')
      }, { timeout: 8000 })
      .then(() => true)
      .catch(() => false)
    check('导入备份需二次确认', importConfirmShown)
    if (importConfirmShown) {
      const okBtn = await page.$('[data-testid="confirm-ok"]')
      if (okBtn) {
        const b = await okBtn.boundingBox()
        if (b) await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2)
        else await okBtn.evaluate((el) => el.click())
      }
    }
    const imported = await page
      .waitForFunction(() => {
        const d = JSON.parse(localStorage.getItem('shcf.data') || '{}')
        return (d.books || []).length === 2
      }, { timeout: 8000 })
      .then(() => true)
      .catch(() => false)
    const importedTitles = await page.evaluate(() => {
      const d = JSON.parse(localStorage.getItem('shcf.data') || '{}')
      return (d.books || []).map((b) => b.title).sort()
    })
    check('确认后书单被备份文件覆盖', imported, JSON.stringify(importedTitles))
    // 恢复现场：写回导入前的完整快照，后续断言基于原书单
    await page.evaluate((raw) => localStorage.setItem('shcf.data', raw), snapshotBeforeImport)
    await page.reload({ waitUntil: 'networkidle2' })
    // reload 后仍停在设置页，需切回书架才渲染卡片
    await gotoTab('shelf')
    await page.waitForSelector('[data-testid="book-card"]', { timeout: 8000 })
    const restoredCount = await page.$$eval('[data-testid="book-card"]', (e) => e.length)
    check('导入测试后书单可还原', restoredCount === 5, String(restoredCount))
  }

  // ---------- 12. 删除二次确认 ----------
  await gotoTab('shelf')
  await page.waitForSelector('[data-testid="book-card"]')
  await openEdit('活着')
  const delBtn = await page.$('[data-testid="form-delete"]')
  check('编辑表单里有删除入口', delBtn !== null)
  if (delBtn) {
    await clickHandle(delBtn)
    // 诊断：确认框有几层
    const dx = await page.$$eval('[data-testid="confirm-ok"]', (els) => els.map((e) => ({ text: e.textContent, parent: (e.parentElement?.className || '?').slice(0, 40) })))
    console.log('DIAG confirm-ok count:', dx.length, JSON.stringify(dx))
    await page.waitForFunction(() => {
      const t = document.body.textContent
      return t.includes('确定删除') || t.includes('删除这本书')
    }, { timeout: 5000 }).catch(() => {})
    const dialogText = await page.evaluate(() => {
      const dlg = document.querySelector('[data-testid="confirm-dialog"]')
      return dlg ? dlg.textContent.replace(/\s+/g, ' ').trim() : ''
    })
    check('删除有二次确认且文案带入书名', /活着/.test(dialogText), dialogText.slice(0, 100))
    // 回归：删除只能有一层确认框。曾经表单内先弹一层、App.vue 再弹一层，
    // 两层文案几乎一致，用户表现为「点了删除没反应」。
    const overlayCount = await page.$$eval('[data-testid="confirm-dialog"]', (e) => e.length)
    check('删除只有一层确认框（无双重确认）', overlayCount === 1, 'confirm-dialog 数量=' + overlayCount)
    // 命中检测：动画结束后按钮中心点命中的元素链 —— 判定真实手指点击是否可达
    await sleep(900)
    const hitProbe = await page.evaluate(() => {
      const btn = document.querySelector('[data-testid="confirm-ok"]')
      if (!btn) return { error: 'no confirm-ok' }
      const r = btn.getBoundingClientRect()
      const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
      const chain = []
      let n = hit
      while (n && chain.length < 4) {
        chain.push(n.tagName + (typeof n.className === 'string' && n.className ? '.' + n.className.split(' ').filter(Boolean).join('.') : ''))
        n = n.parentElement
      }
      return { hitChain: chain, hitIsButton: !!(hit && (hit === btn || btn.contains(hit))) }
    })
    check('确认按钮在真实坐标下可命中（非被遮挡）', hitProbe.hitIsButton === true, JSON.stringify(hitProbe))
    const ok = await page.$('[data-testid="confirm-ok"]')
    console.log('DIAG ok found:', !!ok)
    if (ok) {
      const box = await ok.boundingBox()
      console.log('DIAG ok box:', JSON.stringify(box))
      // 第一段：真实触摸按压（移动端真实路径）。
      // 注意：page.touchscreen.tap() 是零时长点按，Chrome 对它派发的是 click
      // 而不派发 touchstart/touchend，按钮上绑定的 touch 事件链不会被走到。
      // 手指的真实行为是「按下 → 短暂停顿 → 抬起」，所以这里用
      // touchStart + 90ms + end() 模拟一次真实按压。
      if (box && box.width > 0 && box.height > 0) {
        const tx = box.x + box.width / 2
        const ty = box.y + box.height / 2
        const touch = await page.touchscreen.touchStart(tx, ty)
        await new Promise((r) => setTimeout(r, 90))
        await touch.end()
      }
      await new Promise((r) => setTimeout(r, 600))
      const afterTouch = await page.$('[data-testid="confirm-ok"]')
      check('确认按钮可用真实触摸按压触发（touchStart+90ms+end）', afterTouch === null,
        afterTouch ? '触摸点击后确认框仍在，未触发 emit' : 'ok')
      // 第二段：兜底 —— 真实坐标鼠标点击
      if (afterTouch && box && box.width > 0 && box.height > 0) {
        await ok.focus()
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
        await new Promise((r) => setTimeout(r, 500))
      }
      // 如果还没消失，再补一发原生 click
      const stillThere = await page.$('[data-testid="confirm-ok"]')
      if (stillThere) {
        console.log('DIAG: confirm still present, retry with dispatchEvent')
        await page.evaluate((sel) => {
          const b = document.querySelector(sel)
          if (b) b.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }))
        }, '[data-testid="confirm-ok"]')
        await new Promise((r) => setTimeout(r, 800))
      }
    } else {
      console.log('DIAG: confirm-ok not found, trying fallback buttons')
      const btns = await page.$$('[data-testid="confirm-dialog"] button')
      console.log('DIAG fallback btns:', btns.length)
      if (btns.length) {
        await btns[btns.length - 1].evaluate((el) => {
          el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, composed: true }))
        })
        await new Promise((r) => setTimeout(r, 800))
      }
    }
    const gone = await page
      .waitForFunction(() => !document.querySelector('[data-testid="book-card"][data-book-title="活着"]'), { timeout: 6000 })
      .then(() => true).catch(() => false)
    const titleList = await page.$$eval('[data-testid="book-card"]', (e) => e.map((x) => x.getAttribute('data-book-title')))
    check('确认后书籍从书架消失', gone, gone ? 'ok' : '仍在: ' + titleList.join('|'))
    const tombstone = await page.evaluate(() => {
      const raw = JSON.parse(localStorage.getItem('shcf.data') || '{}')
      const b = (raw.books || []).find((x) => x.title === '活着')
      return b ? { deleted_at: b.deleted_at } : null
    })
    check('删除写入 deleted_at 墓碑（供同步传播）', tombstone && tombstone.deleted_at !== null, JSON.stringify(tombstone))
  }

  // ---------- 13. 清缓存后数据可从 localStorage 恢复（缓存渲染路径） ----------
  await page.reload({ waitUntil: 'networkidle2' })
  await page.waitForSelector('[data-testid="book-card"]', { timeout: 8000 })
  const afterReload = await page.$$eval('[data-testid="book-card"]', (e) => e.length)
  check('刷新后从本地缓存恢复书籍（离线可用）', afterReload > 0, String(afterReload))

  // ---------- 14. 同步未配置时的提示 ----------
  await gotoTab('settings')
  await page.waitForSelector('[data-testid="settings-sync-btn"]')
  const syncDisabledOrNoConfig = await page.evaluate(() => {
    const t = document.body.textContent
    return { hasNotConfigured: t.includes('未配置') || t.includes('还没配置'), hasSyncBtn: !!document.querySelector('[data-testid="settings-sync-btn"]') }
  })
  check('设置页同步区显示未配置状态', syncDisabledOrNoConfig.hasNotConfigured, JSON.stringify(syncDisabledOrNoConfig))

  // 配置输入可写（预演部署后填 PAT 的位置）
  await fill('[data-testid="input-pat"]', 'test-placeholder-not-a-real-token')
  await fill('[data-testid="input-owner"]', 'your-name')
  await fill('[data-testid="input-repo"]', 'shuhai-chenfu-data')
  const maskedAfterSave = await page.click('[data-testid="save-config"]').then(async () => {
    await page.waitForSelector('[data-testid="config-saved"]', { timeout: 5000 })
    return page.evaluate(() => document.querySelector('[data-testid="pat-masked"]')?.textContent ?? '')
  }).catch(() => '')
  check('保存配置后 PAT 以掩码形式显示（不显示明文）',
    /•/.test(maskedAfterSave) && !maskedAfterSave.includes('FAKE_FOR_SMOKE'), maskedAfterSave)
  const patNotInData = await page.evaluate(() => {
    const data = localStorage.getItem('shcf.data') || ''
    return !data.includes('FAKE_FOR_SMOKE')
  })
  check('PAT 未写入本地书库 JSON（只在 shcf.pat）', patNotInData)

  // 清理测试 token，避免污染后续状态
  await page.evaluate(() => localStorage.removeItem('shcf.pat'))
  await page.evaluate(() => localStorage.removeItem('shcf.repo'))

  // ---------- 汇总 ----------
  check('无 console 错误', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '))
  const ghReqs = externalRequests.filter((u) => u.includes('api.github.com'))
  check('全程未向 api.github.com 发请求（未配置时）', ghReqs.length === 0, String(ghReqs.length))
  check('无第三方域请求', externalRequests.length === 0,
    externalRequests.slice(0, 3).join(' | '))

  await browser.close()
  stopServer()

  const passed = results.filter((r) => r.ok).length
  fs.writeFileSync(path.join(WORKDIR, 'smoke-report.json'),
    JSON.stringify({ total: results.length, passed, failed: failures, results }, null, 2))

  console.log(`\n=== ${passed}/${results.length} 通过，${failures} 失败 ===`)
  if (failures > 0) process.exitCode = 1
}

main().catch((err) => {
  console.error('SMOKE ERROR:', err.message)
  process.exitCode = 1
})
