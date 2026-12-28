// 履歴
import * as L from './lib.js';
import * as S from './store.js';
import { unseen } from './basis.js';
import { $ } from './dom.js';
import { BLANK, belongs, catFilters, incFilters, incFit, pickSide } from './filters.js';
import { h } from './html.js';
import { splitList } from './kinds.js';
import { today, yen } from './lib.js';
import { PAID, SPLITS, splitName } from './names.js';
import { actions, changed, typed, views } from './registry.js';
import { anyRow, dueText, entries, entrySlim, inOut, isReal, mix, outText, realIn, realOut, txGroups, words } from './rows.js';
import { render } from './screen.js';
import { color, dlabel, firstMonth, groupName, head, icon, mlabel, option, periodNav, seg, ui, yearName, yearNav } from './ui.js';

// 履歴に出す期間。検索と絞り込みも、この中で行う。全期間は開始日と終了日を選べ、片方だけでもよい。どちらも空なら null
const histRange = () =>
  ui.hist === 'all'
    ? ui.from || ui.to
      ? { start: ui.from || '0000-01-01', end: ui.to || '9999-12-31' }
      : null
    : ui.hist === 'year'
      ? L.yearRange(ui.year, firstMonth())
      : L.periodRange(ui.period);
const rangeName = () => {
  const d = (v) => v.replace(/-/g, '/');
  return ui.hist === 'year'
    ? yearName(ui.year)
    : ui.hist !== 'all'
      ? mlabel(ui.period)
      : !ui.from && !ui.to
        ? '全期間'
        : `${ui.from ? `${d(ui.from)}から` : ''}${ui.to ? `${d(ui.to)}まで` : ''}`;
};
// 検索欄の説明。選んだタブの、どの期間を探すかを先に書く
const findHint = () =>
  `${ui.hist === 'year' ? 'この年' : ui.hist !== 'all' ? 'この月' : ui.from || ui.to ? '選んだ期間' : '全期間'}を検索（お店・支払元・名目・メモ・金額）`;
const narrowed = () => !!(ui.q.trim() || ui.refund || ui.cat || ui.mark || ui.payer || ui.about);
function filtered() {
  const q = ui.q.normalize('NFKC').trim().toLowerCase(),
    qn = q.replace(/[,¥]/g, '');
  const range = histRange();
  let tx = range ? L.inRange(S.txs(), range) : S.txs();
  if (ui.refund) tx = tx.filter((t) => (ui.refund === 'due' ? t.due : t.refund === ui.refund));
  for (const id of [ui.cat, ui.mark]) if (id) tx = tx.filter((t) => belongs(t, id));
  if (q)
    tx = tx.filter((t) => {
      const c = S.catMap().get(t.categoryId);
      return (
        String(t.amount) === qn ||
        [t.place, t.item, t.memo, c?.name, S.node(t.genreId)?.name, S.node(t.subId)?.name, ...t.marks.map((x) => `#${groupName(x)}`)].some(
          (x) => x && x.normalize('NFKC').toLowerCase().includes(q),
        )
      );
    });
  return tx;
}
// 支出以外の記録。借入や株式の売却などは収入に、返済や預け入れなどは支出に並べる（sideOf）。時価のようにお金が動かないものは出さず、「資産」から見る。支出のカテゴリや集計タグでも、支出と同じように絞り込める。「奨学金 › 貸与型」で絞り込むと、返済も出す
const entrySide = (e) => (e.entry === 'income' || SPLITS.income[e.split] ? 'income' : SPLITS.tx[e.split] || PAID[e.split] ? 'tx' : '');
function others() {
  const q = ui.q.normalize('NFKC').trim().toLowerCase(),
    qn = q.replace(/[,¥]/g, ''),
    r = histRange();
  return entries().filter(
    (e) =>
      (!ui.refund || e.split === ui.refund) &&
      (!(ui.payer || ui.about) || (e.entry === 'income' && incFit(e, ui.payer, ui.about))) &&
      (!ui.mark || e.marks.includes(ui.mark)) &&
      (!ui.cat || (e.cats || [e.categoryId, e.genreId, e.subId]).includes(ui.cat)) &&
      (entrySide(e) === ui.only || (onlyIn() && S.isEarn(ui.cat))) &&
      (!r || (e.date >= r.start && e.date <= r.end)) &&
      (!q || String(e.amount) === qn || words(e).some((x) => x.normalize('NFKC').toLowerCase().includes(q))),
  );
}
// せまい画面のカレンダーでは大きい金額を「56万」のように縮める
const calNum = (n) => (innerWidth < 820 && Math.abs(n) >= 100000 ? `${Math.round(n / 10000)}万` : n.toLocaleString());
// 収入だけに絞り込んでいるか。このときは、支出の合計の代わりに収入の合計を出す
export const onlyIn = () => ui.only === 'income';
// 絞り込んだ収入の、名目ごとの合計。押すと、その名目だけにする
function aboutSums(tx) {
  const list = tx.filter((t) => t.entry === 'income'),
    by = L.groupSum(
      list.map((t) => ({ about: t.about, amount: t.amount })),
      (t) => t.about || '',
    );
  if (ui.about || !onlyIn() || !list.some((t) => t.about) || by.length < 2) return '';
  return h`<section class="card"><h2>名目ごとの収入</h2><div class="rows">${by.map((g) => h`<button class="row" data-a="hist-about" data-v="${`=${g.key}`}"><span class="mid"><span class="t">${g.key || BLANK.about}</span></span><span class="amt num">${yen(g.sum)}<small>${g.count.toLocaleString()}件</small></span></button>`)}</div></section>`;
}
const histList = () => mix(onlyIn() ? [] : filtered(), others());
// 並べ替え。金額は、支出では払った額、収入では入った額の大きさで比べる（還付などのマイナスの支出は、いちばん小さい）
const SORTS = [
  ['new', '日付の新しい順'],
  ['old', '日付の古い順'],
  ['high', '金額の大きい順'],
  ['low', '金額の小さい順'],
];
const byAmount = () => ['high', 'low'].includes(ui.sort);
const sorted = (list) =>
  ui.sort === 'old'
    ? [...list].reverse()
    : byAmount()
      ? [...list].sort((a, b) => (ui.sort === 'high' ? b.amount - a.amount : a.amount - b.amount))
      : list;
