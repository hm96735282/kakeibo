// 見方（現金収支・実収支）と、数えるもの・数えないもの
import * as L from './lib.js';
import * as S from './store.js';
import { h } from './html.js';
import { FLOWS } from './names.js';
import { actions } from './registry.js';
import { entries, entryName } from './rows.js';
import { render } from './screen.js';
import { choices, ui } from './ui.js';

// 見方は2つ。どの画面でも同じものを使う
//   現金収支（cash）: 預金・現金が動いた分。返済、預け入れなども支出に数え、未払いは数えない
//   実収支（net）: 実収入と実支出。未払いも数え、返済などは数えない
// 立替払いは、設定（lentCash）で、実支出として数えるか、行われなかったものとして数えないかを選ぶ。初めは数えない。どちらの見方でも同じ
export const cashView = () => (ui.basis || 'cash') === 'cash';
export const lentIn = () => S.setting('lentCash') === true;
export const counts = (t) =>
  t.inc
    ? true
    : t.entry
      ? cashView() && t.side === 'tx'
      : !t.excluded && !t.hide && (!t.refund || lentIn()) && (cashView() ? !t.due : !t.flow);
const counted = (tx) => tx.filter(counts).map((t) => (t.entry ? { ...t, excluded: false } : t));
export const spent = (tx) => L.spent(counted(tx));
export const groupSum = (tx, key) => L.groupSum(counted(tx), key);
// ホームに出すもの。収入（in）、支出（out）、収支（pl。初めの設定）
export const homeShow = () => (['in', 'out'].includes(S.setting('home')) ? S.setting('home') : 'pl');
export const inName = () => (cashView() ? '収入' : '実収入');
export const outName = () => (cashView() ? '支出' : '実支出');
const flowId = (t) => (t.entry ? `x-${t.split}` : 'x-flow');
export const catOf = (id) => S.catMap().get(id) || FLOWS[id];
// カテゴリごとの集計に使う支出。現金収支では、返済などを、カテゴリとは別のものとして足す
export const flows = (tx, r) => {
  if (!cashView()) return tx;
  const es = entries().filter((e) => e.side === 'tx' && !unseen(e));
  return [
    ...tx.map((t) => (t.flow ? { ...t, orig: t, categoryId: flowId(t), genreId: null, subId: null } : t)),
    ...(r ? L.inRange(es, r) : es).map((e) => ({ ...e, orig: e, categoryId: flowId(e), genreId: null, subId: null, marks: [] })),
  ];
};
// 分析に使う収入。引き出しは、利息の分だけを実収入のカテゴリに入れる。現金収支では、借入なども別に足す
// 設定で数えないもの（含めない仕送りや証券会社との取引と、返金前提の立替払い）。履歴と設定のほかの画面には、記録も説明も出さず、最初からなかったものとして見せる
export const unseen = (t) => !!t.hide || (!!t.refund && !lentIn());
export const seenAssets = () => S.assets().filter((a) => !a.hide);
export const seenIncomes = () => S.incomes().filter((t) => !unseen(t));
export const earnings = () =>
  entries().flatMap((e) => {
    const one = (o) => ({
        ...e,
        genreId: null,
        subId: null,
        marks: [],
        place: e.payer || (e.entry === 'income' ? '' : entryName(e)),
        ...o,
        orig: e,
        entry: null,
        inc: true,
        excluded: false,
      }),
      cash = cashView();
    if (unseen(e)) return [];
    if (e.entry === 'income')
      return !e.flow
        ? [one({ categoryId: e.categoryId, genreId: e.genreId, subId: e.subId })]
        : cash
          ? [one({ categoryId: 'y-flow' })]
          : [];
    if (e.side !== 'income') return [];
    if (e.moved === undefined) return cash ? [one({ categoryId: 'y-borrow' })] : [];
    return [
      ...(e.amount !== e.moved ? [one({ ...S.interestIn(), amount: e.amount - e.moved })] : []),
      ...(cash ? [one({ categoryId: `y-${e.split}`, amount: e.moved })] : []),
    ];
  });
// 見方の切り替え。いまどちらで見ているかが、いつも分かるように、どの画面でも上に出す
// word は、ホームで収入か支出だけを表示するときの名前（現金支出・実支出など）
export const viewSeg = (word = '収支') =>
  h`<div class="seg view-seg" role="group" aria-label="見方">${choices(
    'basis',
    [
      ['cash', `現金${word}`],
      ['net', `実${word}`],
    ],
    ui.basis || 'cash',
  )}</div>`;
const BASIS = {
  cash: '借入、借金返済、定期預金の出し入れなども数えます。未払いは、払うまで数えません。',
  net: '実収入と実支出に、株式の値動きなどを足したものです。未払いも数え、借入や返済などは数えません。',
  plain: '実収入と実支出です。未払いも数え、借入や返済などは数えません。',
};
// 見方の説明。証券会社との取引を含めないときは、株式に触れない
export const basisNote = (basis) => BASIS[basis === 'net' && S.brokerOut() ? 'plain' : basis];

Object.assign(actions, {
  basis: (d) => {
    ui.basis = d.v;
    render(true);
  },
});
