// オフラインでも開けるように、画面のファイルを端末に保存する。
// de5ebd73cf7d と ["./", "icons/icon-180.png", "icons/icon-192.png", "icons/icon-512.png", "js/app.js", "js/charts.js", "js/html.js", "js/lib.js", "js/store.js", "manifest.webmanifest", "seed.json", "style.css"] はサーバーが埋め込むので、ファイルを変えると自動で更新される。
const CACHE = 'kakeibo-de5ebd73cf7d';
const FILES = ["./", "icons/icon-180.png", "icons/icon-192.png", "icons/icon-512.png", "js/app.js", "js/charts.js", "js/html.js", "js/lib.js", "js/store.js", "manifest.webmanifest", "seed.json", "style.css"];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE)
    .then((c) => c.addAll(FILES.map((u) => new Request(u, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then(async (ks) => {
      const old = ks.filter((k) => k !== CACHE);
      await Promise.all(old.map((k) => caches.delete(k)));
      await self.clients.claim();
      // Macでは更新をすぐ反映する。iPhoneでは入力中の内容を失わないように、画面側の案内に任せる
      if (old.length && ['localhost', '127.0.0.1'].includes(self.location.hostname)) {
        const cs = await self.clients.matchAll({ type: 'window' });
        cs.forEach((c) => c.navigate(c.url).catch(() => {}));
      }
    }));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.includes('/api/')) return;
  const key = e.request.mode === 'navigate' ? './' : e.request;
  e.respondWith(caches.open(CACHE).then((c) => c.match(key)).then((r) => r || fetch(e.request)));
});
