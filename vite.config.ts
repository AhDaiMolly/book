import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

/**
 * 构建结束前把 dist/sw.js 里的 __BUILD_ID__ 占位符换成构建时间戳。
 * 目的：Service Worker 的 CACHE_NAME 每次构建都不同，发布后浏览器一定会
 * 重新 install 并清掉旧缓存 —— 避免「只换产物不换 sw.js」导致老用户卡在旧版本。
 */
function stampSwCache() {
  return {
    name: 'stamp-sw-cache',
    apply: 'build',
    closeBundle() {
      const file = resolve(__dirname, 'dist/sw.js')
      const src = readFileSync(file, 'utf-8')
      if (!src.includes('__BUILD_ID__')) return
      const d = new Date()
      const p = (n) => String(n).padStart(2, '0')
      const stamp =
        String(d.getFullYear()) +
        p(d.getMonth() + 1) +
        p(d.getDate()) +
        '-' +
        p(d.getHours()) +
        p(d.getMinutes()) +
        p(d.getSeconds())
      // 全量替换：__BUILD_ID__ 在文件注释里也出现过一次，
      // String.replace 只替首处，会把注释替掉而常量原样留下。
      const out = src.split('__BUILD_ID__').join(stamp)
      writeFileSync(file, out)
      const check = readFileSync(file, 'utf-8')
      if (check.includes('__BUILD_ID__')) {
        throw new Error('stamp-sw-cache: 替换后仍残留 __BUILD_ID__ 占位符')
      }
      console.log('[stamp-sw-cache] CACHE_NAME 已打戳: shcf-shell-' + stamp)
    }
  }
}

// base 使用相对路径 './'：
// 这样无论仓库名叫什么、部署在 https://<user>.github.io/<repo>/ 还是子路径下，
// 产物都能被正确加载，用户无需修改任何配置。
export default defineConfig({
  base: './',
  plugins: [vue(), stampSwCache()],
  build: {
    // iOS Safari 15+ 兼容目标（不使用 top-level await / :has() / @container）
    target: 'safari15',
    outDir: 'dist',
    assetsDir: 'assets',
    sourcemap: false,
    chunkSizeWarningLimit: 400
  },
  server: {
    host: '127.0.0.1',
    port: 5180,
    strictPort: false
  }
})
