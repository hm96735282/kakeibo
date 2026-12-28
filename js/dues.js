// 未払い精算。払った額を、どの未払いに当てるか
import * as L from './lib.js';
import * as M from './money.js';
import * as S from './store.js';
import { dueOf, leafOf, originOf, payFee, paysOf, tagsOf } from './assets.js';
import { FAR, sum, yen } from './lib.js';
import { num, numText } from './moves.js';
import { actions } from './registry.js';
import { drawSheet, form } from './sheet.js';
import { mlabel, toast } from './ui.js';

// 選べる未払い（古い順）と、それぞれの残り。直しているときは、その支払いをする前の残りにする
export function duesOf(f) {
  const from = originOf(f),
    own = new Set(f.id ? paysOf(S.moves().find((m) => m.id === f.id)).map((m) => m.id) : from ? from.gone : []);
  const at = M.run(
    {
      start: S.start(),
      assets: S.assets(),
      moves: S.moves().filter((m) => !own.has(m.id)),
      txs: S.txs().filter((t) => t.due),
      incomes: [],
    },
    FAR,
  ).items;
  return S.txs()
    .filter((t) => t.due && !own.has(t.id) && at.get(t.id)?.left > 0)
    .map((t) => ({ ...dueOf(t.id), left: at.get(t.id).left }))
    .sort((a, b) => (a.date === b.date ? 0 : a.date < b.date ? -1 : 1));
}
// 「ここで作る」未払いのもとにする支出。開いた支出か、選んだ未払いか、直しているときは元の支出
export const dueBase = (f) => {
  const from = originOf(f),
    pick = !from && [...f.sel].find((id) => S.live(id)),
    tags = tagsOf(f),
    own = tags.length && { tags, off: f.off, place: f.place, item: f.item };
  return from
    ? { ...from.data, ...own }
    : own || (f.id && S.moves().find((m) => m.id === f.id)?.was) || (pick && S.record(pick).data) || null;
};
// 選んだ分と、払った額の割り当て
export function payPlan(f, dues = duesOf(f)) {
  const base = dueBase(f),
    rows = [
      ...dues.filter((a) => f.sel.has(a.id)),
      ...f.news.map((k) => ({
        id: `new:${k}`,
        k,
        fresh: true,
        base: base?.item || base?.place || '',
        name: `ここで作る分${L.isDate(f[`day:${k}`]) ? `（${mlabel(f[`day:${k}`].slice(0, 7))}）` : ''}`,
        date: f[`day:${k}`] || '',
        left: num(f[`amt:${k}`]) || 0,
        tags: base?.tags || [],
      })),
    ].sort((a, b) => (a.date === b.date ? 0 : (a.date || FAR) < (b.date || FAR) ? -1 : 1));
  for (const x of rows) x.set = f.manual ? num(f[`to:${x.id}`]) : null;
  const s = M.spread(rows, num(f.expr) ?? 0, f.manual ? num(f.fee) : null);
  rows.forEach((x, i) => {
    x.off = s.offs[i];
  });
  const old = f.id && payFee(paysOf(S.moves().find((m) => m.id === f.id))),
    top = [...rows].sort((a, b) => b.off - a.off)[0],
    from = f.feeFrom && rows.find((x) => leafOf(x.tags) === f.feeFrom);
  return { ...s, rows, left: sum(rows.map((x) => x.left)), old, tags: from ? from.tags : old ? old.tags : top?.tags || [] };
}
export const payError = (p) => {
  const big = p.rows.find((x) => x.off > x.left);
  if (big) return `「${big.name}」に充てる額が、残り（${yen(big.left)}）より多くなっています`;
  if (p.over < 0) return `充てる額と手数料の合計が、払った額より ${yen(-p.over)}多くなっています`;
  return p.over > 0 ? `払った額のうち ${yen(p.over)}が、どの分にも充てられていません。充てる額か手数料を直してください` : '';
};
// はじめに選んでおく分。開いた支出なら、同じカテゴリで額の近いものか、古い順に払った額まで
export function payInit(f) {
  f.sel = new Set();
  f.news = [];
  f.fee = '';
  f.feeFrom = '';
  f.manual = '';
  const from = originOf(f),
    mine = leafOf(tagsOf(f).length ? tagsOf(f) : from?.data.tags || []),
    v = num(f.expr) || 0;
  if (f.id) {
    const list = paysOf(S.moves().find((m) => m.id === f.id)),
      fee = payFee(list);
    list.forEach((m) => f.sel.add(m.assetId));
    f.expr = String(sum(list.map((m) => m.amount)) + (fee?.amount || 0));
    const p = payPlan(f);
    if (p.fee !== (fee?.amount || 0) || p.rows.some((x) => x.off !== list.find((m) => m.assetId === x.id).amount)) {
      f.manual = '1';
      f.fee = numText(fee?.amount || 0);
      list.forEach((m) => {
        f[`to:${m.assetId}`] = numText(m.amount);
      });
    }
  } else if (f.assetId) f.sel.add(f.assetId);
  else if (from || (mine && v)) {
    const list = duesOf(f).filter((a) => a.date <= f.date && leafOf(a.tags) === mine),
      near = [...list].sort((a, b) => Math.abs(v - a.left) - Math.abs(v - b.left))[0];
    if (near && (Math.abs(v - near.left) <= near.left / 10 || v < near.left)) f.sel.add(near.id);
    else fitDues(f, list);
    if (!f.sel.size && from) {
      f.news = ['1'];
      f['amt:1'] = numText(v || '');
      f['day:1'] = '';
    }
  }
  if (!f.id && !from && !f.sel.size) {
    const list = duesOf(f);
    if (list.length === 1) f.sel.add(list[0].id);
  }
  delete f.assetId;
  return f;
}
// 古い順に、払った額に収まる分まで選ぶ
function fitDues(f, list) {
  let v = num(f.expr) || 0;
  f.sel = new Set();
  for (const a of list) {
    if (a.left > v) break;
    v -= a.left;
    f.sel.add(a.id);
  }
}
// 選ぶ欄を、名前ごとにまとめる。件数が多ければ、年ごとにも分ける
export function dueGroups(f, dues) {
  const key = (a) => `${a.base}|${leafOf(a.tags)}`,
    count = new Map();
  dues.forEach((a) => count.set(key(a), (count.get(key(a)) || 0) + 1));
  const by = new Map();
  for (const a of dues) {
    const y = count.get(key(a)) > 12 ? `${a.date.slice(0, 4)}年` : '',
      k = `${key(a)}|${y}`;
    if (!by.has(k)) by.set(k, { name: [a.base, y].filter(Boolean).join(' '), list: [] });
    by.get(k).list.push(a);
  }
  return [...by.values()];
}

