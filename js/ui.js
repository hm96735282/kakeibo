// 画面の部品（アイコン、見出し、切り替え、日付の書き方）と、いま見ているところ
import * as L from './lib.js';
import * as S from './store.js';
import { $ } from './dom.js';
import { h } from './html.js';
import { today } from './lib.js';
import { actions } from './registry.js';
import { banner, syncPill } from './transfer.js';

// 年の最初の月。暦年は1月、年度は4月
export const firstMonth = () => (S.setting('yearType', 'calendar') === 'fiscal' ? 4 : 1);
export const yearName = (y) => `${y}年${firstMonth() === 1 ? '' : '度'}`;
export const curPeriod = () => L.periodOf(today());
export const ui = {
  homeSide: 'out', // ホームで収支を表示するときの、カテゴリの表示（in か out）
  refund: '',
  mark: '',
  trendMark: '',
  period: null,
  year: null,
  hist: 'list',
  from: '',
  to: '',
  q: '',
  only: 'tx',
  sort: 'new',
  cat: '',
  day: null,
  an: 'cat',
  span: 'month',
  trend: 'month',
  trendCat: '',
  anCat: null,
  anGenre: null,
  anMark: null,
  limit: 300,
  tidy: { step: 'list', q: '', max: 100, copied: new Set(), view: null, paste: '', plan: null, off: new Set(), pmax: 200, undo: null },
};
const P = {
  home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  plus: 'M12 5v14M5 12h14',
  chart: 'M11 4.5a8 8 0 1 0 8.5 8.5H11zM15 3.5a7 7 0 0 1 5.5 5.5H15z',
  flow: 'M8 20V5M4 9l4-4 4 4M16 4v15M12.5 15l3.5 4 3.5-4',
  gear: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4',
  bank: 'M4 10l8-5 8 5M5 10v8M10 10v8M14 10v8M19 10v8M3.5 19.5h17',
  left: 'M15 5l-7 7 7 7',
  right: 'M9 5l7 7-7 7',
  swap: 'M5 9h13l-4-4M19 15H6l4 4',
  repeat: 'M4 11a7 7 0 0 1 12-4l3 3M19 5v5h-5M20 13a7 7 0 0 1-12 4l-3-3M5 19v-5h5',
  tag: 'M4 4h8l8 8-8 8-8-8zM8 8h.01',
  phone: 'M7 3h10v18H7zM11 18h2',
  save: 'M4 12a8 8 0 1 0 3-6.2L4 8M4 3v5h5',
  cal: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
};
export const icon = (n) => h`<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${P[n]}"/></svg>`;
export const color = (c) => `var(--c${c?.color ?? 0})`;
export const catIcon = (c) => h`<span class="ico" style="--c:${color(c)}">${c?.icon || '❔'}</span>`;
let toastT;
export function toast(msg, action) {
  const t = $('#toast');
  t.innerHTML = h`<span>${msg}</span>${action && h`<button data-a="toast-act">${action.label}</button>`}`;
  toast.fn = action?.fn;
  // 開いている入力画面より手前に出す
  if (t.showPopover) {
    if (t.matches(':popover-open')) t.hidePopover();
    t.showPopover();
  }
  t.classList.add('on');
  clearTimeout(toastT);
  toastT = setTimeout(() => t.classList.remove('on'), action ? 6000 : 3000);
}
export const mlabel = (ym) => {
  const [y, m] = ym.split('-');
  return `${y}年${Number(m)}月`;
};
export const dlabel = (d) => `${Number(d.slice(5, 7))}月${Number(d.slice(8))}日（${'日月火水木金土'[L.weekday(d)]}）`;
export const fulldate = (d) => `${d.slice(0, 4) !== today().slice(0, 4) ? `${d.slice(0, 4)}年` : ''}${dlabel(d)}`; // 今年以外は年も付ける
export const dateText = (d, how) => (how === 'year' ? `${d.slice(0, 4)}年${dlabel(d)}` : fulldate(d)); // いろいろな年が混ざる一覧では、今年にも年を付ける
export const when = (ms) =>
  ms ? new Date(ms).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'まだありません';
