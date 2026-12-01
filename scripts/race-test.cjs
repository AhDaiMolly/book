#!/usr/bin/env node
/**
 * 同步竞态回归（P0）
 *
 * 场景：远端请求在飞行途中（响应被延迟），用户此时在应用里新增了一本书。
 * 期望：远端响应回来后的合并基于「当前内存状态」，
 *       窗口内新增的书不能被请求发起时的旧快照覆盖丢失。
 *
 * 三本书都必须还在：
 *   缓存书     —— 请求发起前就有的本地数据
 *   窗口内新书 —— 请求飞行途中用户新增的
 *   远端书     —— 远端返回的
 *
 * 退出码：0 = PASS（三本都在），1 = LOST（有书被吞掉），2 = 脚本自身失败。
 * 环境变量：RACE_DELAY（延迟毫秒，默认 6000）、RACE_PORT（默认 4322）
 */
const path = require('path')
const fs = require('fs')
const { spawn } = require('child_process')

const REPO_ROOT = path.resolve(__dirname, '..')
const DIST = path.join(REPO_ROOT, 'dist')
const PORT = Number(process.env.RACE_PORT || 4322)
const BASE = `http://127.0.0.1:${PORT}/`
const PUP = '/home/gem/.aily/.cli/npm/node_modules/puppeteer-core'
const CHROME = '/opt/chromium.org/chromium/chrome'
const DELAY_MS = Number(process.env.RACE_DELAY || 6000)

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const WATCHDOG_MS = 180000
const watchdog = setTimeout(() => {
  console.error('WATCHDOG: 竞态回归超过 180s，强制退出')
  process.exit(2)
}, WATCHDOG_MS)
watchdog.unref?.()

function makeBook(id, title, updatedAt) {
  return {
    id,
    title,
    author: '回归测试',
    status: 'planned',
    rating: null,
    tags: [],
    note: '',
    started_at: null,
    finished_at: null,
    created_at: updatedAt,
    updated_at: updatedAt,
    deleted_at: null
  }
}

const COORDS = {
  owner: 'AhDaiMolly',
  repo: 'bookdata',
  branch: 'main',
  path: 'books.json'
}

// 假令牌：仅为让应用进入「已配置」状态，绝不是真实令牌
const FAKE_PAT = 'github_pat_FAKE_ONLY_FOR_LOCAL_RACE_TEST_000000000000'

const SEED = {
  schema_version: 1,
  updated_at: '2026-12-01T00:00:00.000Z',
  books: [makeBook('seed-book', '缓存书', '2026-12-01T00:00:00.000Z')],
  tags: [],
  settings: {
    sync: {
      repo_owner: COORDS.owner,
      repo_name: COORDS.repo,
      branch: COORDS.branch,
      file_path: COORDS.path,
      last_synced_at: null,
      last_result: null
    },
    ui: { sort: 'rating_desc' }
  }
}

const REMOTE = {
  schema_version: 1,
  updated_at: '2026-12-01T01:00:00.000Z',
  books: [makeBook('remote-book', '远端书', '2026-12-01T01:00:00.000Z')],
  tags: [],
  settings: {
    sync: {
      repo_owner: COORDS.owner,
      repo_name: COORDS.repo,
      branch: COORDS.branch,
      file_path: COORDS.path,
      last_synced_at: '2026-12-01T01:00:00.000Z',
      last_result: 'success'
    },
    ui: { sort: 'rating_desc' }
  }
}

const REMOTE_BODY = JSON.stringify({
  name: 'books.json',
  path: 'books.json',
  sha: '1111111111111111111111111111111111111111',
  size: 128,
  type: 'file',
  encoding: 'base64',
  content: Buffer.from(JSON.stringify(REMOTE), 'utf8').toString('base64')
})

