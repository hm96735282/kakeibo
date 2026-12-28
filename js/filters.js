// 絞り込みの欄。履歴と分析で使う
import * as L from './lib.js';
import * as S from './store.js';
import { isIn, sideCats } from './analysis.js';
import { seenIncomes } from './basis.js';
import { $ } from './dom.js';
import { LEVEL } from './fields.js';
import { onlyIn } from './history.js';
import { h } from './html.js';
import { PAID, SPLITS } from './names.js';
import { changed } from './registry.js';
import { render } from './screen.js';
import { groupName, option, ui } from './ui.js';

// 収入を支払元と名目で絞り込む。選んだ値は「=」の後ろに持ち、「=」だけなら記入のない収入を指す
const fits = (v, f) => !f || (v || '') === f.slice(1);
export const incFit = (t, payer, about) => fits(t.payer, payer) && fits(t.about, about);
export const BLANK = { payer: '支払元の記入なし', about: '名目なし' };
export function incFilters(payer, about) {
  const all = payer === 'anPayer' ? seenIncomes() : S.incomes();
  if (!all.length) return '';
  const sel = (key, name, list, k) => {
    const by = L.groupSum(list, (t) => t[k] || '')
      .map((g) => [g.key, g.count])
      .sort((a, b) => !a[0] - !b[0] || b[1] - a[1]);
    if (ui[key] && !by.some(([v]) => `=${v}` === ui[key])) by.push([ui[key].slice(1), 0]);
    return h`<select data-i="inc" data-key="${key}" aria-label="${name}で絞り込む">${option('', `${name}: 指定なし`, ui[key] || '')}${by.map(([v, n]) => option(`=${v}`, `${v || BLANK[k]}（${n}件）`, ui[key] || ''))}</select>`;
  };
  return h`${sel(payer, '支払元', all, 'payer')}${sel(
    about,
    '名目',
    all.filter((t) => fits(t.payer, ui[payer])),
    'about',
  )}`;
}
// カテゴリを大・中・小の順に選ぶ欄と、集計タグの欄。履歴の絞り込みと、分析の推移で使う。
// 履歴で支出も収入も出しているときは、大カテゴリを2つに分けて並べる。選ぶと、支出か収入のほうへ切り替わる（checkFilters）
// key は選んだいちばん下のカテゴリのIDを入れる ui の項目、mark は集計タグの項目
export function catFilters(key, mark) {
  const path = S.node(ui[key])?.path || [],
    gs = S.groups();
  const hist = key === 'cat',
    opts = (kids, lv) => kids.map((n) => option(n.id, `${n.icon ? `${n.icon} ` : ''}${n.name}`, path[lv - 1] || ''));
  const tops = !hist ? sideCats() : onlyIn() ? S.earns() : S.categories();
  const sel = (lv, kids) =>
    h`<select data-i="cat${lv}" data-key="${key}" aria-label="${LEVEL[lv]}で絞り込む" ${!kids.length && 'disabled'}>${option('', LEVEL[lv], path[lv - 1] || '')}${opts(kids, lv)}</select>`;
  return h`<div class="cat3" role="group" aria-label="カテゴリ">${sel(1, tops)}${sel(2, S.node(path[0])?.kids || [])}${sel(3, S.node(path[1])?.kids || [])}</div>${gs.length && !(hist ? onlyIn() : isIn()) ? h`<select data-i="mark" data-key="${mark}" aria-label="集計タグで絞り込む">${option('', '集計タグ: 指定なし', ui[mark])}${gs.map((g) => option(g.id, `${g.parent ? '　' : ''}#${g.name}`, ui[mark]))}</select>` : ''}`;
}
// 消したり統合したりしたカテゴリや集計タグの絞り込みは外す
export const checkFilters = () => {
  if (S.giftOut() && S.node(ui.trendCat)?.path[0] === S.giftNode()?.id) ui.trendCat = '';
  for (const k of ['cat', 'trendCat']) if (ui[k] && S.node(ui[k])?.path.at(-1) !== ui[k]) ui[k] = '';
  for (const k of ['mark', 'trendMark']) if (ui[k] && !groupName(ui[k])) ui[k] = '';
  for (const [k, f] of [
    ['payer', 'payer'],
    ['anPayer', 'payer'],
    ['about', 'about'],
    ['anAbout', 'about'],
  ])
    if (ui[k] && !(k.startsWith('an') ? seenIncomes() : S.incomes()).some((t) => fits(t[f], ui[k]))) ui[k] = '';
  if (ui.cat) ui.only = S.isEarn(ui.cat) ? 'income' : 'tx';
  else if (ui.payer || ui.about) ui.only = 'income';
  if (ui.refund && !SPLITS[ui.only][ui.refund]) ui.refund = '';
};
// 支出・収入を選び直したら、選んだほうにない絞り込みを外す
export function pickSide(v) {
  ui.only = v;
  if (S.isEarn(ui.cat) !== (v === 'income')) ui.cat = '';
  if (v !== 'income') ui.payer = ui.about = '';
  if (v === 'income') ui.mark = '';
  if (!SPLITS[v][ui.refund] && !(v === 'tx' && PAID[ui.refund])) ui.refund = '';
}
export const belongs = (t, id) => [t.categoryId, t.genreId, t.subId, ...t.marks].includes(id);
// 上の階層を選び直すと、下の階層は選び直しになる。空に戻すと、1つ上の階層までで絞り込む
const pickLevel = (lv) => (el) => {
  ui[el.dataset.key] = el.value || S.node(ui[el.dataset.key])?.path[lv - 2] || '';
  ui.limit = 300;
  render(true);
  $(`[data-i=cat${lv}]`)?.focus();
};
const pickFilter = (el) => {
  ui[el.dataset.key] = el.value;
  ui.limit = 300;
  render(true);
};

Object.assign(changed, {
  inc: pickFilter,
  mark: pickFilter,
  cat1: pickLevel(1),
  cat2: pickLevel(2),
  cat3: pickLevel(3),
});