export const head = (title, back) =>
  h`<div class="head"><div class="left">${back && h`<a class="back" href="#/${back}" aria-label="戻る">${icon('left')}</a>`}<h1>${title}</h1></div><div class="right">${syncPill()}${!back && title !== '設定' ? h`<a class="gear" href="#/settings" aria-label="設定">${icon('gear')}</a>` : ''}</div></div>${banner()}`;
export const periodNav = () =>
  h`<div class="period"><button data-a="period" data-n="-1" aria-label="前の月">${icon('left')}</button><button class="lab" data-a="when" data-v="month" aria-label="${mlabel(ui.period)}。月を選ぶ">${mlabel(ui.period)}<i>▾</i></button><button data-a="period" data-n="1" aria-label="次の月">${icon('right')}</button></div>`;
export const yearNav = () =>
  h`<div class="period"><button data-a="year" data-n="-1" aria-label="前の年">${icon('left')}</button><button class="lab" data-a="when" data-v="year" aria-label="${yearName(ui.year)}。年を選ぶ">${yearName(ui.year)}<i>▾</i>${firstMonth() === 1 ? '' : h`<small>${ui.year}年4月〜${ui.year + 1}年3月</small>`}</button><button data-a="year" data-n="1" aria-label="次の年">${icon('right')}</button></div>`;
// 1つだけ選ぶボタンの並び。opts: [[値, 文字]]、data: ボタンに付ける、値以外の印
export const choices = (action, opts, cur, data = {}) =>
  opts.map(
    ([v, l]) =>
      h`<button data-a="${action}"${Object.entries(data).map(([k, x]) => h` data-${k}="${x}"`)} data-v="${v}" aria-pressed="${String(v === cur)}">${l}</button>`,
  );
export const seg = (key, cur, opts) => h`<div class="seg" role="group">${choices('set', opts, cur, { k: key })}</div>`;
export const groupName = (id) => S.groups().find((g) => g.id === id)?.name || '';
export const notice = (ic, title, text, buttons) =>
  h`<div class="row notice"><span class="ico plain">${ic}</span><span class="mid"><span class="t">${title}</span>${text && h`<span class="s">${text}</span>`}</span><span class="acts">${buttons}</span></div>`;
export const nbtn = (label, a, cls = '', attrs = '') => h`<button class="btn sm ${cls}" data-a="${a}" ${attrs}>${label}</button>`;
export const spanNav = () =>
  h`${seg('span', ui.span, [
    ['month', '月ごと'],
    ['year', '年ごと'],
  ])}${ui.span === 'year' ? yearNav() : periodNav()}`;
export const field = (label, inner) => h`<label class="field"><span>${label}</span>${inner}</label>`;
export const option = (v, l, cur) => h`<option value="${v}" ${v === cur && 'selected'}>${l}</option>`;
export const md = (d) => `${Number(d.slice(5, 7))}月${Number(d.slice(8))}日`;
export const ymd = (d) => `${d.slice(0, 4)}年${md(d)}`;
export const textLine = (t, v, s = '', cls = '') =>
  h`<div class="row ${cls}"><span class="mid"><span class="t wrap">${t}</span>${s && h`<span class="s wrap">${s}</span>`}</span><span class="amt num">${v}</span></div>`;
export const note = (t) => h`<p class="sub" style="margin-top:14px">${t}</p>`;

Object.assign(actions, {
  'toast-act': () => {
    $('#toast').classList.remove('on');
    toast.fn?.();
  },
});
// 記録に付いたカテゴリの名前の並びと、「食費 › 昼食」のような1つの文字
export const catPath = (t) => [t.categoryId, t.genreId, t.subId].map((id) => id && S.node(id)?.name).filter(Boolean);
export const catNames = (t) => catPath(t).join(' › ') || '未分類';
