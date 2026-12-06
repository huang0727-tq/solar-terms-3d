/* ============================================================
   sw.js · 让手机「添加到主屏幕」后能全屏、能离线
   策略：网络优先，失败回落缓存。
   - 网络优先是为了改了代码立刻能看到新版本，不被旧缓存糊住
   - /api/ 一律不缓存：服务端没起来时要走页面自己的内置数据兜底
   ============================================================ */

const VER = 'st3d-v4';
const CORE = [
  './',
  './index.html',
  './manifest.json',
  './css/style.css',
  './css/timeline.css',
  './css/absorb.css',
  './css/search.css',
  './css/weatherfx.css',
  './css/river.css',
  './css/guaqi.css',
  './css/houka.css',
  './css/houcal.css',
  './css/lonring.css',
  './css/xiu.css',
  './css/qian.css',
  './css/liuyao.css',
  './css/account.css',
  './css/splash.css',
  './js/pause.js',
  './js/rscale.js',
  './js/account.js',
  './js/data.js',
  './js/houka.js',
  './js/solar.js',
  './js/ganzhi.js',
  './js/sun.js',
  './js/timeline.js',
  './js/search.js',
  './js/weatherfx.js',
  './js/absorb.js',
  './js/app.js',
  './js/river.js',
  './js/guaqi.js',
  './js/dou.js',
  './js/houcal.js',
  './js/lonring.js',
  './js/xiu.js',
  './js/qian.js',
  './js/liuyao.js',
  './js/splash.js',
  './vendor/three.module.js',
  './assets/icon-192.png',
  './assets/icon-512.png'
];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(VER).then(c => c.addAll(CORE).catch(() => {})).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(ks => Promise.all(ks.filter(k => k !== VER).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== location.origin) return;      /* 字体等跨域走浏览器自己的缓存 */
  if (url.pathname.indexOf('/api/') >= 0) return;  /* 接口不缓存 */

  e.respondWith(
    fetch(req)
      .then(res => {
        if (res && res.status === 200 && res.type === 'basic') {
          const copy = res.clone();
          caches.open(VER).then(c => c.put(req, copy)).catch(() => {});
        }
        return res;
      })
      /* 资源请求带了 ?v= 版本号，匹配缓存时要忽略查询串，否则离线会白屏 */
      .catch(() => caches.match(req, { ignoreSearch: true })
        .then(hit => hit || caches.match('./index.html', { ignoreSearch: true })))
  );
});
