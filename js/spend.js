// 支出の入力
import * as L from './lib.js';
import * as S from './store.js';
import { duePays, dueTrail, toTx } from './assets.js';
import { touch } from './dom.js';
import { amountBox, baseOf, brokerOf, brokerPick, common, dateInput, entered, inputDate, markPicker, memoInput, padKeys } from './fields.js';
import { onlyIn } from './history.js';
import { h } from './html.js';
import { kindSeg, splitPick } from './kinds.js';
import { yen } from './lib.js';
import { PAID, splitName } from './names.js';
import { actions, sheets, submits } from './registry.js';
import { render, toastUndo } from './screen.js';
import { closeSheet, confirmSheet, drawSheet, form, openSheet, removeAll, shell } from './sheet.js';
import { refundByDefault } from './tags.js';
import { choices, field, firstMonth, toast, ui } from './ui.js';

// 税金や社会保険料の還付は、支出のマイナスとして記録する。金額の前に−を付けるだけ
const minus = (f) => /^[-−]/.test(f.expr) && (L.calc(f.expr) ?? -1) < 0;
const taxBack = (f) =>
  f.categoryId === 'k16'
    ? h`<div class="field marks"><span>払った・還付</span><div class="chips" role="group" aria-label="払った・還付">${choices(
        'tax-back',
        [
          ['', '払った'],
          ['1', '還付（戻ってきた）'],
        ],
        minus(f) ? '1' : '',
      )}</div></div>`
    : '';
export const blankTx = (o = {}) => ({
  kind: 'tx',
  type: 'payment',
  expr: '',
  date: inputDate(),
  categoryId: null,
  genreId: null,
  subId: null,
  own: [],
  off: [],
  place: '',
  item: '',
  memo: '',
  excluded: false,
  refund: '',
  pad: touch,
  ...o,
});
// 出張の交通費・宿泊費・参加費は、新しく付けるときだけ、はじめから「立替払い」にする。区分を手で変えたあとは触らない
export function autoRefund(f) {
  if (f.kind !== 'tx' || f.id || f.refundSet) return;
  if (refundByDefault(f)) {
    if (!f.refund) {
      f.refund = 'wait';
      f.refundAuto = true;
    }
  } else if (f.refundAuto) {
    f.refund = '';
    f.refundAuto = false;
  }
}
export const toForm = (kind, o) => ({ place: '', item: '', memo: '', ...o, kind, expr: String(o.amount ?? ''), pad: false });

Object.assign(sheets, {
  tx(f) {
    return shell(
      f.title || (f.id || f.over ? '記録を編集' : '入力'),
      h`${f.id || f.newId || f.over ? '' : kindSeg('tx')}${amountBox(f)}${dateInput(f)}${common(f)}${field('メモ', memoInput(f.memo))}
      ${taxBack(f)}${brokerPick(f)}${markPicker(f)}${splitPick(f)}`,
      f.pad
        ? padKeys()
        : h`<div class="sh-foot">${f.id ? h`<button class="btn danger" data-a="del-tx">削除</button><button class="btn" data-a="dup-tx">複製</button>` : f.newId || f.over ? '' : h`<button class="btn" data-a="submit" data-next="1">保存して続ける</button>`}<button class="btn pri" data-a="submit">保存</button></div>`,
    );
  },
});

Object.assign(submits, {
  async tx(f, next) {
    const amount = L.calc(f.expr);
    if (amount === null) return toast(f.expr ? '金額の式を読み取れません' : '金額を入力してください');
    if (!f.categoryId) return toast('カテゴリを選んでください');
    const base = baseOf(f, amount);
    if (!L.isDate(f.date)) return toast('日付を入力してください');
    const paid = f.id ? duePays(f.id) : [],
      due = f.due && !f.refund && !f.flow;
    if (due && amount <= 0) return toast('「未払い」の支出は、0より大きい金額にしてください');
    if (paid.length && !due)
      return toast(
        '未払い精算の記録があるので、支払い状況は「未払い」のままにしてください。変えるときは、先に履歴からその記録を削除します',
      );
    if (paid.length && amount < paid.reduce((n, m) => n + m.amount, 0)) return toast('すでに払った額より少なくはできません');
    if (paid.some((m) => m.date < f.date)) return toast('支払いの記録より後の日付にはできません');
    const save = async (o) => {
      if (!f.over) return S.save('tx', o);
      const { id, ...data } = o;
      f.undo = await toTx(f.over, data);
    };
    await save({
      ...base,
      id: f.id || f.newId,
      date: f.date,
      excluded: !!f.excluded,
      ...(f.refund ? { refund: f.refund } : f.flow ? { flow: true } : f.due && { due: true }),
      createdAt: f.createdAt || Date.now(),
      ...brokerOf(f),
      ...(f.recurringId && { recurringId: f.recurringId }),
      ...(f.incomeId && { incomeId: f.incomeId }),
      ...(f.importId && { importId: f.importId }),
      ...(f.ref && { ref: f.ref }), // CSVの記録ID
    });
    if (f.over) {
      closeSheet();
      render(true);
      toastUndo(`「${f.refund ? splitName('lent') : due ? PAID.due : '実支出'}」に変えました`, f.undo);
      return;
    }
    entered(f);
    if (!f.id && !f.newId) {
      ui.period = L.periodOf(f.date);
      ui.year = L.yearOf(ui.period, firstMonth());
    }
    toast(`${yen(amount)}を${f.id ? '更新' : '記録'}しました`);
    if (next) {
      openSheet(blankTx({ date: f.date, place: f.place, categoryId: f.categoryId }));
      render();
      return;
    }
    return f.id || f.newId ? true : 'top';
  },
});

Object.assign(actions, {
  'tax-back': (d) => {
    const v = L.calc(form.expr),
      on = !!d.v;
    form.expr = v === null ? (on ? '−' : '') : String(on ? -Math.abs(v) : Math.abs(v));
    if (on && !form.item) form.item = '還付';
    else if (!on && form.item === '還付') form.item = '';
    drawSheet();
  },
  add: (d) => {
    openSheet(blankTx({ ...(d.d && { date: d.d }) }));
    if (d.d && onlyIn()) actions.kind({ v: 'income' });
  },
  edit: (d) => {
    const t = S.txs().find((x) => x.id === d.id);
    if (t) openSheet(toForm('tx', t));
  },
  'del-tx': () => {
    const pays = duePays(form.id),
      ids = [form.id, ...dueTrail(form.id)];
    const go = () => removeAll(ids);
    if (pays.length)
      confirmSheet(
        'この支出を削除しますか？',
        `この支出の支払いなどの記録${pays.length}件と、その手数料も消えます。ほかの未払いとまとめて払っていたときは、ほかの分と手数料は残ります。`,
        '削除する',
        go,
      );
    else return go();
  },
  'dup-tx': () => {
    const { id, createdAt, recurringId, importId, incomeId, ref, refundSet, ...o } = form;
    openSheet({ ...o, refundSet: !!o.refund, date: inputDate() });
    toast('複製しました。内容を確認して保存してください');
  },
});
