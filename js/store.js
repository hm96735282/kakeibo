// ブラウザ内の保存（IndexedDB）と、ファイルでの保存・受け渡し
import { exportDue, generateRecurring, newerRecords, packRecords, rollbackChanges, today, unpackRecords } from './lib.js';

// iPadのSafariはMacと名乗るので、タッチの有無で見分ける
const ua = navigator.userAgent;
export const isMac = !/iPhone|iPad|iPod|Android/.test(ua) && !(/Mac/.test(ua) && navigator.maxTouchPoints > 1);
// Dockやホーム画面から開いているか。Safariの画面とは記録が別々になる
export const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
export const uid = () => crypto.randomUUID();
const recs = new Map();
const meta = { savedAt: null, dirtySince: null, freq: 'daily' };
const subs = new Set();
const channel = 'BroadcastChannel' in window ? new BroadcastChannel('kakeibo') : null;
let idb, cache = {};

export const subscribe = (fn) => subs.add(fn);
const emit = (what) => { if (what === 'data') cache = {}; subs.forEach((f) => f(what)); };

// 「読んで書き戻す」処理を1つずつ順に行い、同時に動いたときに片方の変更が消えるのを防ぐ
let queue = Promise.resolve();
const inOrder = (fn) => { const p = queue.then(fn); queue = p.catch(() => {}); return p; };
export const settled = () => queue;

