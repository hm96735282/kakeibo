// 始めるところ。画面の操作を受け取り、それぞれのファイルの処理に渡す
import * as L from './lib.js';
import * as S from './store.js';
import { $, main, sheet, touch } from './dom.js';
import { notices } from './home.js';
import { h } from './html.js';
import { today } from './lib.js';
import { actions, changed, typed } from './registry.js';
import { render, route, typing } from './screen.js';
import { closeSheet, drawSheet, form } from './sheet.js';
import { autoExport, banner, joinedText, syncPill } from './transfer.js';
import { curPeriod, firstMonth, toast, ui } from './ui.js';
import './analysis.js';
import './balance.js';
import './basis.js';
import './categories.js';
import './changes.js';
import './csvview.js';
import './details.js';
import './dues.js';
import './fields.js';
import './filters.js';
import './history.js';
import './income.js';
import './kinds.js';
import './marks.js';
import './moves.js';
import './once.js';
import './period.js';
import './recurring.js';
import './settings.js';
import './shift.js';
import './spend.js';
import './tidy.js';
import './values.js';

async function run(name, data) {
  try {
    await actions[name]?.(data);
  } catch (e) {
    console.error(e);
    toast(e.message || '処理できませんでした');
  }
}
// グラフの吹き出し
const tip = $('#tip');
function showTip(e) {
  const el = e.target.closest?.('[data-tip]');
  if (!el) {
    tip.classList.remove('on');
    return;
  }
  tip.textContent = el.dataset.tip;
  tip.classList.add('on');
  const w = tip.offsetWidth,
    ht = tip.offsetHeight;
  tip.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, e.clientX - w / 2))}px`;
  tip.style.top = `${e.clientY - ht - 16 < 8 ? e.clientY + 20 : e.clientY - ht - 16}px`;
}
// 開いたまま日付が変わったら、その日のリマインドを出す
let drawnOn = today();
const refresh = async () => {
  if (S.isReady() && document.visibilityState === 'visible') {
    await S.runRecurring();
    if (drawnOn !== today() && !sheet.open && !typing()) {
      drawnOn = today();
      render(true);
    }
    await autoExport();
  }
};
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-a]');
  if (el) {
    e.preventDefault();
    run(el.dataset.a, el.dataset);
  } else if (e.target.closest('[data-amount]') && touch && form && !form.pad) {
    form.pad = true;
    drawSheet();
  }
});
main.addEventListener('input', (e) => typed[e.target.dataset.i]?.(e.target));
main.addEventListener('change', async (e) => {
  const el = e.target;
  try {
    await changed[el.dataset.i]?.(el);
  } catch (err) {
    toast(err.message);
    if (el.type === 'file') el.value = '';
  }
});
document.addEventListener('pointermove', showTip);
document.addEventListener('pointerdown', showTip);
addEventListener('scroll', () => tip.classList.remove('on'), { passive: true });
addEventListener('hashchange', () => {
  if (!ui.period) return;
  if (route() !== 'analysis') ui.anCat = ui.anGenre = ui.anMark = ui.anPayer = ui.anAbout = null;
  closeSheet();
  render();
});
S.subscribe((what) => {
  if (what === 'data') {
    if (!typing()) render(true);
  } else
    document.querySelectorAll('.sync').forEach((el) => {
      el.outerHTML = syncPill();
    });
  if (what === 'status' && $('#banner')) $('#banner').outerHTML = banner();
  if (what === 'status' && $('#notices')) $('#notices').outerHTML = notices();
});
document.addEventListener('visibilitychange', refresh);
setInterval(refresh, 60000);
(async () => {
  try {
    await S.init();
    ui.period = curPeriod();
    ui.year = L.yearOf(ui.period, firstMonth());
    const joined = joinedText();
    render();
    await S.runRecurring();
    if (joined) toast(joined);
    setTimeout(autoExport, 1500);
  } catch (e) {
    console.error(e);
    main.innerHTML = h`<p class="empty">開けませんでした。インターネットにつながっているか、プライベートブラウズになっていないかを確認して、読み込み直してください。</p>`;
  }
  if ('serviceWorker' in navigator) {
    const had = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (had) toast('新しい版に更新されました', { label: '読み込み直す', fn: () => location.reload() });
    });
    navigator.serviceWorker.register('sw.js').catch((e) => console.error(e));
  }
})();