// 検索したとき、選んでいないほうに見つかった件数。押すと、そちらに切り替える
function elsewhere() {
  if (!ui.q.trim()) return '';
  const now = { ...ui },
    other = onlyIn() ? 'tx' : 'income';
  Object.assign(ui, { only: other, cat: '', mark: '', refund: '', payer: '', about: '' });
  const n = histList().length;
  Object.assign(ui, now);
  return n
    ? h`<button class="btn else" data-a="hist-side" data-v="${other}">「${other === 'tx' ? '支出' : '収入'}」にも${n.toLocaleString()}件あります</button>`
    : '';
}
// 絞り込んだとき、選んだ期間の外に見つかった件数。押すと、同じ条件のまま全期間で探す
function outside(count) {
  if (!narrowed() || !histRange()) return '';
  const now = { ...ui };
  Object.assign(ui, { hist: 'all', from: '', to: '' });
  const n = histList().length - count;
  Object.assign(ui, now);
  return n > 0
    ? h`<button class="btn else" data-a="hist-all">この期間のほかにも${n.toLocaleString()}件あります。全期間で探す</button>`
    : '';
}
function histBody() {
  if (ui.hist === 'all' && ui.from && ui.to && ui.from > ui.to) return h`<p class="empty">開始日が、終了日より後になっています。</p>`;
  const tx = histList(),
    narrow = narrowed(),
    search = !!ui.q.trim() || !!ui.refund,
    by = aboutSums(tx),
    list = sorted(tx),
    side = h`${elsewhere()}${outside(tx.length)}`,
    at = rangeName();
  // 実収入と実支出のほかに動いたお金は、名前を付けて別に出す
  const rest = new Map(),
    add = (name, v) => v && rest.set(name, (rest.get(name) || 0) + v);
  for (const t of tx) {
    if (!t.entry) {
      if (!t.excluded && !isReal(t) && !unseen(t)) add('実支出に入れない記録', -t.amount);
    } else if (t.entry === 'income') {
      if (t.flow && !unseen(t)) add('実収入に入れない記録', t.amount);
    } else if (entrySide(t) && !unseen(t)) add(t.sumName || splitName(t.split), entrySide(t) === 'tx' ? -t.amount : (t.moved ?? t.amount));
  }
  const due = tx.reduce((n, t) => (isReal(t) && t.due ? n + t.amount : n), 0),
    rin = realIn(tx),
    out = realOut(tx);
  const sum = h`<div class="sum num">${ui.refund ? h`<p>${at}の「${splitName(ui.refund)}」 ${tx.length.toLocaleString()}件　合計 ${yen(tx.reduce((n, t) => n + t.amount, 0))}</p>` : h`<p>${narrow || ui.hist === 'all' ? h`<span>${at} ${tx.length.toLocaleString()}件</span>` : ''}${rin || onlyIn() ? h`<span>実収入 <b class="amt plus">${L.signed(rin)}</b></span>` : ''}${onlyIn() ? '' : h`<span>実支出 <b>${L.signed(-out)}</b>${due ? `（うち未払い ${yen(due)}）` : ''}</span>`}</p>${rest.size ? h`<p class="sub">ほかに${[...rest].map(([k, v]) => h` <span class="nb">${k} ${L.signed(v)}</span>`)}</p>` : ''}`}</div>`;
  if (ui.hist === 'cal' && !search) {
    const r = L.periodRange(ui.period),
      by = new Map();
    for (const t of tx) {
      if (!by.has(t.date)) by.set(t.date, []);
      by.get(t.date).push(t);
    }
    const cells = Array.from({ length: L.weekday(r.start) }, () => h`<span></span>`);
    for (let d = r.start; d <= r.end; d = L.addDays(d, 1)) {
      const ts = by.get(d) || [],
        x = realOut(ts),
        plus = realIn(ts),
        has = x || ts.some(isReal),
        w = L.weekday(d);
      cells.push(
        h`<button data-a="day" data-d="${d}" class="${d === today() ? 'today' : ''}" aria-pressed="${String(ui.day === d)}" aria-label="${dlabel(d)} 支出${x}円${plus ? ` 収入${plus}円` : ''}"><b class="${w === 0 ? 'sun' : w === 6 ? 'sat' : ''}">${Number(d.slice(8))}</b>${has ? h`<span class="num">${x > 0 ? '−' : x ? '+' : ''}${calNum(Math.abs(x))}</span>` : ''}${plus ? h`<span class="num plus">+${calNum(plus)}</span>` : ''}</button>`,
      );
    }
    const day = ui.day && ui.day >= r.start && ui.day <= r.end ? ui.day : null,
      dt = day ? by.get(day) || [] : [];
    return h`${periodNav()}${sum}<section class="card"><div class="cal">${[...'日月火水木金土'].map((w) => h`<div class="wd">${w}</div>`)}${cells}</div></section>
      ${day ? h`${dt.length ? txGroups(dt) : h`<p class="sub" style="margin:0 4px 10px">${dlabel(day)}の記録はありません。</p>`}<button class="btn" data-a="add" data-d="${day}">${icon('plus')}この日に入力</button>` : h`<p class="sub">日付を選ぶと、その日の記録が出ます。</p>`}`;
  }
  const byYear = ui.hist === 'year',
    nav = ui.hist === 'all' ? '' : byYear ? yearNav() : periodNav();
  if ((ui.hist === 'all' || byYear) && tx.length && !byAmount()) return h`${nav}${side}${allBody(list, sum, by, byYear)}`;
  return h`${nav}${side}<div class="all-top">${sum}${sortPick(tx)}</div>${by}${tx.length ? (byAmount() ? h`<div class="card"><div class="rows">${list.slice(0, ui.limit).map((t) => anyRow(t, 'year'))}</div></div>` : txGroups(list.slice(0, ui.limit))) : h`<p class="empty">${`${at}${narrow ? 'には、条件に合う' : 'の'}${onlyIn() ? '収入' : '支出'}の記録はありません。`}</p>`}${tx.length > ui.limit ? h`<button class="btn" data-a="more">さらに表示</button>` : ''}`;
}
// 全期間と1年の一覧。月ごとに見出しと合計を付け、1件を1行で並べる。
// 件数が多くても重くならないように、下まで進んだら続きの月を足す
let months = [];
let shownMonths = 0;
const slimRow = (t) => {
  if (t.entry) return entrySlim(t);
  const c = S.catMap().get(t.categoryId),
    low = S.node(t.subId || t.genreId)?.name || c?.name || '未分類',
    text = [t.place, t.item, t.memo].filter(Boolean).join('・');
  return h`<button class="slim ${t.excluded ? 'dim' : ''}" data-a="edit" data-id="${t.id}"><span class="d num">${Number(t.date.slice(8))}日</span><span class="e" style="--c:${color(c)}">${c?.icon || '❔'}</span><span class="x">${text || low}${text && h`<small>${low}</small>`}</span><span class="amt num">${outText(t)}${t.refund && h`<small class="refund ${t.refund}">${splitName(t.refund)}</small>`}${t.excluded && h`<small>集計外</small>`}${t.flow && h`<small>実支出に入れない</small>`}${t.due && h`<small>${dueText(t)}</small>`}</span></button>`;
};
const monthHtml = (m) =>
  h`<section class="mon" data-ym="${m.ym}"><h2><span>${mlabel(m.ym)}</span><small class="num">${m.list.length.toLocaleString()}件　${ui.refund ? yen(m.list.reduce((n, t) => n + t.amount, 0)) : inOut(m.list)}</small></h2><div class="card">${m.list.map(slimRow)}</div></section>`;
