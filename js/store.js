// ブラウザ内の保存（IndexedDB）と、ファイルでの保存・受け渡し
import { colorOf, upgrade } from './legacy.js';
import { nameKey, today } from './lib.js';
import { duePayments, dueValues, run } from './money.js';
import { changeKind, goneRecords, isEntry, newerRecords, packRecords, rollbackChanges, unpackRecords } from './pack.js';
import { exportDue, generateRecurring, pendingReminders, skipId } from './schedule.js';
import { EARNS, GIFT_ID, INTEREST, LOAN_ID, earnKind, joinTwins, tagView, templateAdditions } from './tags.js';

// iPadのSafariはMacと名乗るので、タッチの有無で見分ける
const ua = navigator.userAgent;
export const isMac = !/iPhone|iPad|iPod|Android/.test(ua) && !(/Mac/.test(ua) && navigator.maxTouchPoints > 1);
// ホーム画面のアイコンから開いているか。Safariの画面とは記録が別々になる
export const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
export const uid = () => crypto.randomUUID();
export const recs = new Map();
const meta = { savedAt: null, dirtySince: null, freq: 'daily' };
const subs = new Set();
const channel = 'BroadcastChannel' in window ? new BroadcastChannel('kakeibo') : null;
let idb,
  cache = {};

export const subscribe = (fn) => subs.add(fn);
const emit = (what) => {
  if (what === 'data') cache = {};
  subs.forEach((f) => f(what));
};
// 記録を読み終えたか。読み終える前に数えると、0件のまま覚えてしまう
let ready = false;
export const isReady = () => ready;

// 「読んで書き戻す」処理を1つずつ順に行い、同時に動いたときに片方の変更が消えるのを防ぐ
let queue = Promise.resolve();
const inOrder = (fn) => {
  const p = queue.then(fn);
  queue = p.catch(() => {});
  return p;
};
export const settled = () => queue;

