// ブラウザ内の保存（IndexedDB）と、ファイルでの保存・受け渡し
import { generateRecurring, mergePacks, newerRecords, packRecords, rollbackChanges, today, unpackRecords } from './lib.js';

// iPadのSafariはMacと名乗るので、タッチの有無で見分ける
const ua = navigator.userAgent;
export const isMac = !/iPhone|iPad|iPod|Android/.test(ua) && !(/Mac/.test(ua) && navigator.maxTouchPoints > 1);
// Dockやホーム画面から開いているか。Safariの画面とは記録が別々になる
export const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
export const uid = () => crypto.randomUUID();
const recs = new Map();
// 画面を開いてから（または全部を保存してから）変わった記録のID。自動の書き出しの対象
const session = new Set();
const meta = { savedAt: null, handed: null, dirtySince: null };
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
  // 前回までに書き出せなかった分も、差分に含める
  rs.forEach((r) => { if (r.auto) session.add(r.id); });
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
// いちばん古い未保存の変更から何日たったか
export const unsavedDays = () => (dirtyCount() && meta.dirtySince ? Math.floor((Date.now() - meta.dirtySince) / 86400000) : 0);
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
    id: r.id, kind: r.kind, data: r.data, deleted: !!r.deleted, dirty: 1, auto: 1,
    updatedAt: r.updatedAt ?? Math.max(now, (recs.get(r.id)?.updatedAt || 0) + 1),
  }));
  await store(rows);
});
async function store(rows) {
  const since = rows.some((r) => r.dirty) && !(dirtyCount() && meta.dirtySince) ? Date.now() : meta.dirtySince;
  await write((s, m) => { rows.forEach((r) => s.put(r)); m.put(since, 'dirtySince'); });
  meta.dirtySince = since;
  rows.forEach((r) => { if (r.auto) session.add(r.id); });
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
export const handed = () => meta.handed;
// すべての記録を入れるので、途中で保存や受け渡しを忘れた回があっても次の1回で追いつく
export const makePack = () => ({ text: packRecords([...recs.values()], isMac ? 'mac' : 'iphone'), time: Date.now(), sent: [...recs.values()].filter((r) => r.dirty).map((r) => [r.id, r.updatedAt]) });
// saved: Macでファイルに保存した、またはiPhoneからMacへ送った。このときだけ「未保存」を消す
export const markPacked = (pack, saved) => inOrder(async () => {
  const key = saved && isMac ? 'savedAt' : 'handed';
  // ファイルを作ったあとに変わった記録は、未保存のまま残す
  const rows = saved ? pack.sent.filter(([id, at]) => recs.get(id)?.updatedAt === at).map(([id]) => ({ ...recs.get(id), dirty: 0, auto: 0 })) : [];
  await write((s, m) => { rows.forEach((r) => s.put(r)); m.put(pack.time, key); if (saved) m.put(pack.time, 'dirtySince'); });
  meta[key] = pack.time;
  if (saved) meta.dirtySince = pack.time;
  rows.forEach((r) => { recs.set(r.id, r); session.delete(r.id); });
  emit('status'); channel?.postMessage(1);
});

// ---------- 自動の書き出し（開いたときからの差分） ----------
// まだどのファイルにも入っていない記録の数
export const autoCount = () => [...recs.values()].filter((r) => r.auto).length;
// 同じ回の中では毎回「開いたときから」の全部を入れるので、その回の最後の1つがあれば足りる。削除した記録も入る
export function makeAuto() {
  const rows = [...session].map((id) => recs.get(id)).filter(Boolean);
  return { text: packRecords(rows, isMac ? 'mac' : 'iphone', true), sent: rows.filter((r) => r.auto).map((r) => [r.id, r.updatedAt]) };
}
export const markAuto = (pack) => inOrder(async () => {
  const rows = pack.sent.filter(([id, at]) => recs.get(id)?.updatedAt === at).map(([id]) => ({ ...recs.get(id), auto: 0 }));
  await write((s) => rows.forEach((r) => s.put(r)));
  rows.forEach((r) => recs.set(r.id, r));
  emit('status'); channel?.postMessage(1);
});

// ---------- ファイルの読み込み ----------
// 複数のファイルを、どの順で選んでも同じ結果になるように合流させる
export function readPacks(texts) {
  const packs = texts.map(unpackRecords);
  // Macで全部を保存したファイルの内容は保存済み。それ以外は、Macで保存する（iPhoneではMacへ送る）まで未保存とする
  const done = (p) => p.from === 'mac' && !(isMac && p.partial);
  const rows = newerRecords(mergePacks(packs), recs).map((r) => ({ id: r.id, kind: r.kind, data: r.data, updatedAt: r.updatedAt, deleted: !!r.deleted, dirty: done(r.pack) ? 0 : 1, auto: done(r.pack) ? 0 : 1 }));
  return { rows, changed: rows.length, tx: rows.filter((r) => r.kind === 'tx').length, packs };
}
export const applyPack = (rows) => inOrder(() => store(newerRecords(rows, recs)));
// ファイルを作った時点の内容に戻すための変更を作る。あとから増えた記録は削除にして、受け渡し先にも伝わるようにする
export function readRollback(text) {
  const j = unpackRecords(text);
  if (j.partial) throw new Error('「自動」のファイルは一部の記録だけなので、ここでは使えません。「ファイルを読み込む」で選んでください');
  const list = rollbackChanges(j.records, recs);
  return { list, changed: list.length, createdAt: j.createdAt };
}
