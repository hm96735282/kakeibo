// オフラインでも開けるように、画面のファイルを端末に保存する。
// 1f67023be584 と ["./", "icons/icon-180.png", "icons/icon-192.png", "icons/icon-512.png", "js/app.js", "js/bank.js", "js/bulk.js", "js/bulkview.js", "js/charts.js", "js/formemo.js", "js/html.js", "js/lib.js", "js/money.js", "js/passbook.js", "js/store.js", "js/wealth.js", "js/yearly.js", "manifest.webmanifest", "seed.json", "style.css"] は build.py が埋め込むので、ファイルを変えると自動で更新される。
const CACHE = 'kakeibo-1f67023be584';
const FILES = ["./", "icons/icon-180.png", "icons/icon-192.png", "icons/icon-512.png", "js/app.js", "js/bank.js", "js/bulk.js", "js/bulkview.js", "js/charts.js", "js/formemo.js", "js/html.js", "js/lib.js", "js/money.js", "js/passbook.js", "js/store.js", "js/wealth.js", "js/yearly.js", "manifest.webmanifest", "seed.json", "style.css"];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE)
    .then((c) => c.addAll(FILES.map((u) => new Request(u, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const key = e.request.mode === 'navigate' ? './' : e.request;
  e.respondWith(caches.open(CACHE).then((c) => c.match(key)).then((r) => r || fetch(e.request)));
});