// 次に表示する月。表示した件数が ui.limit を超えるまで進める
function nextMonths() {
  const from = shownMonths;
  let n = months.slice(0, from).reduce((s, m) => s + m.list.length, 0);
  while (shownMonths < months.length && n < ui.limit) n += months[shownMonths++].list.length;
  return months.slice(from, shownMonths).map(monthHtml);
}
const sortPick = (tx) =>
  tx.length > 1 ? h`<select data-i="sort" aria-label="並べ替え">${SORTS.map(([v, l]) => option(v, l, ui.sort))}</select>` : '';
function allBody(tx, sum, names, oneYear) {
  const by = new Map();
  for (const t of tx) {
    const ym = t.date.slice(0, 7);
    if (!by.has(ym)) by.set(ym, []);
    by.get(ym).push(t);
  }
  months = [...by].map(([ym, list]) => ({ ym, list }));
  shownMonths = 0;
  // 移動先。全期間は年、1年なら月
  const to = oneYear
      ? months.map((m) => [m.ym, mlabel(m.ym)])
      : [...new Set(months.map((m) => m.ym.slice(0, 4)))].map((y) => [y, `${y}年`]),
    unit = oneYear ? '月' : '年';
  return h`<div class="all-top">${sum}<div class="picks">${sortPick(tx)}${to.length > 1 ? h`<select data-i="jump" aria-label="${unit}を選んで移動">${option('', `${unit}へ移動`, '')}${to.map(([v, l]) => option(v, l, ''))}</select>` : ''}</div></div>${names}<div id="months">${nextMonths()}</div>`;
}
function growMonths() {
  const el = $('#months');
  if (!el || shownMonths >= months.length || el.getBoundingClientRect().bottom > innerHeight * 3) return;
  ui.limit += 300;
  el.insertAdjacentHTML('beforeend', nextMonths().join(''));
}
addEventListener('scroll', growMonths, { passive: true });
function jumpTo(at) {
  const i = months.findLastIndex((m) => m.ym.startsWith(at));
  ui.limit = Math.max(
    ui.limit,
    months.slice(0, i + 1).reduce((s, m) => s + m.list.length, 0),
  );
  $('#months').insertAdjacentHTML('beforeend', nextMonths().join(''));
  $(`.mon[data-ym^="${at}"]`).scrollIntoView();
}
const redrawHist = () => {
  ui.limit = 300;
  $('#hist').innerHTML = histBody();
};
const pickRange = (el) => {
  ui[el.dataset.i] = el.value;
  redrawHist();
  $('[data-i=q]').placeholder = findHint();
};

