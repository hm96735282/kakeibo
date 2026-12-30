// 入力画面の欄（金額、日付、カテゴリ、お店、メモ、集計タグ）
import * as L from './lib.js';
import * as S from './store.js';
import { isOut } from './assets.js';
import { $, sheet, touch } from './dom.js';
import { h, raw } from './html.js';
import { leaveLoan, toLoan } from './income.js';
import { today, yen } from './lib.js';
import { actions } from './registry.js';
import { drawSheet, form } from './sheet.js';
import { autoRefund } from './spend.js';
import { catIcon, choices, field } from './ui.js';

// メモは改行して何行でも書ける。書いた分だけ欄を広げる
export const memoInput = (v) =>
  h`<textarea data-f="memo" rows="1" placeholder="任意（改行できます）" autocomplete="off">${raw(`\n${h`${v}`}`)}</textarea>`;
export const fitMemo = () => {
  const el = $('textarea[data-f=memo]', sheet);
  if (el) {
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }
};
export function amountBox(f) {
  return h`<div class="amount ${f.pad ? 'on' : ''}"><span>¥</span><input data-f="expr" data-amount value="${f.expr}" placeholder="0" aria-label="金額" autocomplete="off" ${touch ? raw('readonly inputmode="none"') : raw('inputmode="decimal" autofocus')}></div><p class="amount-calc sub num" id="calc">${calcText(f)}</p>`;
}
export const calcText = (f) => {
  const v = L.calc(f.expr);
  return /[+\-*/×÷−xX]/.test(f.expr.replace(/^[-−]/, '')) && v !== null ? `= ${yen(v)}` : '';
};
export const padKeys = () =>
  h`<div class="pad">${[...'789÷456×123−'].map((k) => key(k))}${key('0')}${key('00')}${key('⌫')}${key('+')}<button class="ok" style="grid-column:1/-1" data-a="pad" data-v="ok">金額を決定</button></div>`;
const key = (k) =>
  h`<button data-a="pad" data-v="${k}" class="${'÷×−+'.includes(k) ? 'op' : ''}" aria-label="${k === '⌫' ? '1文字消す' : k}">${k}</button>`;
export function catPicker(f) {
  const cats = (f.kind === 'income' ? S.earns() : S.categories()).filter((c) => !c.hidden || c.id === f.categoryId),
    c = S.catMap().get(f.categoryId),
    subs = S.node(f.genreId)?.kids || [];
  return h`<div class="cats">${cats.map((x) => h`<button data-a="pick-cat" data-id="${x.id}" aria-pressed="${String(x.id === f.categoryId)}">${catIcon(x)}<span>${x.name}</span></button>`)}</div>${c?.genres?.length ? h`<div class="chips">${c.genres.map((g) => h`<button data-a="pick-genre" data-id="${g.id}" aria-pressed="${String(g.id === f.genreId)}">${g.name}</button>`)}</div>` : ''}${subs.length ? h`<div class="chips subs" role="group" aria-label="小カテゴリ">${subs.map((x) => h`<button data-a="pick-sub" data-id="${x.id}" aria-pressed="${String(x.id === f.subId)}">${x.name}</button>`)}</div>` : ''}`;
}
const recent = (k) =>
  [
    ...new Set(
      S.txs()
        .slice(0, 1500)
        .map((t) => t[k])
        .filter(Boolean),
    ),
  ].slice(0, 60);
// 記録に付く集計タグ。カテゴリから付いている分は、はじめから選ばれている
export const catMarks = (f) => S.marksOn([f.categoryId, f.genreId, f.subId]);
const marksNow = (f) => S.effective([f.categoryId, f.genreId, f.subId], f.own, f.off);
const markOn = (f, id) => marksNow(f).includes(id);
// 親のタグが付いているときだけ、その下の個別のタグを並べる
export const markPicker = (f) => {
  const on = marksNow(f),
    gs = S.groups().filter((g) => !g.hidden || on.includes(g.id)),
    chip = (g) => h`<button data-a="mk-toggle" data-id="${g.id}" aria-pressed="${String(on.includes(g.id))}">#${g.name}</button>`;
  const kids = (g) => gs.filter((x) => x.parent === g.id),
    tops = gs.filter((g) => !g.parent);
  return gs.length
    ? h`<div class="field marks"><span>集計タグ</span><div><div class="chips" role="group" aria-label="集計タグ">${tops.map(chip)}</div>${tops.filter((g) => on.includes(g.id) && kids(g).length).map((g) => h`<div class="chips subs" role="group" aria-label="${g.name}の個別のタグ">${kids(g).map(chip)}</div>`)}</div></div>`
    : '';
};
export const goods = (f, where = 'お店') =>
  h`${field(where, h`<input data-f="place" value="${f.place || ''}" list="places" placeholder="任意" autocomplete="off"><datalist id="places">${recent('place').map((p) => h`<option value="${p}">`)}</datalist>`)}${field('品目', h`<input data-f="item" value="${f.item || ''}" list="items" placeholder="任意" autocomplete="off"><datalist id="items">${recent('item').map((p) => h`<option value="${p}">`)}</datalist>`)}`;
