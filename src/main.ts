import { createApp } from 'vue'
import App from './App.vue'
import './styles/global.css'
import { store } from './lib/store'

const app = createApp(App)
app.mount('#app')

// 先渲染缓存再静默拉远端：离线秒开，远端为准（hydrate 内部失败不阻塞 UI）
store.hydrate()

/**
 * 注册 Service Worker，保证断网也能打开应用外壳。
 * 只在生产产物下注册（dev 下 Vite 的模块热更新与 SW 缓存互相干扰）。
 * SW 不做任何数据同步，也绝不拦截 api.github.com —— 见 public/sw.js。
 */
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      /* 注册失败不影响功能：只是失去离线外壳缓存 */
    })
  })
}
