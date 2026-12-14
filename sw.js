// 离线缓存：第一次打开后，没网也能继续看珠小冠。
// 改版发布时把 CACHE 的版本号 +1，旧缓存会在 activate 时清掉。
const CACHE = 'pinkcrown-v10';
const CORE = [
  './',
  './index.html',
  './qr.html',
  './css/style.css',
  './js/main.js',
  './js/chat.js',
  './js/kb-ip.js',
  './js/hero2d.js',
  './js/audio.js',
  './assets/hero_front.webp',
  './assets/hero_front.png',
  './assets/hero_side.webp',
  './assets/hero_side.png',
  './assets/hero_back.webp',
  './assets/hero_back.png',
  './assets/palette.json',
  './assets/kb_cantonese.json',
  './vendor/qrcode.js',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      // cache:'reload' 绕过 HTTP 缓存，装新 Service Worker 时一定拿线上最新文件
      .then((cache) =>
        cache.addAll(CORE.map((u) => new Request(new URL(u, self.location.href).href, { cache: 'reload' })))
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // 背景音乐文件较大，且播放器会用 Range 请求分段读取：交给浏览器直连，不进缓存
  if (req.destination === 'audio' || url.pathname.endsWith('.mp3')) return;

  // 页面导航：网络优先，断网时回退到缓存里的首页
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() =>
          caches.match(req).then((hit) => hit || caches.match('./index.html'))
        )
    );
    return;
  }

  // 脚本和样式：优先走网络，保证改版后刷新就能拿到新版；断网再用缓存
  if (req.destination === 'script' || req.destination === 'style') {
    event.respondWith(
      fetch(req, { cache: 'no-cache' })
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() => caches.match(req))
    );
    return;
  }

  // 其他静态资源（立绘等）：先用缓存，同时在后台悄悄更新
  event.respondWith(
    caches.match(req).then((cached) => {
      const network = fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE).then((cache) => cache.put(req, copy));
          }
          return res;
        })
        .catch(() => cached);
      return cached || network;
    })
  );
});