Object.assign(actions, {
  'due-all': (d) => {
    const f = form,
      ids = d.ids.split(' '),
      on = !ids.every((i) => f.sel.has(i));
    ids.forEach((i) => f.sel[on ? 'add' : 'delete'](i));
    drawSheet();
  },
  'due-fit': () => {
    const f = form;
    if (!num(f.expr)) return toast('先に、払った額を入れてください');
    fitDues(
      f,
      duesOf(f).filter((a) => a.date <= f.date),
    );
    drawSheet();
    if (!f.sel.size) toast('いちばん古い未払いの残りより、払った額が少なくなっています。払った分を選んでください');
  },
  // 毎月の分を続けて作れるように、2件目からは同じ額と翌月の日付を入れておく
  'due-new': () => {
    const f = form;
    if (!dueBase(f)?.tags?.length) {
      f.catOpen = '1';
      drawSheet();
      return toast('先に、下の「カテゴリ」を選んでください');
    }
    const last = f.news.at(-1),
      k = String(Number(last || 0) + 1),
      day = last && f[`day:${last}`],
      next = L.isDate(day) ? L.addMonths(day.slice(0, 7), 1) : '',
      end = next && L.periodRange(next).end;
    f.news.push(k);
    f[`amt:${k}`] = last ? f[`amt:${last}`] : '';
    f[`day:${k}`] = next
      ? day === L.periodRange(day.slice(0, 7)).end || `${next}-${day.slice(8)}` > end
        ? end
        : `${next}-${day.slice(8)}`
      : '';
    drawSheet();
  },
  'due-cut': (d) => {
    const f = form;
    f.news = f.news.filter((k) => k !== d.k);
    drawSheet();
  },
});
