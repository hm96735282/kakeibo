// ブラウザ内の保存（IndexedDB）と、ファイルでの保存・受け渡し
import { exportDue, generateRecurring, isOldForm, newerRecords, packRecords, rollbackChanges, tagView, today, toTags, unpackRecords } from './lib.js';

// iPadのSafariはMacと名乗るので、タッチの有無で見分ける
const ua = navigator.userAgent;
export const isMac = !/iPhone|iPad|iPod|Android/.test(ua) && !(/Mac/.test(ua) && navigator.maxTouchPoints > 1);
// ホーム画面のアイコンから開いているか。Safariの画面とは記録が別々になる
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
    // 途中で失敗したら全部を取り消し、一部だけ書き換わった状態を残さない
    try { fn(t.objectStore('records'), t.objectStore('meta')); } catch (e) { t.abort(); ng(e); return; }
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
// 以前の形の記録をタグの形に直す。控えの保存と書き換えを1回の書き込みで行うので、途中で閉じても元のまま残る
const BACKUP = 'beforeTags';
async function migrate() {
  const old = [...recs.values()].filter(isOldForm);
  if (!old.length) return;
  const rows = toTags(old), backup = meta[BACKUP] || { time: Date.now(), records: [...recs.values()] };
  await write((s, m) => { rows.forEach((r) => s.put(r)); if (!meta[BACKUP]) m.put(backup, BACKUP); });
  meta[BACKUP] = backup;
  rows.forEach((r) => recs.set(r.id, r));
}
export const backupTime = () => meta[BACKUP]?.time;
export const backupText = () => packRecords(meta[BACKUP].records, isMac ? 'mac' : 'iphone', meta[BACKUP].time);
export async function init() {
  idb = await openDB();
  await loadAll();
  await migrate();
  if (!recs.size) {
    // どの端末も同じIDの初期カテゴリから始める。更新時刻を最古にして、直した内容が必ず優先されるようにする
    const seed = await (await fetch('seed.json')).json();
    const rows = toTags(seed.map((r) => ({ ...r, updatedAt: 1, deleted: false, dirty: 0 })));
    await write((s) => rows.forEach((r) => s.put(r)));
    rows.forEach((r) => recs.set(r.id, r));
  }
  navigator.storage?.persist?.().catch(() => {});
  channel?.addEventListener('message', async () => { await inOrder(async () => { await loadAll(); await migrate(); }); emit('data'); });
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
// 口座の機能があったころの振替・残高調整は、消さずに残すが画面には出さない
const usable = (t) => t.type === 'payment' || t.type === 'income';
// 記録に付いたタグから、大カテゴリ（categoryId）と小カテゴリ（genreId）を求める
const view = () => memo('view', () => tagView(new Map(all('tag').map(({ id, ...t }) => [id, t]))));
const sorted = (t) => ({ ...t, ...view().classify(t.tags) });
export const txs = () => memo('tx', () => all('tx').filter(usable).map(sorted).sort((a, b) =>
  (a.date !== b.date ? (a.date < b.date ? 1 : -1) : (b.createdAt || 0) - (a.createdAt || 0))));
export const categories = () => memo('cat', () => view().cats);
export const recurring = () => memo('rec', () => all('recurring').filter(usable).map(sorted));
export const catMap = () => memo('catm', () => new Map(categories().map((c) => [c.id, c])));
// 口座の画面はない。以前の記録をCSVに書き出すときの名前にだけ使う
export const accMap = () => memo('accm', () => new Map(all('account').map((a) => [a.id, a])));
export const setting = (k, d) => { const r = recs.get(`setting-${k}`); return r && !r.deleted ? r.data.value : d; };

// ---------- 書き込み ----------
const same = (a, b) => !!b && !!a.deleted === !!b.deleted && Object.keys({ ...a.data, ...b.data }).every((k) => a.data[k] === b.data[k]);
export const put = (list) => inOrder(async () => {
  const now = Date.now();
  // カテゴリは画面の形（大カテゴリの中に小カテゴリ）で受け取り、変わったタグだけを書く
  const rows = list.flatMap((r) => (r.kind === 'category' ? toTags([r]).filter((x) => !same(x, recs.get(x.id))) : toTags([r]))).map((r) => ({
    id: r.id, kind: r.kind, data: r.data, deleted: !!r.deleted, dirty: 1,
    updatedAt: r.updatedAt ?? Math.max(now, (recs.get(r.id)?.updatedAt || 0) + 1),
  }));
  if (rows.length) await store(rows);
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
// ---------- カテゴリの統合・削除 ----------
const tagRec = (id, data) => ({ id, kind: 'tag', data: { ...recs.get(id).data, ...data } });
// 変更を保存し、元に戻すための関数を返す
async function change(list) {
  const old = list.map(({ id, kind, data }) => { const r = recs.get(id); return r ? { id, kind, data: r.data, deleted: r.deleted } : { id, kind, data, deleted: true }; });
  await put(list);
  return () => put(old);
}
// 小カテゴリを削除する。記録は同じ大カテゴリの toGenre（null なら小カテゴリなし）になる
export const removeGenre = (genreId, toGenre) => change([tagRec(genreId, { into: toGenre ? [toGenre] : [] })]);
// 大カテゴリを統合して削除する。toCat がなければ削除だけ行う。
// toGenre が undefined なら小カテゴリごと移し（同じ名前はまとめる）、そうでなければすべてを toGenre（null なら小カテゴリなし）にする
export function mergeCategory(catId, toCat, toGenre) {
  const { genres } = catMap().get(catId), to = catMap().get(toCat);
  if (!to) return change([catId, ...genres.map((g) => g.id)].map((id) => ({ ...tagRec(id), deleted: true })));
  let order = to.genres.length;
  return change([tagRec(catId, { into: toGenre ? [toCat, toGenre] : [toCat] }), ...genres.map((g) => {
    if (toGenre !== undefined) return tagRec(g.id, { into: toGenre ? [toGenre] : [] });
    const dup = to.genres.find((x) => x.name === g.name);
    return tagRec(g.id, dup ? { into: [dup.id] } : { parent: toCat, order: (recs.get(to.genres.at(-1)?.id)?.data.order ?? 0) + 1 + order++ });
  })]);
}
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
