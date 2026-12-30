// 区分（実支出、借金返済、立替払いなど）の名前と、選ぶ欄
import * as S from './store.js';
import { duePays, isMoreBond, isOut, swapOf } from './assets.js';
import { $, sheet, touch } from './dom.js';
import { h } from './html.js';
import { incomeForm, toLoan } from './income.js';
import { blank, keepText, keepTx, overForm } from './moves.js';
import { MOVE_OF, OLDS, PAID, PAY, SPLIT, SPLITS, formOf, isPlain } from './names.js';
import { actions } from './registry.js';
import { entries } from './rows.js';
import { drawSheet, form, openSheet } from './sheet.js';
import { blankTx } from './spend.js';
import { choices, note, toast } from './ui.js';
import { priced } from './values.js';

// 絞り込みの選択肢。前の「そのほか」は、その記録があるときだけ出し、件数を添える
export const splitList = (side) =>
  Object.entries(SPLITS[side])
    .map(([v, l]) => {
      const n = v.startsWith('old') ? entries().filter((e) => e.split === v).length : -1;
      return [v, n < 0 ? l : `${l}（${n}件）`, n];
    })
    .filter(([, , n]) => n);
export const kindSeg = (cur) =>
  h`<div class="seg" role="group" style="margin-top:4px">${choices(
    'kind',
    [
      ['tx', '支出'],
      ['income', '収入'],
    ],
    cur,
  )}</div>`;
export const formSide = (f) => (f.kind === 'mv' ? (!isMoreBond(f) && ['borrow', 'more', 'back', 'sell'].includes(f.mt) ? 'income' : 'tx') : f.kind);
export const splitOf = (f) =>
  f.kind === 'mv'
    ? f.mt === 'lend'
      ? formOf(f.form).out
      : f.mt === 'back'
        ? formOf(f.form).back
        : f.mt
    : f.refund
      ? 'lent'
      : f.flow
        ? 'flow'
        : f.due
          ? 'due'
          : 'real';
const SPLIT_NOTE = {
  lent: '会社などからあとで戻る支出です。戻ったときの記録はいりません。',
  due: `支払いの猶予など、まだ払っていない支出です。預金・現金は減らさず、「資産」の負債に残します。実支出には、この日付の月に数えます。払ったら、区分「${PAY}」で記録します。`,
};
export function splitPick(f) {
  const side = formSide(f),
    cur = splitOf(f),
    saved = f.newId || (f.id && ((f.kind !== 'tx' && !isOut(f)) || f.incomeId)),
    own = ['real', 'lent', 'due'];
  // 保存済みの支出も、返済や未払い精算などに変えられる（swapOf）。繰り返しやリマインドから開いたもの、給与に結び付いた税金、保存済みの収入は、記録の形が同じものどうしでだけ変えられる。「入れない」は、以前の画面で印を付けた記録にだけ出す
  const list = [
    ...SPLIT[side].filter(([v]) => !saved || own.includes(v)),
    ...OLDS.filter(([v]) => v === cur),
    ...(f.flow || f.wasFlow ? [['flow', side === 'income' ? '実収入に入れない' : '実支出に入れない']] : []),
  ];
  return list.length > 1
    ? h`<div class="field marks split-pick"><span>区分</span><div class="chips" role="group" aria-label="区分">${list.map(([v, l]) => h`<button data-a="split" data-v="${v}" aria-pressed="${String(v === cur || (v === 'real' && side === 'tx' && isPlain(cur)))}">${l}</button>`)}${!saved && !f.id && !f.over && !swapOf(f) && S.assets().some(priced) ? h`<button data-a="values">時価 ›</button>` : ''}</div></div>${side === 'tx' && isPlain(cur) ? h`<div class="field marks paid-pick"><span>支払い状況</span><div class="chips" role="group" aria-label="支払い状況">${Object.entries(PAID).map(([v, l]) => h`<button data-a="split" data-v="${v}" aria-pressed="${String(v === cur || (v === 'paid' && cur === 'real'))}">${l}</button>`)}</div></div>` : ''}${f.kind === 'tx' && SPLIT_NOTE[cur] ? note(SPLIT_NOTE[cur]) : ''}`
    : '';
}

Object.assign(actions, {
  kind: (d) => {
    const k = keepText();
    openSheet(d.v === 'tx' ? blankTx({ ...k, pad: touch && !k.expr }) : incomeForm(k));
  },
  // 区分を変えても、入れた金額・日付と、元の画面で選んだカテゴリなどは残す
  // 保存してある記録も、どの区分からでも変えられる
  split: (d) => {
    const f = form,
      v = d.v === 'paid' ? 'real' : d.v,
      side = formSide(f),
      cur = splitOf(f),
      mark = { refund: v === 'lent' ? 'wait' : '', due: v === 'due', flow: v === 'flow', refundSet: true, refundAuto: false };
    if (v === cur || (d.v === 'real' && side === 'tx' && isPlain(cur))) return;
    if (v === 'borrow' && f.kind === 'income' && S.loanNode()?.path[0] === f.categoryId) return toLoan();
    const to = MOVE_OF[v];
    if (f.kind === 'mv' && f.mt === 'lend' && to?.mt === 'lend') {
      f.form = to.form;
      return drawSheet();
    } // 種類を変えるだけなので、記録は同じまま
    if (f.id && f.kind === 'mv' && f.mt === 'lend' && S.moves().some((m) => m.assetId === f.id))
      return toast('引き出しなどの記録があるので、変えられません。先にそちらを削除してください');
    const from = f.kind !== 'mv' ? f : f.id ? overForm(f) : f.from,
      k = side === 'tx' ? keepTx() : keepText();
    mark.wasFlow = !!(from?.flow || from?.wasFlow);
    if (!['real', 'lent', 'due', 'flow'].includes(v)) {
      const t = from?.kind === 'tx' && (from.id || from.over) ? from : null;
      if (t?.id && duePays(t.id).length) return toast('この未払いには支払いの記録があるので、変えられません');
      if (t?.over && t.mt === (to?.mt || v)) {
        actions[to ? 'asset-edit' : 'move-edit']({ id: t.over });
        Object.assign(form, k, to && { form: to.form });
        return drawSheet();
      }
      openSheet(
        blank(to?.mt || v, {
          ...k,
          from,
          ...(to && { form: to.form }),
          ...(side === 'tx' && { name: k.item || k.place || '' }),
          ...(t && { pad: false }),
          ...(v === 'borrow' && { lender: from?.payer || '' }),
        }),
      );
      return;
    }
    if (f.kind !== 'mv') {
      Object.assign(f, mark, { pad: false });
      drawSheet();
      // 区分はいちばん下にあるので、その下に出る説明が隠れないようにする
      return $('.split-pick ~ .sub', sheet)?.scrollIntoView({ block: 'nearest' });
    }
    openSheet({
      ...(from || (side === 'tx' ? blankTx() : incomeForm())),
      ...k,
      ...(side === 'tx' && mark),
      pad: touch && !f.expr && !from?.id && !from?.over,
    });
  },
});
