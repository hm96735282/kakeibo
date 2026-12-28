// ブラウザ内の保存（IndexedDB）と、ファイルでの保存・受け渡し
import { EARNS, GIFT_ID, LOAN_ID, nameKey, INTEREST, changeKind, colorOf, exportDue, findPath, freeColor, earnKind, generateRecurring, joinTwins, newerRecords, packRecords, pendingReminders, skipId, rollbackChanges, tagView, templateAdditions, tidyKey, today, unpackRecords, upgrade } from './lib.js';
import { duePayments, dueValues, heldAt, run } from './money.js';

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
// 以前の形の記録をタグの形に直し、使わなくなった収入・口座・予算を消す。控えの保存と書き換えを1回の書き込みで行うので、途中で閉じても元のまま残る
const BACKUP = 'backup';
async function migrate() {
  const now = [...recs.values()], next = upgrade(now);
  // 変わらなかった記録は upgrade が同じものを返すので、変わった分だけを書く
  const before = new Set(now), rows = next.filter((r) => !before.has(r)), keep = new Set(next.map((r) => r.id)), gone = now.filter((r) => !keep.has(r.id));
  if (!rows.length && !gone.length) return;
  // 控えは、この形にする直前の1回だけ取る（古い画面が開いたままで、あとから古い形の記録が増えたときには取り直さない）
  const backup = meta[BACKUP] || { time: Date.now(), records: now };
  await write((s, m) => { rows.forEach((r) => s.put(r)); gone.forEach((r) => s.delete(r.id)); m.put(backup, BACKUP); m.delete('beforeTags'); });
  meta[BACKUP] = backup;
  gone.forEach((r) => recs.delete(r.id));
  rows.forEach((r) => recs.set(r.id, r));
}
export const backupTime = () => meta[BACKUP]?.time;
export const backupText = () => packRecords(meta[BACKUP].records, isMac ? 'mac' : 'iphone', meta[BACKUP].time);
// 用意したカテゴリと集計タグの構成（タグの形）。どの端末でも同じIDになる
let made;
export const template = () => (made ??= fetch('seed.json').then((r) => r.json()).then((list) => upgrade([...list, ...EARNS])).catch((e) => { made = null; throw e; }));
export async function init() {
  idb = await openDB();
  await loadAll();
  await migrate();
  // どの端末も同じIDの初期カテゴリから始める。更新時刻を最古にして、直した内容が必ず優先されるようにする。
  // あとから構成に足した分も同じ形で加える。読み込めなかったときは次に開いたときに足す
  const add = recs.size ? templateAdditions(await template().catch(() => []), recs) : await template();
  if (add.length) {
    const rows = add.map((r) => ({ ...r, updatedAt: 1, deleted: false, dirty: 0 }));
    await write((s) => rows.forEach((r) => s.put(r)));
    rows.forEach((r) => recs.set(r.id, r));
  }
  // 前の版で2つ並んだ同じ名前のタグをまとめる
  if (joinTwins(recs).length) await store([...recs.values()].filter((r) => r.kind === 'tag').slice(0, 1), true);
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
export const record = (id) => recs.get(id);
export const exists = (id) => recs.has(id);
export const live = (id) => recs.has(id) && !recs.get(id).deleted;

// ---------- 読み出し ----------
const all = (kind) => [...recs.values()].filter((r) => r.kind === kind && !r.deleted).map((r) => ({ ...r.data, id: r.id }));
const memo = (k, fn) => (cache[k] ??= fn());
// 記録に付いたタグから、大（categoryId）・中（genreId）・小（subId）カテゴリを求める
const view = () => memo('view', () => tagView(new Map(all('tag').map(({ id, ...t }) => [id, t]))));
// 以前の「払い戻し済み」（done）は「立替払い」として扱う
const sorted = (t) => ({ ...t, ...(t.refund && { refund: 'wait' }), ...view().classify(t.tags), ...view().marksOf(t.tags, t.off) });
export const txs = () => memo('tx', () => all('tx').map(sorted).sort((a, b) =>
  (a.date !== b.date ? (a.date < b.date ? 1 : -1) : (b.createdAt || 0) - (a.createdAt || 0))));
const allCats = () => memo('cats', () => view().cats.map((c) => ({ ...c, color: colorOf(c.id, c.color) })));
// 支出のカテゴリと、収入のカテゴリ
export const categories = () => memo('cat', () => allCats().filter((c) => c.type !== 'earn'));
export const earns = () => memo('earn', () => allCats().filter((c) => c.type === 'earn'));
export const isEarn = (id) => node(node(id)?.path[0])?.type === 'earn';
export const recurring = () => memo('rec', () => all('recurring').map(sorted));
// 毎月の入力のリマインドと、まだ入力していない分
export const reminders = () => memo('rem', () => all('reminder').filter((r) => !r.skip).map(sorted).sort((a, b) => a.day - b.day));
export const pending = () => pendingReminders(reminders(), live, today());
// その月は入力しないことにする。元に戻すための関数を返す
export async function skipReminder(id, ym) { const key = skipId(id, ym); await put([{ id: key, kind: 'reminder', data: { skip: true, of: id, ym } }]); return () => remove([key]); }
// カテゴリのID → { name, path: [大, 中, 小のID], kids }
export const node = (id) => view().nodes.get(id);
// 集計タグの一覧と、カテゴリの並び [大, 中, 小のID] から付く集計タグ
export const groups = () => view().groups;
export const marksOn = (path) => view().marksOn(path.filter(Boolean));
export const effective = (path, own, off) => view().effective(path.filter(Boolean), own, off);
export const catMap = () => memo('catm', () => new Map(allCats().map((c) => [c.id, c])));
export const setting = (k, d) => { const r = recs.get(`setting-${k}`); return r && !r.deleted ? r.data.value : d; };

// ---------- 収入と、資産・借金 ----------
// type は、給与や配当のように特別な扱いをするものだけに付く（lib.js の earnKind）。まとめたあとのカテゴリで決め、消したときは元のタグで決める
export const incomes = () => memo('income', () => all('income').map((t) => { const s = sorted(t); return { ...s, type: earnKind([s.categoryId, s.genreId, s.subId].filter(Boolean)) || earnKind(t.tags || []), ...(giftOut() && !t.flow && isGift(s) && { flow: true, gift: true }) }; }));
// 仕送りのカテゴリ。用意したものか、自分で作った同じ名前の大カテゴリ。なければ undefined
export const giftNode = () => node(GIFT_ID) || node(earns().find((c) => nameKey(c.name) === '仕送り')?.id);
export const isGift = (t) => { const id = giftNode()?.id; return !!id && [t.categoryId, t.genreId, t.subId].includes(id); };
// 仕送りを含めない設定か。含めないときは gift を付けて読み、収支にも、預金・現金と純資産にも入れない（money.js の run）。記録そのものは書き換えない
export const giftOut = () => setting('giftOut') === true;
export const interestIn = () => view().classify([INTEREST]);
export const assets = () => memo('asset', () => all('asset'));
export const moves = () => memo('move', () => all('move'));
// 預金・現金は、この日の0円から数える（本人の決定）。以前の setting-start は使わない
export const START = { date: '2015-03-01', at: 0, cash: 0 };
export const start = () => START;
const ledger = () => ({ start: start(), txs: txs(), incomes: incomes(), assets: assets(), moves: moves(), lent: setting('lentCash') === true });
// その日の終わりの、預金・現金・資産・借金と、使い始めてからそこまでの動き
export const money = (date) => memo(`money-${date}`, () => run(ledger(), date));
export const valuesDue = () => memo(`due-${today()}`, () => dueValues(ledger(), today()));
export const held = (year) => heldAt(ledger(), year);
// 収入から引かれた税金などの支出
export const deductions = (id) => txs().filter((t) => t.incomeId === id).sort((a, b) => (a.id < b.id ? -1 : 1));

// ---------- 書き込み ----------
const same = (a, b) => !!b && !!a.deleted === !!b.deleted && Object.keys({ ...a.data, ...b.data }).every((k) => JSON.stringify(a.data[k]) === JSON.stringify(b.data[k]));
// 画面では読み替えた色を使うので、色を選び直していなければ元の番号のまま書く
const keepColor = (r) => { const c = recs.get(r.id)?.data.color; return c !== undefined && colorOf(r.id, c) === r.data.color ? { ...r, data: { ...r.data, color: c } } : r; };
export const put = (list) => inOrder(async () => {
  const now = Date.now();
  // カテゴリは画面の形（大カテゴリの中に中・小カテゴリ）で受け取り、変わったタグだけを書く
  const rows = list.flatMap((r) => (r.kind === 'category' ? upgrade([r]).map(keepColor).filter((x) => !same(x, recs.get(x.id))) : upgrade([r]))).map((r) => ({
    id: r.id, kind: r.kind, data: r.data, deleted: !!r.deleted, dirty: 1,
    updatedAt: r.updatedAt ?? Math.max(now, (recs.get(r.id)?.updatedAt || 0) + 1),
  }));
  if (rows.length) await store(rows);
});
// 未保存の記録には、最後に保存したときの内容（base。新しく作った記録は null）を添える。保存する前に、何が変わるかを見せるため
const withBase = (r, o = recs.get(r.id)) => { const base = !o ? null : o.dirty ? o.base : { data: o.data, deleted: !!o.deleted }; return !r.dirty || base === undefined ? r : { ...r, base }; };
// 同じ名前のタグが並んだら、同じ書き込みの中で1つにまとめる
let joined = [];
export const takeJoined = () => { const names = [...new Set(joined)]; joined = []; return names; };
function withJoins(rows) {
  if (!rows.some((r) => r.kind === 'tag')) return rows;
  const after = new Map(recs), now = Date.now(); rows.forEach((r) => after.set(r.id, r));
  const more = joinTwins(after).map((r) => { const o = after.get(r.id); return withBase({ ...r, deleted: false, dirty: 1, updatedAt: Math.max(now, (o.updatedAt || 0) + 1) }, o); });
  joined.push(...more.filter((r) => r.data.twin).map((r) => r.data.name));
  more.forEach((r) => after.set(r.id, r));
  return [...new Set([...rows, ...more].map((r) => r.id))].map((id) => after.get(id));
}
async function store(list, quiet) {
  const rows = withJoins(list.map((r) => withBase(r)));
  const since = rows.some((r) => r.dirty) && !(dirtyCount() && meta.dirtySince) ? Date.now() : meta.dirtySince;
  await write((s, m) => { rows.forEach((r) => s.put(r)); m.put(since, 'dirtySince'); });
  meta.dirtySince = since;
  rows.forEach((r) => recs.set(r.id, r));
  if (quiet) return; // 最初の画面を出す前
  emit('data'); channel?.postMessage(1);
}
export const save = (kind, obj) => { const { id, ...data } = obj; return put([{ id: id || uid(), kind, data }]); };
export const remove = (ids) => put(ids.filter((i) => recs.has(i)).map((i) => ({ ...recs.get(i), updatedAt: undefined, deleted: true })));
export const restoreDeleted = (ids) => put(ids.map((i) => ({ ...recs.get(i), updatedAt: undefined, deleted: false })));
export const setSetting = (k, value) => put([{ id: `setting-${k}`, kind: 'setting', data: { value } }]);
// ---------- カテゴリの統合・削除 ----------
const tagRec = (id, data) => ({ id, kind: 'tag', data: { ...recs.get(id).data, ...data } });
// 変更を保存し、元に戻すための関数を返す
async function change(raw) {
  // タグを消すときは、そこにまとめてあったタグも一緒に消えることを書いておく（joinTwins を参照）
  const twins = raw.some((r) => r.kind === 'tag') ? all('tag').filter((t) => t.twin) : [];
  const some = raw.map((r) => { const took = r.deleted || (r.data?.into && !r.data.twin) ? twins.filter((t) => view().twinOf(t.id) === r.id).map((t) => t.id) : []; return took.length ? { ...r, data: { ...r.data, took } } : r; });
  // 名前が重なってまとまるタグも、元に戻せるように含める
  const after = new Map(recs); some.forEach((r) => after.set(r.id, r));
  const list = [...new Map([...some, ...joinTwins(after)].map((r) => [r.id, r])).values()];
  const old = list.map(({ id, kind, data }) => { const r = recs.get(id); return r ? { id, kind, data: r.data, deleted: r.deleted } : { id, kind, data, deleted: true }; });
  await put(list);
  // 変更したあとに直した記録は、元に戻すときに巻き込まない
  const at = new Map(list.map(({ id }) => [id, recs.get(id)?.updatedAt]));
  return () => put(old.filter(({ id }) => recs.get(id)?.updatedAt === at.get(id)));
}
// 記録に直接付けた集計タグは残し、カテゴリから付く分は新しいカテゴリに従う。
// 記録ごとに移し先を選んだものだけは、記録のタグを付け替える。picks: 記録のID → [大, 中, 小カテゴリ]
const retag = (picks = new Map()) => [...picks].filter(([id]) => live(id)).map(([id, path]) => { const { data } = recs.get(id); return { id, kind: recs.get(id).kind, data: { ...data, tags: [...path.filter(Boolean), ...view().marksOf(data.tags).own] } }; });
// これまでの出張の記録を、立替払いにするか実支出のままにするか、1件ずつ本人が決める。
// 決めた印は記録ごとに別に持つ。受け渡した端末でも繰り返さず、あとで区分を直しても聞き直さない。
// once は、以前の「まとめて変える」操作を済ませた印。参加費は、あとから対象に加えた
const TRIPS = [{ once: 'setting-refundOnce', ids: ['k10-1', 'k10-2'], before: Date.parse('2026-12-28T06:00:00+09:00') }, { once: 'setting-refundFee', ids: ['k10-3'], before: Date.parse('2026-12-28T16:45:00+09:00') }];
const tripMark = (id) => `setting-trip-${id}`;
export const tripTargets = () => memo('trips', () => { const left = TRIPS.filter((x) => !live(x.once)); return left.length ? txs().filter((t) => !t.refund && !t.due && left.some((x) => x.ids.includes(t.genreId) && (t.createdAt || 0) < x.before) && !live(tripMark(t.id))) : []; });
export const decideTrip = (id, lent) => change([...(lent ? [{ id, kind: 'tx', data: { ...recs.get(id).data, refund: 'wait' } }] : []), { id: tripMark(id), kind: 'setting', data: { value: lent ? 'lent' : 'real' } }]);
// これまでのガソリン（k08-7）の記録を、小カテゴリの「車」と「バイク」に分ける。決められない記録が残っている間は続けられる
const FUEL = 'setting-fuelOnce', fuelDone = { id: FUEL, kind: 'setting', data: { value: true } };
const named = (list, name) => list.find((x) => x.name === name);
export function fuelTargets() {
  const kids = node('k08-7')?.kids || [], car = named(kids, '車'), bike = named(kids, 'バイク'), tops = groups().filter((g) => !g.parent), list = !live(FUEL) && car && bike ? txs().filter((t) => t.genreId === 'k08-7' && !t.subId) : [];
  if (!list.length) return null;
  const out = { car: [], bike: [], rest: [] }, has = (t, name) => t.marks.includes(named(tops, name)?.id);
  for (const t of list) { const c = has(t, '車'), b = has(t, 'バイク'); out[c === b ? 'rest' : c ? 'car' : 'bike'].push(t); }
  return out;
}
// sides: 記録のID → 'car' か 'bike'。記録に付けた集計タグはそのまま残る
export function splitFuel(sides) {
  const f = fuelTargets(), n = node('k08-7'), to = { car: named(n.kids, '車').id, bike: named(n.kids, 'バイク').id }, left = f.rest.some((t) => !sides.has(t.id));
  return change([...retag(new Map([...sides].map(([id, s]) => [id, [...n.path, to[s]]]))), ...(left ? [] : [fuelDone])]);
}
export const leaveFuel = () => change([fuelDone]);
// カテゴリを移動・統合・削除する。
//   under: 名前のまま、このカテゴリの下に移す（同じ名前があればまとめる）
//   into: このカテゴリにまとめて消す。keepKids なら、下のカテゴリは into の下に残す
//   どちらもなければ、下のカテゴリごと削除だけ行う
// まとめて移すときは、これまで付いていた集計タグが外れないように、移動元から受け継いでいた分をそのカテゴリに付ける
export function relocate(id, { under, into, keepKids }, picks) {
  const keepMarks = (n, dest, own) => { const has = marksOn(dest.path), all = [...new Set([...view().rawMarks(n.path.slice(0, -1)).filter((x) => !has.includes(x)), ...(n.marks || []).filter((x) => own || !has.includes(x))])]; return all.length || n.marks ? { marks: all } : {}; };
  const list = new Map(), next = new Map(), set = (n, data) => list.set(n.id, tagRec(n.id, data));
  const order = (p) => { const o = next.get(p.id) ?? (p.kids.at(-1)?.order ?? -1) + 1; next.set(p.id, o + 1); return o; };
  const merge = (n, to, keep) => { set(n, { into: [to.id], ...keepMarks(n, to, false) }); n.kids.forEach((k) => (keep ? put1(k, to) : merge(k, to, false))); };
  const put1 = (n, p) => { const dup = p.kids.find((x) => x.id !== n.id && x.name === n.name); if (dup) merge(n, dup, true); else set(n, { parent: p.id, order: order(p), ...keepMarks(n, p, true) }); };
  const n = node(id);
  if (under) put1(n, node(under));
  else if (into) merge(n, node(into), keepKids);
  else { const drop = (x) => { list.set(x.id, { ...tagRec(x.id), deleted: true }); x.kids.forEach(drop); }; drop(n); }
  return change([...list.values(), ...retag(picks)]);
}
// ---------- 集計タグ ----------
// 名前と、付けるカテゴリ（cats: カテゴリのIDの集まり）をまとめて保存する
// parent: 親の集計タグ。hidden: 入力画面に出さない（手放した車など）
export function saveGroup({ id = `t-${uid()}`, name, parent = null, hidden = false, cats }) {
  const old = recs.get(id)?.data, data = { ...(old || { group: true, order: Math.max(-1, ...groups().map((g) => g.order ?? 0)) + 1 }), name, parent };
  if (hidden) data.hidden = true; else delete data.hidden;
  const list = [{ id, kind: 'tag', data }];
  for (const n of view().nodes.values()) {
    const had = (n.marks || []).includes(id), has = cats.has(n.id);
    if (had !== has) list.push(tagRec(n.id, { marks: has ? [...(n.marks || []), id] : n.marks.filter((x) => x !== id) }));
  }
  return change(list);
}
// 個別のタグを消したときは、記録もカテゴリも親のタグに数え続ける。親を消したときは、個別のタグを単独のタグとして残す
export function removeGroup(id) {
  const all = groups(), { parent } = all.find((g) => g.id === id);
  return change(parent ? [tagRec(id, { into: [parent] })] : [{ ...tagRec(id), deleted: true }, ...all.filter((g) => g.parent === id).map((g) => tagRec(g.id, { parent: null }))]);
}
// ---------- Claudeで過去の記録を整理する ----------
// 番号と記録の対応は、この端末の中だけに置く。保存や受け渡しのファイルには入れない
export const tidy = () => meta.tidy;
export const setTidy = (v) => inOrder(async () => { await write((s, m) => m.put(v, 'tidy')); meta.tidy = v; });
// 「奨学金 › 貸与型」のカテゴリ。名前や場所を変えてもIDで分かる。自分で作った同じ名前のものでもよい
export const loanNode = () => { const own = node(LOAN_ID); if (own) return own; const id = earns().find((c) => nameKey(c.name) === '奨学金')?.genres.find((g) => nameKey(g.name) === '貸与型')?.id; return id && node(id); };
export const isLoan = (id) => !!id && loanNode()?.id === id;
export const pathOf = (leaf) => Object.values(view().classify(leaf ? [leaf] : [])).filter(Boolean);
// 一覧の行に当たる今の記録。一覧を作ったあとにカテゴリを移していても、今の場所に読み替えて探す
export function tidyMatches() {
  const m = new Map();
  for (const t of txs()) { const k = tidyKey(t); if (!m.has(k)) m.set(k, []); m.get(k).push(t.id); }
  return (r) => m.get(tidyKey({ place: r.place, item: r.item, categoryId: pathOf(r.leaf).at(-1) })) || [];
}
// changes: [{ ids: 記録のID, path: [大, 中, 小の名前] }]。ないカテゴリは作り、記録のタグと合わせて1回で書き込む
export function applyTidy(changes) {
  const made = new Map(), picks = new Map();
  const cats = categories().map((c) => ({ ...c, genres: c.genres.map((g) => ({ ...g, subs: [...g.subs] })) }));
  const next = (kids) => Math.max(-1, ...kids.map((x) => recs.get(x.id)?.data.order ?? made.get(x.id)?.data.order ?? 0)) + 1;
  for (const { ids, path } of changes) {
    const { ids: got, missing } = findPath(cats, path);
    for (const name of missing) {
      const id = `g-${uid()}`, level = got.length, up = level === 0 ? null : level === 1 ? cats.find((c) => c.id === got[0]) : cats.find((c) => c.id === got[0]).genres.find((g) => g.id === got[1]);
      const kids = level === 0 ? cats : level === 1 ? up.genres : up.subs, order = next(kids);
      made.set(id, { id, kind: 'tag', data: level ? { name, parent: up.id, order } : { type: 'payment', name, icon: '🏷️', color: freeColor(cats), hidden: false, order, parent: null } });
      kids.push(level === 0 ? { id, name, color: made.get(id).data.color, genres: [] } : level === 1 ? { id, name, subs: [] } : { id, name });
      got.push(id);
    }
    ids.forEach((id) => picks.set(id, got));
  }
  return change([...made.values(), ...retag(picks)]);
}
// 取り込んだ収入のカテゴリのうち、まだないものを作る記録と、名前の並びごとのIDを返す。paths: [[大, 中, 小の名前]]
export function earnMaker(paths) {
  const made = [], cats = earns().map((c) => ({ ...c, genres: c.genres.map((g) => ({ ...g, subs: [...g.subs] })) }));
  const ids = paths.map((path) => {
    const { ids: got, missing } = findPath(cats, path);
    for (const name of missing) {
      const id = `g-${uid()}`, level = got.length, up = level === 1 ? cats.find((c) => c.id === got[0]) : level === 2 ? cats.find((c) => c.id === got[0]).genres.find((g) => g.id === got[1]) : null, kids = !level ? cats : up.genres || up.subs, order = 100 + kids.length;
      made.push({ id, kind: 'tag', data: level ? { name, parent: up.id, order } : { type: 'earn', name, icon: '💰', color: freeColor(cats), hidden: false, order, parent: null } });
      kids.push(level ? { id, name, ...(level === 1 && { subs: [] }) } : { id, name, color: made.at(-1).data.color, genres: [] }); got.push(id);
    }
    return got;
  });
  return { made, ids };
}
// まだ以前の構成か。新しい構成は、もう一方の端末のファイルを読み込むと、記録と一緒にそろう
const BEFORE = ['food', 'daily', 'transport'];
export const isOldSet = () => categories().some((c) => BEFORE.includes(c.id)) || !categories().some((c) => /^k\d+$/.test(c.id));
export async function runRecurring() {
  const news = generateRecurring(recurring(), exists, today());
  if (news.length) await put(news);
  // 借金の毎月の返済も、その日が来たら記録する
  const pays = duePayments(ledger(), exists, today());
  if (pays.length) await put(pays);
  return news.length;
}

// ---------- ファイルでの保存と受け渡し ----------
export const savedAt = () => meta.savedAt;
// まだ保存していない変更の一覧。how は changeKind の種類、was は変わる前の内容（控えがなければ undefined）
export const changes = () => [...recs.values()].filter((r) => r.dirty).map((r) => ({ id: r.id, kind: r.kind, how: changeKind(r, meta.savedAt), now: r.data, was: r.base?.data }));
// 消した記録や変わる前の記録も、今のカテゴリの名前で表示できるようにする
export const describe = sorted;
// すべての記録を入れるので、途中で保存や受け渡しを忘れた回があっても次の1回で追いつく
export const makePack = () => ({ text: packRecords([...recs.values()], isMac ? 'mac' : 'iphone'), time: Date.now(), sent: [...recs.values()].filter((r) => r.dirty).map((r) => [r.id, r.updatedAt]) });
export const markPacked = (pack) => inOrder(async () => {
  // ファイルを作ったあとに変わった記録は、未保存のまま残す
  const rows = pack.sent.filter(([id, at]) => recs.get(id)?.updatedAt === at).map(([id]) => { const { base, ...r } = recs.get(id); return { ...r, dirty: 0 }; });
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
