// オフラインでも開けるように、画面のファイルを端末に保存する。
// 352ba688cec9 と ["./", "icons/icon-180.png", "icons/icon-192.png", "icons/icon-512.png", "js/analysis.js", "js/app.js", "js/assets.js", "js/balance.js", "js/basis.js", "js/categories.js", "js/changes.js", "js/charts.js", "js/csv.js", "js/csvmemo.js", "js/csvview.js", "js/details.js", "js/dom.js", "js/dues.js", "js/fields.js", "js/filters.js", "js/history.js", "js/home.js", "js/html.js", "js/income.js", "js/kinds.js", "js/legacy.js", "js/lib.js", "js/marks.js", "js/money.js", "js/moves.js", "js/names.js", "js/once.js", "js/pack.js", "js/period.js", "js/rakuten.js", "js/recurring.js", "js/registry.js", "js/rows.js", "js/savemoves.js", "js/schedule.js", "js/screen.js", "js/settings.js", "js/sheet.js", "js/shift.js", "js/spend.js", "js/store.js", "js/tagedit.js", "js/tags.js", "js/tidy.js", "js/tidytext.js", "js/transfer.js", "js/trends.js", "js/ui.js", "js/values.js", "manifest.webmanifest", "seed.json", "style.css"] は build.py が埋め込むので、ファイルを変えると自動で更新される。
const CACHE = 'kakeibo-352ba688cec9';
const FILES = ["./", "icons/icon-180.png", "icons/icon-192.png", "icons/icon-512.png", "js/analysis.js", "js/app.js", "js/assets.js", "js/balance.js", "js/basis.js", "js/categories.js", "js/changes.js", "js/charts.js", "js/csv.js", "js/csvmemo.js", "js/csvview.js", "js/details.js", "js/dom.js", "js/dues.js", "js/fields.js", "js/filters.js", "js/history.js", "js/home.js", "js/html.js", "js/income.js", "js/kinds.js", "js/legacy.js", "js/lib.js", "js/marks.js", "js/money.js", "js/moves.js", "js/names.js", "js/once.js", "js/pack.js", "js/period.js", "js/rakuten.js", "js/recurring.js", "js/registry.js", "js/rows.js", "js/savemoves.js", "js/schedule.js", "js/screen.js", "js/settings.js", "js/sheet.js", "js/shift.js", "js/spend.js", "js/store.js", "js/tagedit.js", "js/tags.js", "js/tidy.js", "js/tidytext.js", "js/transfer.js", "js/trends.js", "js/ui.js", "js/values.js", "manifest.webmanifest", "seed.json", "style.css"];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE)
    .then((c) => c.addAll(FILES.map((u) => new Request(u, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});
// 保存場所は同じ hm96735282.github.io のほかのアプリと共有なので、家計簿の古い版だけを消す。
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((ks) => Promise.all(ks.filter((k) => k.startsWith('kakeibo-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const key = e.request.mode === 'navigate' ? './' : e.request;
  e.respondWith(caches.open(CACHE).then((c) => c.match(key)).then((r) => r || fetch(e.request)));
});