// 入力画面の並び（金額、日付のあと）。ふだん触らない集計タグはメモの下、区分はさらに下（いちばん下）に置く
export const common = (f) => h`${catPicker(f)}${goods(f)}`;
export const LEVEL = ['', '大カテゴリ', '中カテゴリ', '小カテゴリ'];
export const KEYS = ['', 'categoryId', 'genreId', 'subId'];
// 新しい入力の最初の日付。直前に入力した記録の日付から始める。保存はしないので、開き直した1回目は今日になる
let lastDate = '';
export const inputDate = () => lastDate || today();
export const entered = (f) => {
  if (!f.id && L.isDate(f.date)) lastDate = f.date;
};
// 新しい入力の日付の欄。今日でないときは色を変え、今日に戻すボタンを出す
export const notToday = (f) => (L.isDate(f.date) && f.date !== today() ? 'off' : '');
export const dateInput = (f, label = '日付') =>
  f.id || f.newId || f.over || (f.kind === 'mv' && (f.from?.id || f.from?.over))
    ? field(label, h`<input type="date" data-f="date" data-live value="${f.date || ''}" required>`)
    : h`<div class="dt ${notToday(f)}">${field(label, h`<input type="date" data-f="date" data-live value="${f.date || ''}" required>`)}<button data-a="date-today">今日に戻す</button></div>`;
// 証券会社との取引かどうかの印。株式は必ず証券会社との取引なので、ほかの記録のうち、あり得るものにだけ出す
const kindIn = (f) => (f.kind === 'mv' ? 'asset' : f.kind);
export const brokerPick = (f) => {
  const may = { mv: f.mt === 'lend' && f.form === '債券', income: f.categoryId === 'n02', tx: f.genreId === 'k16-1' }[f.kind],
    data = f.kind === 'mv' ? f : { ...f, tags: [f.categoryId, f.genreId, f.subId].filter(Boolean) };
  return may || f.broker
    ? h`<div class="field marks"><span>証券会社との取引</span><div class="chips" role="group" aria-label="証券会社との取引">${choices(
        'broker',
        [
          ['1', 'はい'],
          ['', 'いいえ'],
        ],
        S.isBroker(kindIn(f), data) ? '1' : '',
      )}</div></div>`
    : '';
};
export const brokerOf = (f) => (typeof f.broker === 'boolean' ? { broker: f.broker } : {});
export const baseOf = (f, amount) => ({
  type: f.type,
  amount,
  categoryId: f.categoryId,
  genreId: f.genreId || null,
  subId: f.subId || null,
  own: f.own,
  off: f.off.filter((x) => catMarks(f).includes(x)),
  place: f.place.trim(),
  item: f.item.trim(),
  memo: f.memo.trim(),
});

Object.assign(actions, {
  broker: (d) => {
    form.broker = !!d.v;
    drawSheet();
  },
  // 入力シート
  pad: (d) => {
    if (d.v === 'ok') {
      form.pad = false;
      const v = L.calc(form.expr);
      if (v !== null) form.expr = String(v);
      return drawSheet();
    }
    let e = form.expr;
    if (d.v === '⌫') e = e.slice(0, -1);
    else if ('÷×−+'.includes(d.v)) e = e.replace(/[÷×−+]$/, '') + (e || d.v === '−' ? d.v : '');
    else if (e.length < 40) e = (e + d.v).replace(/(^|[÷×−+])0+(?=\d)/g, '$1');
    form.expr = e;
    $('[data-amount]', sheet).value = e;
    $('#calc').textContent = calcText(form);
  },
  'pick-cat': (d) => {
    if (form.kind === 'mv' && !isOut(form)) return form.categoryId !== d.id && leaveLoan(d.id);
    if (form.kind === 'mv' && form.categoryId === d.id) {
      form.categoryId = form.genreId = form.subId = null;
      return drawSheet();
    }
    if (form.categoryId !== d.id) form.genreId = form.subId = null;
    form.categoryId = d.id;
    form.pad = false;
    autoRefund(form);
    drawSheet();
  },
  'pick-genre': (d) => {
    if (form.kind === 'mv' && !isOut(form)) return leaveLoan(form.categoryId, S.isLoan(d.id) ? null : d.id);
    if (form.kind === 'income' && S.isLoan(d.id)) return toLoan();
    form.genreId = form.genreId === d.id ? null : d.id;
    form.subId = null;
    autoRefund(form);
    drawSheet();
  },
  'pick-sub': (d) => {
    form.subId = form.subId === d.id ? null : d.id;
    drawSheet();
  },
  'date-today': () => {
    form.date = today();
    drawSheet();
  },
  // カテゴリ
  'mk-toggle': (d) => {
    const f = form,
      g = S.groups().find((x) => x.id === d.id);
    if (markOn(f, g.id)) {
      const ids = [
          g.id,
          ...S.groups()
            .filter((x) => x.parent === g.id)
            .map((x) => x.id),
        ],
        cat = catMarks(f);
      f.own = f.own.filter((x) => !ids.includes(x));
      f.off = [...new Set([...f.off, ...ids.filter((x) => cat.includes(x))])];
    } else {
      f.off = f.off.filter((x) => x !== g.id && x !== g.parent);
      if (!markOn(f, g.id)) f.own = [...f.own, g.id];
    }
    drawSheet();
  },
});
