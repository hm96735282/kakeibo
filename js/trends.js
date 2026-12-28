// 分析（収支と資産）の推移
import * as L from './lib.js';
import * as S from './store.js';
import { byForm, formRows, result } from './balance.js';
import { columns, pairs, worth } from './charts.js';
import { h } from './html.js';
import { signed, today, yen } from './lib.js';
import { ALL_FORMS } from './names.js';
import { choices, firstMonth, mlabel, periodNav, seg, textLine, ui, yearName } from './ui.js';

const KINDS = () => [
  ['', '純資産'],
  ['cash', '預金・現金'],
  ...formRows().map((f) => [f.out, f.name]),
  ...(S.brokerOut() ? [] : [['stock', '株式・投資信託']]),
  ['debt', '負債'],
];
function spans() {
  const from = S.start().date,
    part = (r) => (r.end > today() ? '（今日まで）' : '');
  if (ui.trend !== 'year')
    return Array.from({ length: 12 }, (_, i) => L.addMonths(ui.period, i - 11))
      .map((ym) => ({ name: mlabel(ym), label: `${Number(ym.slice(5))}月`, ...L.periodRange(ym) }))
      .filter((r) => r.end >= from && r.start <= today())
      .map((r) => ({ ...r, part: part(r) }));
  const at = (d) => L.yearOf(L.periodOf(d), firstMonth()),
    a = at(from),
    b = at(today());
  return Array.from({ length: b - a + 1 }, (_, i) => ({
    name: yearName(a + i),
    label: String(a + i),
    ...L.yearRange(a + i, firstMonth()),
  })).map((r) => ({ ...r, part: part(r) }));
}
const trendNav = (mid = '') =>
  h`${seg('trend', ui.trend, [
    ['month', '月ごと'],
    ['year', '年ごと'],
  ])}${mid}${ui.trend === 'year' ? '' : periodNav()}`;
export const TRENDS = {
  pl() {
    const basis = ui.basis || 'cash',
      cash = basis === 'cash',
      list = spans().map((r) => ({ ...r, q: result(r, basis) }));
    // 収支の合計には入るが、収入にも支出にも入らないもの
    const extraOf = (q, sep = '　') => {
      const v = q.total - q.income + q.expense;
      return v ? `${sep}${S.brokerOut() ? '残高の調整など' : cash ? '株式の売買など' : '株式の値動きなど'} ${signed(v)}` : '';
    };
    return h`${trendNav()}<section class="card"><header><h2>${cash ? '現金収支' : '実収支'}の推移</h2></header><div class="legend"><span class="k in">${cash ? '収入' : '実収入'}</span><span class="k out">${cash ? '支出' : '実支出'}</span></div>${list.length ? pairs(list.map(({ q, ...r }) => ({ label: r.label, a: q.income, b: q.expense, tip: `${r.name}${r.part}\n収入 ${yen(q.income)}\n支出 ${yen(q.expense)}${extraOf(q, '\n')}${q.has ? `\n収支 ${signed(q.total)}` : '\n収入の記録なし'}` }))) : ''}</section>
        <section class="card"><div class="rows">${[...list].reverse().map(({ q, ...r }) => textLine(`${r.name}${r.part}`, q.has ? signed(q.total) : '—', `収入 ${yen(q.income)}　支出 ${yen(q.expense)}${extraOf(q)}${q.has ? '' : '　収入の記録なし'}`))}</div></section>`;
  },
  asset() {
    const isCash = (ui.basis || 'cash') === 'cash',
      one = ALL_FORMS.find((f) => f.out === ui.anAsset),
      k = isCash ? 'cash' : KINDS().some(([v]) => v === ui.anAsset) ? ui.anAsset : '',
      name = KINDS().find(([v]) => v === k)[1],
      list = spans().map((r) => ({ ...r, q: S.money(r.end < today() ? r.end : today()) })),
      val = (q) => (k && one && !isCash ? byForm(q, one) : k ? q[k] : q.net),
      color = k === 'debt' ? 'var(--c4)' : 'var(--c1)';
    const tip = (r) =>
      `${r.name}${r.part || '末'}\n${k ? `${name} ${yen(val(r.q))}` : `資産 ${yen(r.q.assets)}\n負債 ${yen(r.q.debt)}\n純資産 ${yen(r.q.net)}`}`;
    const kinds = isCash
      ? ''
      : h`<div class="chips" role="group" aria-label="見るもの">${choices('set', KINDS(), k, { k: 'anAsset' })}</div>`;
    return h`${trendNav(kinds)}
        <section class="card"><header><h2>${name}の推移</h2></header>${!list.length ? '' : k ? columns(list.map((r) => ({ label: r.label, payment: val(r.q), stack: [{ name, value: val(r.q), color }], tip: tip(r) }))) : h`<div class="legend"><span class="k asset">資産</span><span class="k debt">負債</span><span class="k net-k">純資産（線）</span></div>${worth(list.map((r) => ({ label: r.label, up: r.q.assets, down: r.q.debt, net: r.q.net, tip: tip(r) })))}`}</section>
        <section class="card"><div class="rows">${list.map((r, i) => textLine(`${r.name}${r.part || '末'}`, h`${yen(val(r.q))}${i ? h`<small>${val(r.q) === val(list[i - 1].q) ? '変わりなし' : `${ui.trend === 'year' ? '前の年末' : '前の月末'}より ${signed(val(r.q) - val(list[i - 1].q))}`}</small>` : ''}`, k ? '' : `資産 ${yen(r.q.assets)}　負債 ${yen(r.q.debt)}`)).reverse()}</div></section>`;
  },
};