function openDB() {
  return new Promise((ok, ng) => {
    const r = indexedDB.open('kakeibo', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('records', { keyPath: 'id' }); r.result.createObjectStore('meta'); };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ng(r.error);
  });
}
function write(fn) {
  return new Promise((ok, ng) => {
    const t = idb.transaction(['records', 'meta'], 'readwrite');
    fn(t.objectStore('records'), t.objectStore('meta'));
    t.oncomplete = ok;
    t.onerror = t.onabort = () => ng(t.error || new Error('端末に保存できませんでした'));
  });
}
const read = (store, m) => new Promise((ok, ng) => {
  const r = idb.transaction(store).objectStore(store)[m]();
  r.onsuccess = () => ok(r.result); r.onerror = () => ng(r.error);
});
async function loadAll() {
  const [rs, ks, vs] = await Promise.all([read('records', 'getAll'), read('meta', 'getAllKeys'), read('meta', 'getAll')]);
  recs.clear(); rs.forEach((r) => recs.set(r.id, r));
  ks.forEach((k, i) => { meta[k] = vs[i]; });
}
export async function init() {
  idb = await openDB();
  await loadAll();
  if (!recs.size) {
    // どの端末も同じIDの初期カテゴリ・口座から始める。更新時刻を最古にして、直した内容が必ず優先されるようにする
    const seed = await (await fetch('seed.json')).json();
    const rows = seed.map((r) => ({ ...r, updatedAt: 1, deleted: false, dirty: 0 }));
    await write((s) => rows.forEach((r) => s.put(r)));
    rows.forEach((r) => recs.set(r.id, r));
  }
  navigator.storage?.persist?.().catch(() => {});
  channel?.addEventListener('message', async () => { await inOrder(loadAll); emit('data'); });
}
export const dirtyCount = () => [...recs.values()].filter((r) => r.dirty).length;
// 自動の書き出しの間隔。端末ごとの設定なので、受け渡しファイルには入れない
export const freq = () => meta.freq;
export const setFreq = (v) => inOrder(async () => { await write((s, m) => m.put(v, 'freq')); meta.freq = v; emit('status'); channel?.postMessage(1); });
// いちばん古い未保存の変更から、選んだ間隔がたったか
export const autoDue = () => dirtyCount() > 0 && !!meta.dirtySince && exportDue(meta.freq, localDate(meta.dirtySince), today());
const localDate = (ms) => { const d = new Date(ms); return new Date(ms - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
export const exists = (id) => recs.has(id);
export const live = (id) => recs.has(id) && !recs.get(id).deleted;

// ---------- 読み出し ----------
const all = (kind) => [...recs.values()].filter((r) => r.kind === kind && !r.deleted).map((r) => ({ ...r.data, id: r.id }));
const memo = (k, fn) => (cache[k] ??= fn());
const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0);
export const txs = () => memo('tx', () => all('tx').sort((a, b) =>
  (a.date !== b.date ? (a.date < b.date ? 1 : -1) : (b.createdAt || 0) - (a.createdAt || 0))));
export const categories = () => memo('cat', () => all('category').sort(byOrder));
export const accounts = () => memo('acc', () => all('account').sort(byOrder));
export const recurring = () => memo('rec', () => all('recurring'));
export const catMap = () => memo('catm', () => new Map(categories().map((c) => [c.id, c])));
export const accMap = () => memo('accm', () => new Map(accounts().map((a) => [a.id, a])));
export const budgets = () => memo('bud', () => new Map(all('budget').map((b) => [b.categoryId, b.amount])));
export const setting = (k, d) => { const r = recs.get(`setting-${k}`); return r && !r.deleted ? r.data.value : d; };

// ---------- 書き込み ----------
export const put = (list) => inOrder(async () => {
  const now = Date.now();
  const rows = list.map((r) => ({
    id: r.id, kind: r.kind, data: r.data, deleted: !!r.deleted, dirty: 1,
    updatedAt: r.updatedAt ?? Math.max(now, (recs.get(r.id)?.updatedAt || 0) + 1),
  }));
  await store(rows);
});
async function store(rows) {
  const since = rows.some((r) => r.dirty) && !(dirtyCount() && meta.dirtySince) ? Date.now() : meta.dirtySince;
  await write((s, m) => { rows.forEach((r) => s.put(r)); m.put(since, 'dirtySince'); });
  meta.dirtySince = since;
  rows.forEach((r) => recs.set(r.id, r));
  emit('data'); channel?.postMessage(1);
}
export const save = (kind, obj) => { const { id, ...data } = obj; return put([{ id: id || uid(), kind, data }]); };
export const remove = (ids) => put(ids.filter((i) => recs.has(i)).map((i) => ({ ...recs.get(i), updatedAt: undefined, deleted: true })));
export const restoreDeleted = (ids) => put(ids.map((i) => ({ ...recs.get(i), updatedAt: undefined, deleted: false })));
export const setSetting = (k, value) => put([{ id: `setting-${k}`, kind: 'setting', data: { value } }]);
export async function runRecurring() {
  const news = generateRecurring(recurring(), exists, today());
  if (news.length) await put(news);
  return news.length;
}

// ---------- ファイルでの保存と受け渡し ----------
export const savedAt = () => meta.savedAt;
// すべての記録を入れるので、途中で保存や受け渡しを忘れた回があっても次の1回で追いつく
export const makePack = () => ({ text: packRecords([...recs.values()], isMac ? 'mac' : 'iphone'), time: Date.now(), sent: [...recs.values()].filter((r) => r.dirty).map((r) => [r.id, r.updatedAt]) });
export const markPacked = (pack) => inOrder(async () => {
  // ファイルを作ったあとに変わった記録は、未保存のまま残す
  const rows = pack.sent.filter(([id, at]) => recs.get(id)?.updatedAt === at).map(([id]) => ({ ...recs.get(id), dirty: 0 }));
  await write((s, m) => { rows.forEach((r) => s.put(r)); m.put(pack.time, 'savedAt'); m.put(pack.time, 'dirtySince'); });
  meta.savedAt = meta.dirtySince = pack.time;
  rows.forEach((r) => recs.set(r.id, r));
  emit('status'); channel?.postMessage(1);
});
// Macで作ったファイルの内容は保存済み。iPhoneで作ったファイルの内容は、この端末で保存するまで未保存とする
export function readPack(text) {
  const j = unpackRecords(text);
  const rows = newerRecords(j.records, recs).map((r) => ({ id: r.id, kind: r.kind, data: r.data, updatedAt: r.updatedAt, deleted: !!r.deleted, dirty: j.from === 'mac' ? 0 : 1 }));
  return { rows, changed: rows.length, tx: rows.filter((r) => r.kind === 'tx').length, createdAt: j.createdAt, from: j.from };
}
export const applyPack = (rows) => inOrder(() => store(newerRecords(rows, recs)));
// ファイルを作った時点の内容に戻すための変更を作る。あとから増えた記録は削除にして、受け渡し先にも伝わるようにする
export function readRollback(text) {
  const j = unpackRecords(text), list = rollbackChanges(j.records, recs);
  return { list, changed: list.length, createdAt: j.createdAt };
}