function openDB() {
  return new Promise((ok, ng) => {
    const r = indexedDB.open('kakeibo', 1);
    r.onupgradeneeded = () => {
      r.result.createObjectStore('records', { keyPath: 'id' });
      r.result.createObjectStore('meta');
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ng(r.error);
  });
}
function write(fn) {
  return new Promise((ok, ng) => {
    const t = idb.transaction(['records', 'meta'], 'readwrite');
    // 途中で失敗したら全部を取り消し、一部だけ書き換わった状態を残さない
    try {
      fn(t.objectStore('records'), t.objectStore('meta'));
    } catch (e) {
      t.abort();
      ng(e);
      return;
    }
    t.oncomplete = ok;
    t.onerror = t.onabort = () => ng(t.error || new Error('端末に保存できませんでした'));
  });
}
const read = (store, m) =>
  new Promise((ok, ng) => {
    const r = idb.transaction(store).objectStore(store)[m]();
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ng(r.error);
  });
async function loadAll() {
  const [rs, ks, vs] = await Promise.all([read('records', 'getAll'), read('meta', 'getAllKeys'), read('meta', 'getAll')]);
  recs.clear();
  rs.forEach((r) => recs.set(r.id, r));
  ks.forEach((k, i) => {
    meta[k] = vs[i];
  });
}
// 以前の形の記録をタグの形に直し、使わなくなった収入・口座・予算を消す。1回の書き込みで行うので、途中で閉じても元のまま残る
async function migrate() {
  const now = [...recs.values()],
    next = upgrade(now);
  // 変わらなかった記録は upgrade が同じものを返すので、変わった分だけを書く
  const before = new Set(now),
    rows = next.filter((r) => !before.has(r)),
    keep = new Set(next.map((r) => r.id)),
    gone = now.filter((r) => !keep.has(r.id));
  if (!rows.length && !gone.length) return;
  await write((s) => {
    rows.forEach((r) => s.put(r));
    gone.forEach((r) => s.delete(r.id));
  });
  gone.forEach((r) => recs.delete(r.id));
  rows.forEach((r) => recs.set(r.id, r));
}
// 前の版が残した「更新前の控え」を消す（本人の指示）。今の記録を読めたあとに呼ぶ。消せなくても画面は開き、次に開いたときにまた消す
const OLD = ['backup', 'beforeTags'];
async function dropBackup() {
  if (!recs.size || !OLD.some((k) => k in meta)) return;
  await write((s, m) => OLD.forEach((k) => m.delete(k)));
  OLD.forEach((k) => delete meta[k]);
}
// 用意したカテゴリと集計タグの構成（タグの形）。どの端末でも同じIDになる
let made;
const template = () =>
  (made ??= fetch('seed.json')
    .then((r) => r.json())
    .then((list) => upgrade([...list, ...EARNS]))
    .catch((e) => {
      made = null;
      throw e;
    }));
export async function init() {
  idb = await openDB();
  await loadAll();
  await migrate();
  await dropBackup().catch(() => {});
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
  ready = true;
  navigator.storage?.persist?.().catch(() => {});
  channel?.addEventListener('message', async () => {
    await inOrder(async () => {
      await loadAll();
      await migrate();
    });
    emit('data');
  });
}
export const dirtyCount = () => [...recs.values()].filter((r) => r.dirty).length;
// 自動の書き出しの間隔。端末ごとの設定なので、受け渡しファイルには入れない
export const freq = () => meta.freq;
export const setFreq = (v) =>
  inOrder(async () => {
    await write((s, m) => m.put(v, 'freq'));
    meta.freq = v;
    emit('status');
    channel?.postMessage(1);
  });
// いちばん古い未保存の変更から、選んだ間隔がたったか
export const autoDue = () => dirtyCount() > 0 && !!meta.dirtySince && exportDue(meta.freq, localDate(meta.dirtySince), today());
const localDate = (ms) => {
  const d = new Date(ms);
  return new Date(ms - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
};
export const record = (id) => recs.get(id);
const exists = (id) => recs.has(id);
export const live = (id) => recs.has(id) && !recs.get(id).deleted;

// ---------- 読み出し ----------
export const all = (kind) => [...recs.values()].filter((r) => r.kind === kind && !r.deleted).map((r) => ({ ...r.data, id: r.id }));
export const memo = (k, fn) => (ready ? (cache[k] ??= fn()) : fn());
// 記録に付いたタグから、大（categoryId）・中（genreId）・小（subId）カテゴリを求める
export const view = () => memo('view', () => tagView(new Map(all('tag').map(({ id, ...t }) => [id, t]))));
// 以前の「払い戻し済み」（done）は「立替払い」として扱う
const sorted = (t) => ({ ...t, ...(t.refund && { refund: 'wait' }), ...view().classify(t.tags), ...view().marksOf(t.tags, t.off) });
export const txs = () =>
  memo('tx', () =>
    all('tx')
      .map((t) => ({ ...sorted(t), ...(brokerOut() && isBroker('tx', t) && { hide: true }) }))
      .sort((a, b) => (a.date !== b.date ? (a.date < b.date ? 1 : -1) : (b.createdAt || 0) - (a.createdAt || 0))),
  );
const allCats = () => memo('cats', () => view().cats.map((c) => ({ ...c, color: colorOf(c.id, c.color) })));
// 支出のカテゴリと、収入のカテゴリ
export const categories = () => memo('cat', () => allCats().filter((c) => c.type !== 'earn'));
export const earns = () => memo('earn', () => allCats().filter((c) => c.type === 'earn'));
export const isEarn = (id) => node(node(id)?.path[0])?.type === 'earn';
export const recurring = () => memo('rec', () => all('recurring').map(sorted));
// 毎月の入力のリマインドと、まだ入力していない分
export const reminders = () =>
  memo('rem', () =>
    all('reminder')
      .filter((r) => !r.skip)
      .map(sorted)
      .sort((a, b) => a.day - b.day),
  );
export const pending = () => pendingReminders(reminders(), live, today());
// その月は入力しないことにする。元に戻すための関数を返す
export async function skipReminder(id, ym) {
  const key = skipId(id, ym);
  await put([{ id: key, kind: 'reminder', data: { skip: true, of: id, ym } }]);
  return () => remove([key]);
}
// カテゴリのID → { name, path: [大, 中, 小のID], kids }
export const node = (id) => view().nodes.get(id);
// 集計タグの一覧と、カテゴリの並び [大, 中, 小のID] から付く集計タグ
export const groups = () => view().groups;
export const marksOn = (path) => view().marksOn(path.filter(Boolean));
export const effective = (path, own, off) => view().effective(path.filter(Boolean), own, off);
export const catMap = () => memo('catm', () => new Map(allCats().map((c) => [c.id, c])));
export const setting = (k, d) => {
  const r = recs.get(`setting-${k}`);
  return r && !r.deleted ? r.data.value : d;
};

// ---------- 収入と、資産・借金 ----------
// type は、給与や配当のように特別な扱いをするものだけに付く（tags.js の earnKind）。まとめたあとのカテゴリで決め、消したときは元のタグで決める
const earnType = (t) => {
  const s = sorted(t);
  return earnKind([s.categoryId, s.genreId, s.subId].filter(Boolean)) || earnKind(t.tags || []);
};
export const incomes = () =>
  memo('income', () =>
    all('income').map((t) => {
      const s = { ...sorted(t), type: earnType(t) };
      return (giftOut() && isGift(s)) || (brokerOut() && isBroker('income', t)) ? { ...s, flow: true, hide: true } : s;
    }),
  );
// 仕送りのカテゴリ。用意したものか、自分で作った同じ名前の大カテゴリ。なければ undefined
export const giftNode = () => node(GIFT_ID) || node(earns().find((c) => nameKey(c.name) === '仕送り')?.id);
const isGift = (t) => {
  const id = giftNode()?.id;
  return !!id && [t.categoryId, t.genreId, t.subId].includes(id);
};
// 証券会社との取引か。印（broker）を付けた記録はそれに従う。印がなければ、株式と配当だけを証券会社との取引とみなす。売買などの動きは銘柄に、税金は配当に従う
export function isBroker(kind, t) {
  if (typeof t.broker === 'boolean') return t.broker;
  const up = (id) => (id && live(id) ? recs.get(id) : null);
  if (kind === 'asset') return t.type === 'stock';
  if (kind === 'income') return earnType(t) === 'dividend';
  const to = up(kind === 'move' ? t.assetId : t.incomeId);
  return !!to && to.kind !== 'tx' && isBroker(to.kind, to.data);
}
// 仕送りや、証券会社との取引を含めない設定か。含めないときは hide を付けて読み、収支にも、預金・現金と純資産にも入れない（money.js の run）。記録そのものは書き換えない
export const brokerOut = () => setting('brokerOut') === true;
export const giftOut = () => setting('giftOut') === true;
export const interestIn = () => view().classify([INTEREST]);
const marked = (kind) => all(kind).map((t) => (brokerOut() && isBroker(kind, t) ? { ...t, hide: true } : t));
export const assets = () => memo('asset', () => marked('asset'));
export const moves = () => memo('move', () => marked('move'));
// 預金・現金は、この日の0円から数える（本人の決定）。以前の setting-start は使わない
const START = { date: '2015-03-01', at: 0, cash: 0 };
export const start = () => START;
const ledger = () => ({
  start: start(),
  txs: txs(),
  incomes: incomes(),
  assets: assets(),
  moves: moves(),
  lent: setting('lentCash') === true,
  seen: true,
});
// 含めないものも入れた帳簿。入力や履歴で、1件ずつの記録の残りや損益を出すのに使う
export const fullMoney = (date) =>
  brokerOut() || giftOut() ? memo(`full-${date}`, () => run({ ...ledger(), seen: false }, date)) : money(date);
// その日の終わりの、預金・現金・資産・借金と、使い始めてからそこまでの動き
export const money = (date) => memo(`money-${date}`, () => run(ledger(), date));
export const valuesDue = () => memo(`due-${today()}`, () => dueValues(ledger(), today()));
// 収入から引かれた税金などの支出
export const deductions = (id) =>
  txs()
    .filter((t) => t.incomeId === id)
    .sort((a, b) => (a.id < b.id ? -1 : 1));

// ---------- 書き込み ----------
const same = (a, b) =>
  !!b &&
  !!a.deleted === !!b.deleted &&
  Object.keys({ ...a.data, ...b.data }).every((k) => JSON.stringify(a.data[k]) === JSON.stringify(b.data[k]));
// 画面では読み替えた色を使うので、色を選び直していなければ元の番号のまま書く
const keepColor = (r) => {
  const c = recs.get(r.id)?.data.color;
  return c !== undefined && colorOf(r.id, c) === r.data.color ? { ...r, data: { ...r.data, color: c } } : r;
};
export const put = (list) =>
  inOrder(async () => {
    const now = Date.now();
    // カテゴリは画面の形（大カテゴリの中に中・小カテゴリ）で受け取り、変わったタグだけを書く
    const rows = list
      .flatMap((r) =>
        r.kind === 'category'
          ? upgrade([r])
              .map(keepColor)
              .filter((x) => !same(x, recs.get(x.id)))
          : upgrade([r]),
      )
      .map((r) => ({
        id: r.id,
        kind: r.kind,
        data: r.data,
        deleted: !!r.deleted,
        dirty: 1,
        updatedAt: r.updatedAt ?? Math.max(now, (recs.get(r.id)?.updatedAt || 0) + 1),
      }));
    if (rows.length) await store(rows);
  });
// 未保存の記録には、最後に保存したときの内容（base。新しく作った記録は null）を添える。保存する前に、何が変わるかを見せるため
const withBase = (r, o = recs.get(r.id)) => {
  const base = !o ? null : o.dirty ? o.base : { data: o.data, deleted: !!o.deleted };
  return !r.dirty || base === undefined ? r : { ...r, base };
};
// 同じ名前のタグが並んだら、同じ書き込みの中で1つにまとめる
let joined = [];
export const takeJoined = () => {
  const names = [...new Set(joined)];
  joined = [];
  return names;
};
function withJoins(rows) {
  if (!rows.some((r) => r.kind === 'tag')) return rows;
  const after = new Map(recs),
    now = Date.now();
  rows.forEach((r) => after.set(r.id, r));
  const more = joinTwins(after).map((r) => {
    const o = after.get(r.id);
    return withBase({ ...r, deleted: false, dirty: 1, updatedAt: Math.max(now, (o.updatedAt || 0) + 1) }, o);
  });
  joined.push(...more.filter((r) => r.data.twin).map((r) => r.data.name));
  more.forEach((r) => after.set(r.id, r));
  return [...new Set([...rows, ...more].map((r) => r.id))].map((id) => after.get(id));
}
async function store(list, quiet) {
  const rows = withJoins(list.map((r) => withBase(r)));
  const since = rows.some((r) => r.dirty) && !(dirtyCount() && meta.dirtySince) ? Date.now() : meta.dirtySince;
  await write((s, m) => {
    rows.forEach((r) => s.put(r));
    m.put(since, 'dirtySince');
  });
  meta.dirtySince = since;
  rows.forEach((r) => recs.set(r.id, r));
  if (quiet) return; // 最初の画面を出す前
  emit('data');
  channel?.postMessage(1);
}
export const save = (kind, obj) => {
  const { id, ...data } = obj;
  return put([{ id: id || uid(), kind, data }]);
};
export const remove = (ids) => put(ids.filter((i) => recs.has(i)).map((i) => ({ ...recs.get(i), updatedAt: undefined, deleted: true })));
export const restoreDeleted = (ids) => put(ids.map((i) => ({ ...recs.get(i), updatedAt: undefined, deleted: false })));
export const setSetting = (k, value) => put([{ id: `setting-${k}`, kind: 'setting', data: { value } }]);
// ---------- Claudeで過去の記録を整理する ----------
// 番号と記録の対応は、この端末の中だけに置く。保存や受け渡しのファイルには入れない
export const tidy = () => meta.tidy;
export const setTidy = (v) =>
  inOrder(async () => {
    await write((s, m) => m.put(v, 'tidy'));
    meta.tidy = v;
  });
// 「奨学金 › 貸与型」のカテゴリ。名前や場所を変えてもIDで分かる。自分で作った同じ名前のものでもよい
export const loanNode = () => {
  const own = node(LOAN_ID);
  if (own) return own;
  const id = earns()
    .find((c) => nameKey(c.name) === '奨学金')
    ?.genres.find((g) => nameKey(g.name) === '貸与型')?.id;
  return id && node(id);
};
export const isLoan = (id) => !!id && loanNode()?.id === id;
export const pathOf = (leaf) => Object.values(view().classify(leaf ? [leaf] : [])).filter(Boolean);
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
export const changes = () =>
  [...recs.values()]
    .filter((r) => r.dirty)
    .map((r) => ({ id: r.id, kind: r.kind, how: changeKind(r, meta.savedAt), now: r.data, was: r.base?.data }));
// 消した記録や変わる前の記録も、今のカテゴリの名前で表示できるようにする
export const describe = sorted;
// すべての記録を入れるので、途中で保存や受け渡しを忘れた回があっても次の1回で追いつく
export const makePack = () => ({
  text: packRecords([...recs.values()], isMac ? 'mac' : 'iphone'),
  time: Date.now(),
  sent: [...recs.values()].filter((r) => r.dirty).map((r) => [r.id, r.updatedAt]),
});
export const markPacked = (pack) =>
  inOrder(async () => {
    // ファイルを作ったあとに変わった記録は、未保存のまま残す
    const rows = pack.sent
      .filter(([id, at]) => recs.get(id)?.updatedAt === at)
      .map(([id]) => {
        const { base, ...r } = recs.get(id);
        return { ...r, dirty: 0 };
      });
    await write((s, m) => {
      rows.forEach((r) => s.put(r));
      m.put(pack.time, 'savedAt');
      m.put(pack.time, 'dirtySince');
    });
    meta.savedAt = meta.dirtySince = pack.time;
    rows.forEach((r) => recs.set(r.id, r));
    emit('status');
    channel?.postMessage(1);
  });
// Macで作ったファイルの内容は保存済み。iPhoneで作ったファイルの内容は、この端末で保存するまで未保存とする
export function readPack(text) {
  const j = unpackRecords(text);
  const rows = newerRecords(j.records, recs).map((r) => ({
    id: r.id,
    kind: r.kind,
    data: r.data,
    updatedAt: r.updatedAt,
    deleted: !!r.deleted,
    dirty: j.from === 'mac' ? 0 : 1,
  }));
  return {
    rows,
    changed: rows.length,
    tx: rows.filter((r) => r.kind === 'tx').length,
    entries: j.records.filter(isEntry).length,
    gone: goneRecords(j.records, recs).map((r) => ({ id: r.id, kind: r.kind, data: r.data, deleted: false })),
    createdAt: j.createdAt,
    from: j.from,
  };
}
// この端末にある収支や資産の記録の数
export const entryCount = () => [...recs.values()].filter(isEntry).length;
export const applyPack = (rows) => inOrder(() => store(newerRecords(rows, recs)));
// ファイルを作った時点の内容に戻すための変更を作る。あとから増えた記録は削除にして、受け渡し先にも伝わるようにする
export function readRollback(text) {
  const j = unpackRecords(text),
    list = rollbackChanges(j.records, recs);
  return { list, changed: list.length, createdAt: j.createdAt };
}
