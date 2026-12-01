/*
 * 「书海沉浮」Service Worker
 *
 * 职责仅限：预缓存应用外壳（HTML / JS / CSS / 图标 / manifest），保证断网也能打开界面。
 * 不做任何数据缓存之外的同步工作 —— iOS 没有 Background Sync，数据的唯一事实来源是 GitHub 私有仓的 books.json。
 * 绝对不缓存、不拦截 api.github.com 的请求，避免 token 与远端数据进入 Cache Storage。
 *
 * 【发布必读】每次发布新版本，CACHE_NAME 必须变化。
 * 因为 sw.js 字节不变时浏览器不会重新 install，旧用户会一直命中旧缓存，看到上一个版本的界面。
 * 这里的 20261201-213256 占位符由 vite.config.ts 的 stamp-sw-cache 插件在构建时
 * 替换为构建时间戳（形如 shcf-shell-20261201-213000），发布即自动失效旧缓存，
 * 不依赖人工记得改版本号。
 */
const CACHE_NAME = 'shcf-shell-20261201-213256';

const SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(SHELL))
      .then(() => self.skipWaiting())
      .catch(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // 同源之外的请求（尤其是 api.github.com）一律不碰
  if (url.origin !== self.location.origin) return;

  // 页面导航：网络优先，失败回落到缓存的 index.html（离线可用）
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put('./index.html', copy));
          return res;
        })
        .catch(() => caches.match('./index.html').then((r) => r || caches.match('./')))
    );
    return;
  }

  // 静态资源：缓存优先 + 后台更新
  event.respondWith(
    caches.match(req).then((cached) => {
      const network = fetch(req)
        .then((res) => {
          if (res && res.status === 200 && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, copy));
          }
          return res;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});
