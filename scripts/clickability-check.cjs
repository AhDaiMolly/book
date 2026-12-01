/**
 * 专项检查：确认框的「删除」按钮在真实手指点击坐标下是否可命中。
 * 背景：冒烟测试里 page.mouse.click 未生效但 dispatchEvent 生效，
 * 需判定这是测试时序（入场动画未结束）还是真实可用性缺陷。
 * 判定方法：动画结束后用 elementFromPoint 取按钮中心点命中的元素链。
 */
const path = require('path')
const { spawn } = require('child_process')
const puppeteer = require('/home/gem/.aily/.cli/npm/node_modules/puppeteer-core')

const WORKDIR = __dirname
const REPO = path.dirname(WORKDIR)
const DIST = path.join(REPO, 'dist')
const PORT = 4322
const BASE = `http://127.0.0.1:${PORT}/`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

;(async () => {
  const server = spawn('python3', [path.join(WORKDIR, 'static-server.py'), DIST, String(PORT)], {
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('server start timeout')), 15000)
    server.stdout.on('data', (d) => {
      if (String(d).includes('ready')) { clearTimeout(t); resolve() }
    })
  })
  const browser = await puppeteer.launch({
    executablePath: '/opt/chromium.org/chromium/chrome',
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  })
  try {
    const page = await browser.newPage()
    await page.setViewport({ width: 393, height: 852, deviceScaleFactor: 3, isMobile: true, hasTouch: true })
    await page.goto(BASE, { waitUntil: 'networkidle2' })
    await page.waitForSelector('[data-testid="add-btn"]')
    await page.click('[data-testid="add-btn"]')
    await page.waitForSelector('[data-testid="book-form"]')
    await page.type('[data-testid="input-title"]', '可点击性验证')
    await page.click('[data-testid="form-save"]')
    await page.waitForFunction(() => !document.querySelector('[data-testid="book-form"]'))
    await page.waitForSelector('[data-testid="book-card"]')
    await page.evaluate(() => {
      const b = document.querySelector('[data-testid="book-card"] [data-testid="book-title"]')
      if (b) b.click()
    })
    await page.waitForSelector('[data-testid="book-form"]')
    await page.evaluate(() => {
      const b = document.querySelector('[data-testid="form-delete"]')
      if (b) { b.scrollIntoView({ block: 'center' }); b.click() }
    })
    await page.waitForSelector('[data-testid="confirm-ok"]', { timeout: 15000 })
    // 等入场动画结束
    await sleep(900)

    const probe = await page.evaluate(() => {
      const btn = document.querySelector('[data-testid="confirm-ok"]')
      if (!btn) return { error: 'no confirm-ok' }
      const r = btn.getBoundingClientRect()
      const cx = r.x + r.width / 2
      const cy = r.y + r.height / 2
      const hit = document.elementFromPoint(cx, cy)
      const chain = []
      let n = hit
      while (n && chain.length < 5) {
        chain.push((n.tagName || '?') + (n.className && typeof n.className === 'string' ? '.' + n.className.split(' ').filter(Boolean).join('.') : ''))
        n = n.parentElement
      }
      const cs = getComputedStyle(btn)
      return {
        rect: { x: r.x, y: r.y, w: r.width, h: r.height },
        hitChain: chain,
        hitIsButton: !!(hit && (hit === btn || btn.contains(hit))),
        pointerEvents: cs.pointerEvents,
        visibility: cs.visibility,
        opacity: cs.opacity,
        display: cs.display,
      }
    })
    console.log('PROBE ' + JSON.stringify(probe, null, 2))

    // 真实坐标点击，验证删除链路
    const box = await (await page.$('[data-testid="confirm-ok"]')).boundingBox()
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    await sleep(900)
    const after = await page.evaluate(() => ({
      dialogGone: !document.querySelector('[data-testid="confirm-dialog"]'),
      cardGone: !document.querySelector('[data-testid="book-card"]'),
      tombstone: (() => {
        const raw = JSON.parse(localStorage.getItem('shcf.data') || '{}')
        const b = (raw.books || [])[0]
        return b ? b.deleted_at : null
      })(),
    }))
    console.log('AFTER-REAL-CLICK ' + JSON.stringify(after))
  } finally {
    await browser.close()
    server.kill('SIGKILL')
  }
})().catch((e) => {
  console.error('CHECK ERROR:', e.message)
  process.exit(1)
})
