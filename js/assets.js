// 借金・未払い・預金・株式の記録の読み方
import * as M from './money.js';
import * as S from './store.js';
import { sum, today } from './lib.js';
import { acctName } from './names.js';
import { catNames, mlabel } from './ui.js';

// 金額と日付を、支出・収入の入力と同じ欄で入れるもの
export const BIG = ['borrow', 'repay', 'pay', 'lend', 'back', 'buy', 'sell', 'refund'];
export const rate = () => S.setting('rate', M.RATE);
// まだ払っていない支出も、借金と同じように ID で引けるようにする
export const dueOf = (id) => {
  const t = S.record(id);
  if (!t || t.deleted || t.kind !== 'tx' || !t.data.due) return undefined;
  const c = S.describe(t.data);
  const base = t.data.item || t.data.place || S.node(c.subId || c.genreId || c.categoryId)?.name || '支出';
  return {
    id,
    type: 'due',
    base,
    name: `${base}（${mlabel(t.data.date.slice(0, 7))}）`,
    date: t.data.date,
    amount: t.data.amount,
    tags: t.data.tags,
  };
};
export const asset = (id) => S.assets().find((a) => a.id === id) || dueOf(id);
export const duePays = (id) => S.moves().filter((m) => m.assetId === id);
// 1回でまとめて払った未払い精算は、未払いごとの記録に分け、同じ group を付ける。手数料は fee-<group> の1件にまとめる
export const payKey = (m) => m.group || m.id;
export const paysOf = (m) => {
  const list = S.moves().filter((o) => o.type === 'pay' && payKey(o) === payKey(m) && o.date === m.date);
  return [...list.filter((o) => o.id === payKey(m)), ...list.filter((o) => o.id !== payKey(m))];
};
export const payFee = (list) => {
  const key = payKey(list[0]),
    t = S.record(`fee-${key}`);
  return t && !t.deleted && (list.some((m) => m.id === key) || !S.live(key)) ? { id: t.id, ...t.data } : null;
};
// 返済や未払い精算に付く手数料の支出
export const feeOf = (m) => {
  if (m.type === 'pay') return payFee(paysOf(m));
  const t = m.type === 'repay' && S.record(`fee-${m.id}`);
  return t && !t.deleted ? { id: t.id, ...t.data } : null;
};
// 返済や預け入れなどにも、支出と同じカテゴリ・お店・品目・メモを持たせる。前の版で支出から変えた記録は、元の支出（was）から補う
const joined = (t) => [t.place, t.item, t.memo].filter(Boolean).join('・');
export const partsOf = (d) => ({
  ...(d.place === undefined && d.was && (!d.memo || d.memo === joined(d.was))
    ? { place: d.was.place || '', item: d.was.item || '', memo: d.was.memo || '' }
    : { place: d.place || '', item: d.item || '', memo: d.memo || '' }),
  tags: d.tags || d.was?.tags || [],
  off: d.tags ? d.off || [] : d.was?.off || [],
});
export const formParts = (d) => {
  const p = partsOf(d),
    { categoryId, genreId, subId, own = [], off = [] } = S.describe({ tags: p.tags, off: p.off });
  return { place: p.place, item: p.item, memo: p.memo, categoryId, genreId, subId, own, off };
};
export const tagsOf = (f) => (f.categoryId ? [f.categoryId, f.genreId, f.subId, ...(f.own || [])].filter(Boolean) : []);
export const OUTS = ['repay', 'pay', 'lend', 'buy'];
export const isOut = (f) => f.kind === 'mv' && OUTS.includes(f.mt) && !f.opening;
// 区分を変えるときに、元の記録を支出の形にしたもの（data）と、一緒に消す記録（gone）
export function pieces(id) {
  const r = S.record(id),
    d = r.data,
    list = d.type === 'pay' ? paysOf({ id, ...d }) : [{ id, ...d }],
    key = d.type === 'pay' ? payKey(list[0]) : id,
    fee = r.kind === 'move' && feeOf({ id, ...d }),
    mine = new Set(list.map((m) => m.id)),
    base = list.find((m) => m.was) || list[0];
  const cut = key.replace(/^(repay|swap-[a-z]+)-/, ''),
    txId = cut !== key && !S.live(cut) ? cut : S.live(`tx-${key}`) ? S.uid() : `tx-${key}`,
    p = partsOf(base),
    old = base.was || {};
  const extra =
    r.kind === 'move'
      ? list
          .map((m) => m.assetId)
          .filter(
            (a) =>
              a &&
              (d.type === 'buy' || a === `due-${txId}` || a.startsWith(`due-${txId}-`)) &&
              !S.moves().some((m) => m.assetId === a && !mine.has(m.id)),
          )
      : [];
  const { refund, due, flow, ...rest } = old;
  return {
    txId,
    gone: [...mine, fee && fee.id, ...extra].filter(Boolean),
    data: {
      type: 'payment',
      excluded: false,
      ...rest,
      place: p.place,
      item: p.item,
      memo: p.memo,
      tags: p.tags.length ? p.tags : d.type === 'pay' ? asset(list[0].assetId)?.tags || [] : [],
      ...(p.off.length && { off: p.off }),
      amount: sum(list.map((m) => m.amount)) + (fee ? fee.amount : 0),
      date: d.date,
      createdAt: old.createdAt || d.createdAt,
    },
  };
}
// まとめて保存し、元に戻すための関数を返す
export async function swapPut(list) {
  const olds = list.filter((r) => S.live(r.id)).map((r) => ({ id: r.id, kind: S.record(r.id).kind, data: S.record(r.id).data })),
    news = list.filter((r) => !olds.some((o) => o.id === r.id)).map((r) => r.id);
  await S.put(list);
  return () => S.put([...olds, ...news.map((n) => ({ ...S.record(n), updatedAt: undefined, deleted: true }))]);
}
export const dropped = (id) => ({ ...S.record(id), updatedAt: undefined, deleted: true });
// 返済や預け入れなどを開いて、区分を実支出などに変えたときの保存
export const toTx = (over, data) => {
  const p = pieces(over);
  return swapPut([{ id: p.txId, kind: 'tx', data }, ...p.gone.map(dropped)]);
};
// 元の支出を消すときに、一緒に消す記録。ほかの未払いとまとめて払っていれば、手数料は残す
export const dueTrail = (id) =>
  duePays(id).flatMap((m) => {
    const list = m.type === 'pay' ? paysOf(m) : [],
      fee = list.length === 1 && payFee(list);
    return [m.id, fee && fee.id].filter(Boolean);
  });
