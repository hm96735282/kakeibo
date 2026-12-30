// 収入の入力
import * as L from './lib.js';
import * as S from './store.js';
import { openItems, putAll } from './assets.js';
import { touch } from './dom.js';
import { amountBox, brokerOf, brokerPick, catPicker, entered, inputDate, memoInput, padKeys } from './fields.js';
import { h } from './html.js';
import { kindSeg, splitPick } from './kinds.js';
import { sum, yen } from './lib.js';
import { blank, dateField, keepText, num } from './moves.js';
import { actions, sheets, submits } from './registry.js';
import { okMoney, stop } from './savemoves.js';
import { render } from './screen.js';
import { confirmSheet, form, openSheet, removeAll, shell } from './sheet.js';
import { earnKind } from './tags.js';
import { field, note, toast, ui } from './ui.js';

// これまでに入れた支払元（payer）や名目（about）。新しく入れた順。名目は、同じ支払元・同じカテゴリの収入を区別するための、自由な文字
const recent = (key, max) =>
  [
    ...new Set(
      [...S.incomes()]
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0))
        .map((t) => t[key])
        .filter(Boolean),
    ),
  ].slice(0, max);
const INC_NOTE = {
  salary: '税金や社会保険料が引かれる前の、総支給額を入れます。引かれた分は「支出」に記録します。',
  dividend: '税金が引かれる前の額を入れます。引かれた税金は「支出」に記録します。',
  benefit: '税金の還付は、「支出」の「税金・社会保険料」で「還付」を選んで記録します。',
  interest: '普通預金の利息などを入れます。定期預金の利息は、「定期預金引き出し」を記録すると自動で分かれます。',
};
INC_NOTE.bonus = INC_NOTE.salary;
const kindOf = (f) => earnKind([f.categoryId, f.genreId, f.subId].filter(Boolean));
export const incomeForm = (o = {}) => ({
  kind: 'income',
  ...(S.node('n01-1') ? { categoryId: S.node('n01-1').path[0], genreId: S.node('n01-1').path[1] || null } : {}),
  subId: null,
  expr: '',
  date: inputDate(),
  memo: '',
  pad: touch && !o.expr,
  ...o,
});
// 「奨学金 › 貸与型」を選んだら、借入の入力に変える。同じ借入元の奨学金がもうあれば、そこへの追加にする
export function toLoan() {
  const f = form;
  if (f.id) return toast('保存した収入は、借入に変えられません。削除して、入力し直してください');
  const { path } = S.loanNode(),
    lender = (f.payer || '').trim(),
    olds = openItems('debt').filter((a) => a.loan),
    to = lender ? olds.find((a) => L.nameKey(a.lender || a.name) === L.nameKey(lender)) : olds.at(-1);
  openSheet(
    blank('borrow', {
      ...keepText(),
      from: { ...f },
      loan: '1',
      lender,
      to: to?.id || '',
      categoryId: path[0],
      genreId: path[1],
      pad: false,
    }),
  );
}
export function leaveLoan(categoryId, genreId = null) {
  const f = form;
  openSheet({
    ...(f.from || incomeForm()),
    ...keepText(),
    categoryId,
    genreId,
    subId: null,
    pad: false,
    payer: f.from?.payer || (f.lender || '').trim(),
  });
}

Object.assign(sheets, {
  income(f) {
    return shell(
      f.id ? '収入を編集' : '入力',
      h`${f.id ? '' : kindSeg('income')}${amountBox(f)}${dateField(f)}${catPicker(f)}
        ${field('支払元', h`<input data-f="payer" value="${f.payer || ''}" list="payers" placeholder="任意。例: 勤務先の名前" autocomplete="off"><datalist id="payers">${recent('payer', 30).map((v) => h`<option value="${v}">`)}</datalist>`)}
        ${field('名目', h`<input data-f="about" value="${f.about || ''}" list="abouts" placeholder="任意。例: 出張手当" autocomplete="off"><datalist id="abouts">${recent('about', 50).map((v) => h`<option value="${v}">`)}</datalist>`)}
        ${field('メモ', memoInput(f.memo || ''))}${INC_NOTE[kindOf(f)] ? note(INC_NOTE[kindOf(f)]) : ''}${f.est ? note(`この金額は、通帳の手取り ${yen(f.net)}から逆算したものです。給与明細で総支給額が分かったら、金額と、同じ日の所得税の支出を直してください。`) : f.given ? note(`通帳の手取り ${yen(f.net)}に対して、総額を入力したものです。所得税や年末調整の還付は、同じ日の支出にあります。`) : ''}${brokerPick(f)}${splitPick(f)}`,
      f.pad
        ? padKeys()
        : h`<div class="sh-foot">${f.id ? h`<button class="btn danger" data-a="inc-del">削除</button>` : h`<button class="btn" data-a="submit" data-next="1">保存して続ける</button>`}<button class="btn pri" data-a="submit">保存</button></div>`,
    );
  },
});

Object.assign(submits, {
  async income(f, next) {
    if (!okMoney(f.expr)) return false;
    if (!L.isDate(f.date)) return stop('日付を入力してください');
    const id = f.id || S.uid(),
      amount = num(f.expr),
      payer = (f.payer || '').trim(),
      about = (f.about || '').trim(),
      was = f.id && S.record(f.id).data;
    if (!f.categoryId) return stop('カテゴリを選んでください');
    if (!f.genreId && S.loanNode()?.path[0] === f.categoryId) return stop('給付型か貸与型かを選んでください');
    const { payer: _, about: ___, flow: __, est, given, ...rest } = was || {},
      list = [
        {
          id,
          kind: 'income',
          data: {
            ...rest,
            tags: [f.categoryId, f.genreId, f.subId, ...(f.own || [])].filter(Boolean),
            amount,
            date: f.date,
            memo: (f.memo || '').trim(),
            createdAt: was?.createdAt || Date.now(),
            ...brokerOf(f),
            ...(payer && { payer }),
            ...(about && { about }),
            ...(est && was.amount === amount && { est }),
            ...(given && was.amount === amount && { given }),
            ...(f.flow && { flow: true }),
          },
        },
      ];
    // 以前の画面で一緒に記録した税金などは、そのまま残す。日付だけは収入に合わせる
    if (was && was.date !== f.date)
      for (const t of S.deductions(id))
        if (t.date === was.date) list.push({ id: t.id, kind: 'tx', data: { ...S.record(t.id).data, date: f.date } });
    await putAll(list);
    if (!f.id) ui.period = L.periodOf(f.date);
    toast(`収入 ${yen(amount)}を${f.id ? '更新' : '記録'}しました`);
    entered(f);
    if (!next) return true;
    f.expr = f.memo = '';
    actions.kind({ v: 'income' });
    render(true);
  },
});

Object.assign(actions, {
  'income-edit': (d) => {
    const t = S.incomes().find((i) => i.id === d.id);
    if (!t) return;
    const { hide, flow, ...o } = t;
    if (S.record(t.id).data.flow) o.flow = true;
    openSheet({ kind: 'income', ...o, expr: String(t.amount) });
  },
  'inc-del': () => {
    const f = form,
      cuts = S.deductions(f.id),
      ids = [f.id, ...cuts.map((t) => t.id)];
    const go = () => removeAll(ids);
    if (cuts.length)
      confirmSheet(
        'この収入を削除しますか？',
        `一緒に記録した税金や社会保険料の支出${cuts.length}件（${yen(sum(cuts.map((t) => t.amount)))}）も消えます。`,
        '削除する',
        go,
      );
    else return go();
  },
});