Object.assign(views, {
  history() {
    const opt = (v, l, cur) => h`<option value="${v}" ${v === cur && 'selected'}>${l}</option>`,
      side = ui.only;
    // 先に支出か収入を選び、その下に、選んだほうのカテゴリと絞り込みだけを出す
    return h`${head('履歴')}${seg('hist', ui.hist, [
      ['list', '月ごと'],
      ['year', '年ごと'],
      ['all', '全期間'],
      ['cal', 'カレンダー'],
    ])}
      <div class="filters"><div class="search"><input type="search" data-i="q" value="${ui.q}" placeholder="${findHint()}" aria-label="検索"></div></div>
      ${seg('only', side, [
        ['tx', '支出'],
        ['income', '収入'],
      ])}
      ${h`<div class="filters">${catFilters('cat', 'mark')}
      <select data-i="refund" aria-label="区分${side === 'tx' ? 'と支払い状況' : ''}で絞り込む">${opt('', '区分: 指定なし', ui.refund)}${side === 'tx' ? h`<optgroup label="区分">${splitList('tx').map(([v, l]) => opt(v, l, ui.refund))}</optgroup><optgroup label="支払い状況（実支出）">${opt('due', PAID.due, ui.refund)}</optgroup>` : splitList(side).map(([v, l]) => opt(v, l, ui.refund))}</select>
      ${side === 'tx' ? '' : incFilters('payer', 'about')}</div>`}
      ${ui.hist === 'all' ? h`<div class="dates"><label>開始日<input type="date" data-i="from" value="${ui.from}"></label><label>終了日<input type="date" data-i="to" value="${ui.to}"></label></div>` : ''}
      <div id="hist">${histBody()}</div>`;
  },
});

Object.assign(actions, {
  'hist-all': () => {
    ui.hist = 'all';
    ui.from = ui.to = '';
    ui.limit = 300;
    render(true);
  },
  'hist-side': (d) => {
    pickSide(d.v);
    ui.limit = 300;
    render(true);
  },
  day: (d) => {
    ui.day = ui.day === d.d ? null : d.d;
    render(true);
  },
  more: () => {
    ui.limit += 300;
    render(true);
  },
  'hist-about': (d) => {
    ui.about = d.v;
    ui.limit = 300;
    render(true);
  },
});

Object.assign(typed, {
  q: (el) => {
    ui.q = el.value;
    redrawHist();
  },
});

Object.assign(changed, {
  refund: pickRange,
  from: pickRange,
  to: pickRange,
  sort: (el) => {
    ui.sort = el.value;
    redrawHist();
    $('[data-i=sort]')?.focus();
  },
  jump: (el) => {
    if (el.value) jumpTo(el.value);
    el.value = '';
  },
});
