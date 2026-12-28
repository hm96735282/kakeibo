// 画面の描画と移動
import * as L from './lib.js';
import * as S from './store.js';
import { main, nav } from './dom.js';
import { checkFilters } from './filters.js';
import { waiting } from './home.js';
import { h, raw } from './html.js';
import { actions, views } from './registry.js';
import { curPeriod, firstMonth, icon, toast, ui } from './ui.js';

export const toNow = () => {
  ui.period = curPeriod();
  ui.year = L.yearOf(ui.period, firstMonth());
  ui.day = null;
};
export const go = (p) => {
  if (location.hash === `#/${p}`) render();
  else location.hash = `#/${p}`;
};
export const route = () => {
  const r = location.hash.slice(2).split('/')[0];
  return Object.hasOwn(views, r) ? r : 'home';
};
const SUB = ['transfer', 'recurring', 'categories', 'marks', 'tidy', 'csv'];
function drawNav(r) {
  const a = (id, ic, l, cls = '') =>
    h`<a href="#/${id}" class="${cls}" ${r === id || (id === 'settings' && SUB.includes(r) && !(innerWidth >= 820 && r === 'recurring')) ? raw('aria-current="page"') : ''}>${icon(ic)}${l}</a>`;
  nav.innerHTML = h`<span class="brand">家計簿</span>${a('home', 'home', 'ホーム', S.pending().length || waiting() ? 'has' : '')}${a('history', 'list', '履歴')}<button class="add" data-a="add">${icon('plus')}入力</button>${a('pl', 'flow', '収支')}${a('assets', 'bank', '資産')}${a('analysis', 'chart', '分析')}${a('recurring', 'repeat', '繰り返し', 'wide')}${a('settings', 'gear', '設定', 'wide')}`;
}
export function render(keep) {
  const r = route(),
    y = scrollY;
  checkFilters();
  drawNav(r);
  main.innerHTML = views[r]();
  scrollTo(0, keep === true ? y : 0);
}
export const typing = () => main.contains(document.activeElement) && document.activeElement.matches('input,select,textarea');

Object.assign(actions, {
  go: (d) => go(d.v),
  // ホームの表示は今月なので、そこから開く履歴や分析も今月にする
  'home-go': (d) => {
    toNow();
    go(d.v);
  },
});

export const toastUndo = (msg, undo) =>
  toast(msg, {
    label: '元に戻す',
    fn: async () => {
      await undo();
      render(true);
    },
  });
