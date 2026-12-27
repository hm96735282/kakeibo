// 端末内の保存（IndexedDB）と、Macとの同期
import { generateRecurring, newerRecords, packRecords, today, unpackRecords } from './lib.js';

// iPhone単体で使う版（公開用に書き出したもの）。Macとは通信せず、ファイルで受け渡す
export const solo = document.documentElement.dataset.mode === 'solo';
export const isMac = !solo;
export const uid = () => crypto.randomUUID();
const recs = new Map();
const meta = { since: 0, serverId: null, lastSync: null, handed: null };
export const status = { state: 'idle', error: null };
const subs = new Set();
const channel = 'BroadcastChannel' in window ? new BroadcastChannel('kakeibo') : null;
let idb, cache = {};

export const subscribe = (fn) => subs.add(fn);
const emit = (what) => { if (what === 'data') cache = {}; subs.forEach((f) => f(what)); };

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
  if (solo && !recs.size) {
    // Macと同じIDの初期カテゴリ・口座。更新時刻を最古にして、Macで直した内容が必ず優先されるようにする
    const seed = await (await fetch('seed.json')).json();
    const rows = seed.map((r) => ({ ...r, updatedAt: 1, deleted: false, dirty: 0 }));
    await write((s) => rows.forEach((r) => s.put(r)));
    rows.forEach((r) => recs.set(r.id, r));
  }
  navigator.storage?.persist?.().catch(() => {});
  channel?.addEventListener('message', async () => { await loadAll(); emit('data'); });
}
export const hasData = () => recs.size > 0;
export const dirtyCount = () => [...recs.values()].filter((r) => r.dirty).length;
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
export async function put(list) {
  const now = Date.now();
  const rows = list.map((r) => ({
    id: r.id, kind: r.kind, data: r.data, deleted: !!r.deleted, dirty: 1,
    updatedAt: r.updatedAt ?? Math.max(now, (recs.get(r.id)?.updatedAt || 0) + 1),
  }));
  await write((s) => rows.forEach((r) => s.put(r)));
  rows.forEach((r) => recs.set(r.id, r));
  emit('data'); channel?.postMessage(1);
  scheduleSync();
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

// ---------- ファイルでの受け渡し ----------
export const handed = () => meta.handed;
// すべての記録を入れるので、途中で渡しそびれた回があっても次の1回で追いつく
export const makePack = () => ({ text: packRecords([...recs.values()], isMac ? 'mac' : 'iphone'), time: Date.now(), sent: [...recs.values()].filter((r) => r.dirty).map((r) => [r.id, r.updatedAt]) });
export async function markHanded(pack) {
  meta.handed = pack.time;
  const rows = solo ? pack.sent.filter(([id, at]) => recs.get(id)?.updatedAt === at).map(([id]) => ({ ...recs.get(id), dirty: 0 })) : [];
  await write((s, m) => { rows.forEach((r) => s.put(r)); m.put(pack.time, 'handed'); });
  rows.forEach((r) => recs.set(r.id, r));
  emit('status');
}
export async function readPack(text) {
  const j = unpackRecords(text);
  if (j.from === (isMac ? 'mac' : 'iphone')) throw new Error(isMac ? 'これはMacで作ったファイルです。iPhoneから送ったファイルを選んでください' : 'これはiPhoneで作ったファイルです。Macから送ったファイルを選んでください');
  const rows = newerRecords(j.records, recs).map((r) => ({ id: r.id, kind: r.kind, data: r.data, updatedAt: r.updatedAt, deleted: !!r.deleted, dirty: isMac ? 1 : 0 }));
  return { rows, changed: rows.length, tx: rows.filter((r) => r.kind === 'tx').length, createdAt: j.createdAt };
}
export async function applyPack(rows) {
  await write((s) => rows.forEach((r) => s.put(r)));
  rows.forEach((r) => recs.set(r.id, r));
  emit('data'); channel?.postMessage(1);
  if (isMac) await sync();
}

// ---------- 通信 ----------
export async function api(path, body, timeout = 15000) {
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), timeout);
  try {
    const headers = { 'X-Kakeibo': '1', 'X-Kakeibo-Screen': '1' };
    if (body) headers['Content-Type'] = 'application/json';
    const text = body && JSON.stringify(body);
    // 小さい送信は、直後に画面を閉じても最後まで送る（ブラウザの上限は64KB）
    const r = await fetch(`/api/${path}`, { method: body ? 'POST' : 'GET', headers, body: text, keepalive: !!text && text.length < 15000, signal: ac.signal, cache: 'no-store' });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error || `エラー（${r.status}）`), { status: r.status });
    return j;
  } finally { clearTimeout(t); }
}
let timer, running = null;
// 入力してすぐ画面を閉じても間に合うように、待たずに書き込む
export function scheduleSync(ms = 0) { clearTimeout(timer); if (ms) timer = setTimeout(sync, ms); else sync(); }
export function sync() {
  if (solo) return Promise.resolve(true);
  running ??= doSync().finally(() => { running = null; });
  return running;
}
async function doSync() {
  status.state = 'syncing'; emit('status');
  try {
    for (let i = 0; i < 3; i++) {
      const sent = [...recs.values()].filter((r) => r.dirty);
      const changes = sent.map(({ id, kind, data, updatedAt, deleted }) => ({ id, kind, data, updatedAt, deleted }));
      const res = await api('sync', { since: meta.since, serverId: meta.serverId, changes }, 60000);
      if (res.reset) {
        // Mac側がバックアップから戻された。未送信分だけ残して全件を取り込み直す
        const drop = [...recs.values()].filter((r) => !r.dirty).map((r) => r.id);
        await write((s, m) => { drop.forEach((d) => s.delete(d)); m.put(0, 'since'); m.put(res.serverId, 'serverId'); });
        drop.forEach((d) => recs.delete(d));
        meta.since = 0; meta.serverId = res.serverId;
        continue;
      }
      const upd = new Map();
      for (const s of sent) { const cur = recs.get(s.id); if (cur && cur.updatedAt === s.updatedAt) upd.set(s.id, { ...cur, dirty: 0 }); }
      for (const c of res.changes) { const cur = recs.get(c.id); if (!(cur?.dirty && cur.updatedAt > c.updatedAt)) upd.set(c.id, { ...c, dirty: 0 }); }
      const now = Date.now();
      await write((s, m) => { upd.forEach((r) => s.put(r)); m.put(res.rev, 'since'); m.put(res.serverId, 'serverId'); m.put(now, 'lastSync'); });
      // 書き込みを待つ間に編集された分は上書きしない
      upd.forEach((r, id) => { const cur = recs.get(id); if (!(cur?.dirty && cur.updatedAt > r.updatedAt)) recs.set(id, r); else write((s) => s.put(cur)); });
      Object.assign(meta, { since: res.rev, serverId: res.serverId, lastSync: now });
      status.state = 'ok'; status.error = null;
      if (upd.size) { emit('data'); channel?.postMessage(1); }
      emit('status');
      if (dirtyCount()) scheduleSync(100);
      return true;
    }
    throw new Error('同期を完了できませんでした');
  } catch (e) {
    status.state = e.status ? 'error' : 'offline';
    status.error = e.status ? e.message : null;
    emit('status');
    return false;
  }
}

// 画面が開いていることをMacのアプリに伝え続ける。すべての画面が閉じるとアプリは終了する。
// 同時につなげる数に上限があるので、代表の1枚だけがつなぎ、閉じたら次の画面が引き継ぐ。
export function keepAlive() {
  if (solo) return;
  const hold = async () => {
    for (;;) {
      try {
        const r = await fetch('/api/alive', { headers: { 'X-Kakeibo': '1' }, cache: 'no-store' });
        if (r.ok) {
          const reader = r.body.getReader();
          if (status.state === 'offline') sync();
          while (!(await reader.read()).done);
        }
      } catch { /* 未起動。下で待ってからつなぎ直す */ }
      if (status.state !== 'offline') sync();
      await new Promise((ok) => setTimeout(ok, 2000));
    }
  };
  if (navigator.locks) navigator.locks.request('kakeibo-alive', hold); else hold();
}