const PUT_BODY = JSON.stringify({ content: { sha: '2222222222222222222222222222222222222222' } })

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, accept, x-github-api-version, content-type'
}

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) {
    throw new Error('dist 不存在，请先运行 npm run build')
  }

  const server = spawn('python3', [path.join(__dirname, 'static-server.py'), DIST, String(PORT)], {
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
      if (code && code !== 0) { clearTimeout(timer); reject(new Error('静态服务退出, code=' + code)) }
    })
  })

  const puppeteer = require(PUP)
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--lang=zh-CN']
  })

  const page = await browser.newPage()
  await page.setViewport({ width: 393, height: 852, deviceScaleFactor: 3, isMobile: true, hasTouch: true })

  const pageErrors = []
  page.on('pageerror', (e) => pageErrors.push(e.message))

  // 拦截 GitHub API：延迟响应，制造「请求在飞行途中」的窗口
  const apiCalls = []
  await page.setRequestInterception(true)
  page.on('request', async (req) => {
    const u = req.url()
    if (u.includes('api.github.com')) {
      apiCalls.push(`${req.method()} ${u}`)
      // 带 Authorization 头会触发 CORS 预检：预检必须立刻放行，
      // 否则真正的 GET 根本发不出去（延迟只加在真正的读写请求上）
      if (req.method() === 'OPTIONS') {
        await req.respond({ status: 204, headers: CORS_HEADERS, body: '' })
        return
      }
      await sleep(DELAY_MS)
      if (req.method() === 'GET') {
        await req.respond({ status: 200, contentType: 'application/json', headers: CORS_HEADERS, body: REMOTE_BODY })
      } else {
        await req.respond({ status: 200, contentType: 'application/json', headers: CORS_HEADERS, body: PUT_BODY })
      }
      return
    }
    try { await req.continue() } catch {}
  })

  // 在任何页面脚本之前把本地缓存 / 假令牌 / 仓库坐标写进 localStorage
  await page.evaluateOnNewDocument((seed, pat, coords) => {
    localStorage.setItem('shcf.data', JSON.stringify(seed))
    localStorage.setItem('shcf.pat', pat)
    localStorage.setItem('shcf.repo', JSON.stringify(coords))
  }, SEED, FAKE_PAT, COORDS)

  await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 30000 })

  // 等远端请求发出（此时响应还被人为压住）
  const deadline = Date.now() + 15000
  while (apiCalls.length === 0 && Date.now() < deadline) await sleep(100)
  if (apiCalls.length === 0) throw new Error('未观察到 GitHub API 请求，场景无法成立')
  console.log(`[race] 远端请求已发出（被延迟 ${DELAY_MS}ms）：${apiCalls[0]}`)

  // —— 窗口内：用户新增一本书 ——
  // 先等书架渲染出「缓存书」，确保应用已完成首屏渲染、按钮可点
  await page.waitForSelector('[data-testid="book-card"]', { timeout: 15000 })
  await page.waitForSelector('[data-testid="add-btn"]', { timeout: 10000 })
  await page.click('[data-testid="add-btn"]')
  await page.waitForSelector('[data-testid="book-form"]', { timeout: 8000 })
  await page.focus('[data-testid="input-title"]')
  await page.keyboard.down('Control'); await page.keyboard.press('KeyA'); await page.keyboard.up('Control')
  await page.keyboard.press('Backspace')
  await page.type('[data-testid="input-title"]', '窗口内新书', { delay: 10 })
  // 作者是必填项，不填会被表单校验拦下
  await page.focus('[data-testid="input-author"]')
  await page.keyboard.down('Control'); await page.keyboard.press('KeyA'); await page.keyboard.up('Control')
  await page.keyboard.press('Backspace')
  await page.type('[data-testid="input-author"]', '回归测试', { delay: 10 })
  const typed = await page.$eval('[data-testid="input-title"]', (el) => el.value)
  console.log(`[race] 输入框当前值：${JSON.stringify(typed)}`)
  await page.click('[data-testid="form-save"]')
  try {
    await page.waitForFunction(
      () => !document.querySelector('[data-testid="book-form"]') && !document.querySelector('.modal-overlay'),
      { timeout: 8000 }
    )
  } catch (e) {
    const diag = await page.evaluate(() => ({
      value: document.querySelector('[data-testid="input-title"]')?.value ?? null,
      formText: (document.querySelector('[data-testid="book-form"]')?.textContent || '').slice(0, 300)
    }))
    console.log(`[race] 保存未生效，诊断：${JSON.stringify(diag)}`)
    throw e
  }
  const midTitles = await page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-testid="book-card"]')).map((el) => el.getAttribute('data-book-title'))
  )
  console.log(`[race] 窗口内已新增，当前列表：${JSON.stringify(midTitles)}`)

  // 等远端响应回来并完成合并
  await sleep(DELAY_MS + 2500)

  const final = await page.evaluate(() => {
    const raw = localStorage.getItem('shcf.data')
    return raw ? JSON.parse(raw) : null
  })
  const domTitles = await page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-testid="book-card"]')).map((el) => el.getAttribute('data-book-title'))
  )

  const titles = (final?.books || []).map((b) => b.title)
  console.log(`[race] 合并后持久化的书：${JSON.stringify(titles)}`)
  console.log(`[race] 合并后界面上的书：${JSON.stringify(domTitles)}`)
  if (pageErrors.length) console.log(`[race] 页面错误：${JSON.stringify(pageErrors)}`)

  const want = ['缓存书', '窗口内新书', '远端书']
  const missing = want.filter((t) => !titles.includes(t))
  const domMissing = want.filter((t) => !domTitles.includes(t))

  await browser.close()

  if (missing.length === 0 && domMissing.length === 0) {
    console.log('RESULT: PASS —— 三本书都在，窗口内的新增没有被旧快照覆盖')
    process.exit(0)
  }
  console.log(`RESULT: LOST —— 持久化缺 ${JSON.stringify(missing)}；界面缺 ${JSON.stringify(domMissing)}`)
  process.exit(1)
}

main().catch((err) => {
  console.error('RACE TEST ERROR:', err && err.stack ? err.stack : err)
  process.exit(2)
})