// 「国民年金（2024年4月〜2024年6月・3件）」のように、まとめて呼ぶ
export function payNames(list) {
  const by = new Map();
  for (const a of list.filter(Boolean)) by.set(a.base, [...(by.get(a.base) || []), a]);
  const names = [...by].map(([n, l]) => {
    const ds = l.map((a) => a.date.slice(0, 7)).sort();
    return l.length === 1 ? assetName(l[0]) : `${n}（${[...new Set([ds[0], ds.at(-1)])].map(mlabel).join('〜')}・${l.length}件）`;
  });
  return names.length > 3 ? `${names.slice(0, 3).join('、')}、ほか${names.length - 3}種類` : names.join('、');
}
// 債券の、買った分ごとの記録（買い足しも含む）。古い順
export const lotsOf = (a) => [a, ...S.moves().filter((m) => m.type === 'more' && m.assetId === a.id)].sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0));
// 債券を買った分ごとに見せるか。最初の時価（か一部の償還）が入るまでと、額面あたりの単価が違うあいだだけ
export const lotsApart = (a, day) => {
  const l = lotsOf(a).filter((x) => x.date <= day);
  if (l.length < 2 || S.moves().some((m) => m.assetId === a.id && m.type !== 'more' && m.date <= day)) return false;
  return !l.every((x) => x.qty && l[0].qty && Math.abs(x.amount * l[0].qty - l[0].amount * x.qty) <= Math.max(x.qty, l[0].qty));
};
export const isMoreBond = (f) => (f.mt || f.type) === 'more' && asset(f.assetId)?.type === 'deposit';
export const FROM = { repay: 'debt', pay: 'due', waive: 'due', back: 'deposit', sell: 'stock' };
// 銘柄ごとの、最後に買った日
const lastBuys = () =>
  S.memo('buys', () => {
    const by = new Map();
    for (const m of S.moves()) if (m.type === 'buy' && m.date > (by.get(m.assetId) || '')) by.set(m.assetId, m.date);
    return by;
  });
// 口座の名前。2023年までに買ったものだけなら「旧NISA」と出す
export const acctLabel = (a) =>
  acctName(a.acct, lastBuys().get(a.id) || (a.opening && a.date));
export const assetName = (a) => (a.type === 'stock' ? `${a.name}（${acctLabel(a)}）` : a.name);
export const balances = () => S.money(today());
export const itemOf = (id) => S.fullMoney(today()).items.get(id);
export const openItems = (type) =>
  type === 'due'
    ? S.txs()
        .filter((t) => t.due && itemOf(t.id)?.left > 0)
        .map((t) => dueOf(t.id))
        .reverse()
    : S.assets().filter(
        (a) => a.type === type && (type === 'stock' ? itemOf(a.id)?.cost > 0 || itemOf(a.id)?.book > 0 : itemOf(a.id)?.left > 0),
      );
// 保存してある支出を開いて、区分を「未払い精算」などに変えているとき、その支出のID
// from.over は、返済などの記録を開いて、別の区分に変えているとき
export const originOf = (f) => {
  const t = f.kind === 'mv' && !f.id && f.from?.kind === 'tx' && f.from;
  return !t
    ? null
    : t.id
      ? { id: t.id, data: S.record(t.id).data, gone: [t.id] }
      : t.over
        ? ((p) => ({ id: p.txId, data: p.data, gone: p.gone }))(pieces(t.over))
        : null;
};
export const swapOf = (f) => originOf(f)?.id || '';
export const leafOf = (tags) => {
  const c = S.describe({ tags });
  return c.subId || c.genreId || c.categoryId;
};
export const catName = (tags) => catNames(S.describe({ tags }));
export const putAll = (list) => S.put(list);
