// 区分と、預けた・貸したお金の種類の名前
import { OLD_FORM } from './legacy.js';

// 預けた・貸したお金の種類。form は記録に入る値で、前からの記録と同じまま変えない。画面に出す名前と区分だけをここで決める
export const FORMS = [
  {
    form: '定期預金',
    name: '定期預金',
    icon: '🏦',
    color: 1,
    out: 'lend',
    outName: '定期預金預け入れ',
    back: 'back',
    backName: '定期預金引き出し',
  },
  { form: '債券', name: '債券', icon: '📜', color: 2, out: 'bond', outName: '債券購入', back: 'bondback', backName: '債券償還' },
  { form: '人に貸したお金', name: '貸付金', icon: '🤝', color: 6, out: 'loan', outName: '貸付', back: 'loanback', backName: '貸付回収' },
];
export const formOf = (form) => FORMS.find((f) => f.form === form || f.name === form) || (form ? OLD_FORM : FORMS[0]);
// 区分から、資産の動きの種類（mt）と form を引く
export const MOVE_OF = Object.fromEntries(
  [...FORMS, OLD_FORM].flatMap((f) => [
    [f.out, { mt: 'lend', form: f.form }],
    [f.back, { mt: 'back', form: f.form }],
  ]),
);
// 実支出の支払い状況。未払いも実支出に数えるので、区分とは段を分ける。未払い精算は実支出が増えないので、返済と同じ区分にする
export const PAID = { paid: '支払済', due: '未払い' };
export const PAY = '未払い精算';
// 前の版の種類も含めた、預けた・貸したお金の種類
export const ALL_FORMS = [...FORMS, OLD_FORM];
// 区分。立替払い（lent）と未払いは支出の印（refund と due）、借入や返済などは資産の動き（mv）として記録する
const OUT = [['pay', PAY], ['repay', '借金返済'], ['lent', '立替払い'], ...ALL_FORMS.map((f) => [f.out, f.outName]), ['buy', '株式購入']];
const IN = [['borrow', '借入'], ...ALL_FORMS.map((f) => [f.back, f.backName]), ['sell', '株式売却']];
const isOld = ([v]) => v === OLD_FORM.out || v === OLD_FORM.back;
// 入力で選ぶもの。はじめは先頭の実支出・実収入。OLDS は、前の版で入れた記録を開いたときにだけ出す
export const SPLIT = {
  tx: [['real', '実支出'], ...OUT.filter((x) => !isOld(x))],
  income: [['real', '実収入'], ...IN.filter((x) => !isOld(x))],
};
export const OLDS = [...OUT, ...IN].filter(isOld);
// 履歴の絞り込みに使う、実支出・実収入のほかの区分。立替払いは、記録に付く refund: 'wait' のまま扱う
const byRecord = (list) => Object.fromEntries(list.map(([v, name]) => [v === 'lent' ? 'wait' : v, name]));
export const SPLITS = { tx: byRecord(OUT), income: byRecord(IN) };
const NAMES = { real: '実支出', ...Object.fromEntries([...OUT, ...IN]), ...SPLITS.tx, ...PAID };
export const splitName = (v) => NAMES[v] || '';
export const isPlain = (v) => v === 'real' || v === 'due';
// 株式の口座。nisa は、2023年までのNISAと、枠を分けずに入れた記録。2024年からのNISAは、枠ごとに分ける
export const ACCT = { nisa: 'NISA', nisaG: 'NISA成長投資枠', nisaT: 'NISAつみたて投資枠', tokutei: '特定口座' };
export const isNisa = (acct) => /^nisa/.test(acct || '');
// 2023年までに買ったものだけなら、旧NISAと分かる
export const acctName = (acct, lastBuy) => (acct === 'nisa' && lastBuy && lastBuy < '2024' ? '旧NISA' : ACCT[acct]);
// CSVに書かれた口座の名前から探す
export const ACCT_WORDS = { ...ACCT, old: '旧NISA', g: '成長投資枠', t: 'つみたて投資枠' };
export const acctOfWord = (k) => ({ old: 'nisa', g: 'nisaG', t: 'nisaT' })[k] || k;

// 現金収支で、実支出のカテゴリと並べて出すもの
export const FLOWS = Object.fromEntries(
  [
    ['x-repay', '借金返済', '💳', 4],
    ...ALL_FORMS.map((f) => [`x-${f.out}`, f.outName, f.icon, f.color]),
    ['x-pay', PAY, '⏳', 5],
    ['x-flow', '実支出に入れない記録', '🔁', 0],
    ['y-borrow', '借入', '💳', 4],
    ...ALL_FORMS.map((f) => [`y-${f.back}`, f.backName, f.icon, f.color]),
    ['y-flow', '実収入に入れない記録', '🔁', 0],
  ].map(([id, name, icon, color]) => [id, { id, name, icon, color, genres: [], kids: [] }]),
);
