// 入力画面の開け閉めと保存
import * as S from './store.js';
import { $, sheet, touch } from './dom.js';
import { calcText, fitMemo, notToday } from './fields.js';
import { h } from './html.js';
import { moneyInput, tidyNumber } from './moves.js';
import { actions, sheets, submits } from './registry.js';
import { render, toastUndo } from './screen.js';
import { destDefaults } from './shift.js';
import { autoRefund } from './spend.js';

export let form = null; // { kind, ... }
export function openSheet(f) {
  form = f;
  autoRefund(f);
  drawSheet();
  if (!sheet.open) sheet.showModal();
  // 開いた直後に、ブラウザが先頭の「閉じる」を選んで枠を付けるのを防ぐ
  sheet.tabIndex = -1;
  sheet.focus({ preventScroll: true });
  fitMemo();
  $('.sh-body', sheet).scrollTop = 0;
  if (!touch) $('[autofocus]', sheet)?.focus();
}
export function closeSheet() {
  form = null;
  if (sheet.open) sheet.close();
}
export function drawSheet() {
  const top = $('.sh-body', sheet)?.scrollTop || 0;
  sheet.innerHTML = sheets[form.kind](form);
  fitMemo();
  $('.sh-body', sheet).scrollTop = top;
}
export const shell = (title, body, foot, submit = '保存') =>
  h`<div class="sh-head"><button data-a="close">閉じる</button><h2>${title}</h2>${submit ? h`<button data-a="submit">${submit}</button>` : h`<span></span>`}</div><div class="sh-body">${body}</div>${foot || ''}`;
export const confirmSheet = (title, text, yes, fn) => openSheet({ kind: 'confirm', title, text, yes, fn });
// 入力画面の「保存」。中身は submits にあり、保存できたら true（見ていた場所に戻る）か 'top'（いちばん上に戻る）を返す
async function submit(next) {
  const f = form;
  if (f.kind === 'shift') return actions['shift-do']();
  const done = await submits[f.kind](f, next);
  if (done) {
    closeSheet();
    render(done !== 'top');
  }
}
sheet.addEventListener('cancel', () => {
  form = null;
});
sheet.addEventListener('keydown', (e) => {
  if (
    e.key === 'Enter' &&
    !e.isComposing &&
    e.keyCode !== 229 &&
    e.target.matches('input:not([type=checkbox])') &&
    submits[form?.kind] &&
    !['mid', 'group'].includes(form.kind)
  ) {
    e.preventDefault();
    if (touch) e.target.blur();
    else submit();
  }
});
sheet.addEventListener('input', (e) => {
  const el = e.target,
    k = el.dataset.f;
  if (el.dataset.g) form.genres[el.dataset.g].name = el.value;
  if (!k) return moneyInput(el);
  form[k] = el.type === 'checkbox' ? el.checked : form.kind === 'when' ? Number(el.value) : el.value;
  moneyInput(el);
  if (k === 'memo') fitMemo();
  if (k === 'date') el.closest('.dt')?.classList.toggle('off', !!notToday(form));
  if (k === 'expr') $('#calc').textContent = calcText(form);
  if (k === 'pickCat') form.pickGenre = form.pickSub = '';
  if (k === 'pickGenre') form.pickSub = '';
  if (k === 'by') form.max = 50;
  if (form?.kind === 'shift' && (k === 'toCat' || k === 'toGenre')) destDefaults(form, k);
  if ('redraw' in el.dataset) drawSheet();
});
// 前に使ったお店なら、カテゴリを自動で選ぶ
sheet.addEventListener('change', (e) => {
  if (e.target.matches('.money input')) tidyNumber(e.target);
  if (e.target.dataset.f !== 'place' || form?.kind !== 'tx' || form.id || form.categoryId) return;
  const t = S.txs().find((x) => x.place === e.target.value.trim());
  if (t) {
    form.categoryId = t.categoryId;
    form.genreId = t.genreId;
    form.subId = t.subId;
    autoRefund(form);
    drawSheet();
  }
});

Object.assign(sheets, {
  confirm(f) {
    return h`<div class="sh-body" style="padding-top:calc(env(safe-area-inset-top) + 24px)"><h2 style="font-size:1.1rem">${f.title}</h2><div style="margin-top:10px">${f.text}</div></div><div class="sh-foot"><button class="btn" data-a="close">${f.yes ? 'やめる' : '閉じる'}</button>${f.yes ? h`<button class="btn pri" data-a="confirm-yes">${f.yes}</button>` : ''}</div>`;
  },
});

Object.assign(actions, {
  close: closeSheet,
  submit: (d) => submit(!!d.next),
  'confirm-yes': async () => {
    const fn = form.fn;
    closeSheet();
    await fn();
  },
});

export async function removeAll(ids) {
  closeSheet();
  await S.remove(ids);
  render(true);
  toastUndo('削除しました', () => S.restoreDeleted(ids));
}
