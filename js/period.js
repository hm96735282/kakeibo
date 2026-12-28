// 月と年の移動
import * as L from './lib.js';
import * as S from './store.js';
import { pickSide } from './filters.js';
import { h } from './html.js';
import { actions, sheets } from './registry.js';
import { render } from './screen.js';
import { closeSheet, drawSheet, form, openSheet, shell } from './sheet.js';
import { autoExport } from './transfer.js';
import { curPeriod, firstMonth, icon, ui, yearName } from './ui.js';

Object.assign(sheets, {
  // 離れた月や年へ移る。記録のない月は薄く出す
  when(f) {
    const all = [...S.txs(), ...S.incomes()],
      months = new Set(all.map((t) => t.date.slice(0, 7))),
      yearly = f.mode === 'year',
      cur = yearly ? ui.year : ui.period,
      now = yearly ? L.yearOf(curPeriod(), firstMonth()) : curPeriod();
    const yearAt = (ym) => (yearly ? L.yearOf(ym, firstMonth()) : Number(ym.slice(0, 4))),
      has = new Set([...months].map(yearAt)),
      low = Math.min(yearAt(curPeriod()), f.year, ...has),
      high = Math.max(yearAt(curPeriod()), f.year, ...has);
    const years = Array.from({ length: high - low + 1 }, (_, i) => high - i),
      cell = (v, l, on) =>
        h`<button data-a="when-go" data-v="${v}" class="${on ? '' : 'none'} ${v === now ? 'now' : ''}" aria-pressed="${String(v === cur)}">${l}</button>`;
    return shell(
      yearly ? '年を選ぶ' : '月を選ぶ',
      yearly
        ? h`<div class="when">${years.map((y) => cell(y, yearName(y), has.has(y)))}</div>`
        : h`<div class="period"><button data-a="when-year" data-v="${f.year - 1}" aria-label="前の年">${icon('left')}</button><select data-f="year" data-redraw aria-label="年">${years.map((y) => h`<option value="${y}" ${y === Number(f.year) && 'selected'}>${y}年</option>`)}</select><button data-a="when-year" data-v="${f.year + 1}" aria-label="次の年">${icon('right')}</button></div>
      <div class="when">${Array.from({ length: 12 }, (_, i) => {
        const ym = `${f.year}-${String(i + 1).padStart(2, '0')}`;
        return cell(ym, `${i + 1}月`, months.has(ym));
      })}</div>`,
      h`<div class="sh-foot"><button class="btn" data-a="when-go" data-v="${now}">${yearly ? `今年${firstMonth() === 1 ? '' : '度'}` : '今月'}へ</button></div>`,
      '',
    );
  },
});

Object.assign(actions, {
  when: (d) => openSheet({ kind: 'when', mode: d.v, year: Number(ui.period.slice(0, 4)) }),
  'when-year': (d) => {
    form.year = Number(d.v);
    drawSheet();
  },
  'when-go': (d) => {
    if (form.mode === 'year') ui.year = Number(d.v);
    else {
      ui.period = d.v;
      ui.year = L.yearOf(ui.period, firstMonth());
      ui.day = null;
    }
    ui.limit = 300;
    closeSheet();
    render(true);
  },
  period: (d) => {
    ui.period = L.addMonths(ui.period, Number(d.n));
    ui.year = L.yearOf(ui.period, firstMonth());
    ui.day = null;
    ui.limit = 300;
    render(true);
  },
  year: (d) => {
    ui.year += Number(d.n);
    ui.limit = 300;
    render(true);
  },
  set: async (d) => {
    if (d.k === 'freq') {
      await S.setFreq(d.v);
      render(true);
      autoExport();
      return;
    }
    if (d.k === 'only') pickSide(d.v);
    else ui[d.k] = d.v;
    if (d.k === 'hist' || d.k === 'only') ui.limit = 300;
    if (d.k === 'an') ui.anCat = ui.anGenre = ui.anMark = null;
    render(true);
  },
});
