// 分析（支出と収入）
import * as L from './lib.js';
import * as S from './store.js';
import { cashView, catOf, counts, earnings, flows, groupSum, inName, outName, spent, unseen, viewSeg } from './basis.js';
import { columns, donut } from './charts.js';
import { BLANK, belongs, catFilters, incFilters, incFit } from './filters.js';
import { h } from './html.js';
import { today, yen } from './lib.js';
import { FLOWS } from './names.js';
import { actions, views } from './registry.js';
import { entryName, txGroups } from './rows.js';
import { go, render, route, toNow } from './screen.js';
import { markLabels } from './tags.js';
import { TRENDS } from './trends.js';
import {
  catIcon,
  catNames,
  choices,
  color,
  firstMonth,
  groupName,
  head,
  mlabel,
  periodNav,
  seg,
  spanNav,
  ui,
  yearName,
  yearNav,
} from './ui.js';

// 分析の画面で、支出と収入のどちらを見ているか
export const isIn = () => ui.side === 'in';
const sideName = () => (isIn() ? inName() : outName());
export const sideCats = () => (isIn() ? S.earns().filter((c) => !S.giftOut() || c.id !== S.giftNode()?.id) : S.categories());
const sideAll = () =>
  isIn()
    ? earnings().filter((t) => !(ui.anPayer || ui.anAbout) || (t.orig.entry === 'income' && incFit(t, ui.anPayer, ui.anAbout)))
    : S.txs().filter((t) => !unseen(t));
const sideFlows = (tx, r) => (isIn() ? tx : flows(tx, r));
export function catBar(g, base, action = 'an-cat') {
  const c = catOf(g.key);
  return h`<button class="row" data-a="${action}" data-id="${g.key}">${catIcon(c)}<span class="mid"><span class="t">${c?.name || '未分類'}</span><span class="bar" style="display:block;--c:${color(c)}"><i style="width:${Math.max(0, L.percent(g.sum, base))}%"></i></span></span><span class="amt num">${yen(g.sum)}<small>${pctText(g.sum, base)}</small></span></button>`;
}
const pctText = (sum, base) => `${L.percent(sum, base).toFixed(1).replace('-', '−')}%`;
export function catDonut(gs, label, total) {
  const pos = L.positiveSum(gs),
    top = gs.filter((g) => g.sum > 0);
  if (!pos) return h`<p class="sub">${label}</p><p class="num" style="font-size:1.5rem;font-weight:700">${yen(total)}</p>`;
  const parts = top.map((g) => {
    const c = catOf(g.key);
    return { value: g.sum, color: color(c), icon: c?.icon || '❔', tip: `${c?.name || '未分類'}\n${yen(g.sum)}（${pctText(g.sum, pos)}）` };
  });
  return donut(parts, pos, label, yen(total));
}
// 円グラフの凡例。押すとそのカテゴリの分析を開く。side は支出（out）か収入（in）
export function legendRows(gs, side) {
  const pos = L.positiveSum(gs);
  return h`${gs.map((g) => {
    const c = catOf(g.key);
    return h`<button class="row" data-a="an-cat" data-side="${side}" data-id="${g.key}"><i class="sw" style="--c:${color(c)}"></i><span class="mid"><span class="t">${c?.icon || '❔'} ${c?.name || '未分類'}</span></span><span class="amt num">${yen(g.sum)}<small>${pctText(g.sum, pos)}</small></span></button>`;
  })}`;
}
// せまい画面では、下のメニューの「収支」から支出の分析へ移る
const spanRange = () => (ui.span === 'year' ? L.yearRange(ui.year, firstMonth()) : L.periodRange(ui.period));
const spanTx = () => L.inRange(sideAll(), spanRange());
// 記録のある最初の年から今年までの、年ごとの支出。途中の年には、数えている期間（part）を付ける
function yearTrend(tx) {
  const all = sideAll(),
    first = all.at(-1)?.date || today(),
    last = [all[0]?.date || today(), today()].sort().at(-1),
    yearAt = (d) => L.yearOf(L.periodOf(d), firstMonth()),
    md = (d) => `${Number(d.slice(5, 7))}月${Number(d.slice(8))}日`;
  return Array.from({ length: yearAt(last) - yearAt(first) + 1 }, (_, i) => {
    const y = yearAt(first) + i,
      r = L.yearRange(y, firstMonth()),
      from = first > r.start ? `${md(first)}から` : '',
      to = today() < r.end ? `${md(today())}まで` : '';
    const list = L.inRange(tx, r);
    return {
      name: yearName(y),
      label: String(y),
      list,
      payment: spent(list),
      part: today() < r.start ? '今日より先の分' : from || to ? `${from}${to}の分` : '',
    };
  });
}
// 推移の棒を分ける内訳。大カテゴリなら中カテゴリごと、中カテゴリなら小カテゴリごと。
// 色は全期間の金額が多い7つに付け、残りは「上位7つ以外」にまとめる。月や年を変えても同じカテゴリは同じ色のまま
function trendParts(n) {
  // 収入は、下の階層がないカテゴリや、支払元だけを選んだときに、名目ごとに分ける
  const deep = n && n.path.length < 3 && n.kids.length,
    mine = sideAll().filter((t) => !n || belongs(t, n.id)),
    about = !deep && isIn() && (n || ui.anPayer) && mine.some((t) => t.about);
  if (!deep && !about) return null;
  const key = about ? 'about' : n.path.length === 1 ? 'genreId' : 'subId',
    none = about ? BLANK.about : `${n.path.length === 1 ? '中' : '小'}カテゴリなし`,
    of = (t) => t[key] || '';
  const size = new Map(L.groupSum(mine, of).map((g) => [g.key, Math.abs(g.sum)]));
  const used = [...(about ? [...size.keys()].filter(Boolean).map((v) => ({ id: v, name: v })) : n.kids), { id: '', name: none }].filter(
      (k) => size.has(k.id),
    ),
    top =
      used.length > 8
        ? new Set(
            [...used]
              .sort((a, b) => size.get(b.id) - size.get(a.id))
              .slice(0, 7)
              .map((k) => k.id),
          )
        : null;
  let i = 0;
  const items = used.map((k) => ({ id: k.id, name: k.name, color: !top || top.has(k.id) ? `var(--c${++i})` : '' }));
  const sums = (list) => new Map(groupSum(list, of).map((g) => [g.key, g]));
  // 棒の内訳。まとめた分は1つにする
  const split = (list) => {
    const m = sums(list),
      rest = items.filter((k) => !k.color);
    return [
      ...items.filter((k) => k.color).map((k) => ({ ...k, value: m.get(k.id)?.sum || 0 })),
      ...(rest.length ? [{ name: '上位7つ以外', color: OTHER, value: rest.reduce((s, k) => s + (m.get(k.id)?.sum || 0), 0) }] : []),
    ];
  };
  return { items, sums, split };
}
const OTHER = 'var(--ink2)';
// 色の説明を兼ねた、表示している期間の内訳。まとめた分も1つずつ金額を出す
function trendLegend(parts, list) {
  const m = parts.sums(list),
    rows = parts.items.filter((k) => m.has(k.id)).sort((a, b) => !a.color - !b.color || m.get(b.id).sum - m.get(a.id).sum),
    folded = rows.some((k) => !k.color);
  return h`<div class="legend-rows" style="margin-top:8px">${rows.map((k) => {
    const inner = h`<i class="sw" style="--c:${k.color || OTHER}"></i><span class="mid"><span class="t">${k.name}</span></span><span class="amt num">${yen(m.get(k.id).sum)}<small>${m.get(k.id).count.toLocaleString()}件</small></span>`;
    return k.id && S.node(k.id)?.kids.length
      ? h`<button class="row" data-a="trend-cat" data-id="${k.id}">${inner}</button>`
      : h`<div class="row">${inner}</div>`;
  })}</div>${folded ? h`<p class="sub" style="margin-top:12px">灰色の印は、グラフでは「上位7つ以外」として1つにまとめています。</p>` : ''}`;
}
const months12 = () => Array.from({ length: 12 }, (_, i) => L.addMonths(ui.period, i - 11));
const ANALYSIS = {
  // 集計タグごとの集計。1つの記録に複数のタグが付くので、カテゴリの円グラフとは分ける
  mark() {
    const tx = spanTx(),
      gs = S.groups(),
      one = gs.find((g) => g.id === ui.anMark);
    if (!gs.length)
      return h`<p class="empty">集計タグがまだありません。</p><p style="text-align:center"><a class="btn pri" href="#/marks">集計タグを作る</a></p>`;
    const bar = (name, sum, count, base) =>
      h`<span class="mid"><span class="t">${name}</span><span class="bar" style="display:block;--c:var(--c1)"><i style="width:${Math.max(0, L.percent(sum, base))}%"></i></span></span><span class="amt num">${yen(sum)}<small>${count}件</small></span>`;
    if (one) {
      const mine = tx.filter((t) => t.marks.includes(one.id)),
        by = groupSum(mine, (t) => t.subId || t.genreId || t.categoryId),
        base = L.positiveSum(by),
        all = S.txs().filter((t) => !t.hide && t.marks.includes(one.id));
      const kids = gs.filter((g) => g.parent === one.id),
        counted = mine.filter(counts),
        part = (list) => ({ sum: spent(list), count: list.length }),
        title = markLabels(gs)([one.id])[0];
      const each = kids.map((k) => ({ k, ...part(counted.filter((t) => t.marks.includes(k.id))) })).sort((a, b) => b.sum - a.sum),
        rest = part(counted.filter((t) => !kids.some((k) => t.marks.includes(k.id))));
      const ms = (ui.span === 'year' ? L.yearMonths(ui.year, firstMonth()) : months12()).map((ym) => ({
        ym,
        payment: spent(L.inRange(all, L.periodRange(ym))),
      }));
      return h`${spanNav()}<section class="card"><header><h2>#${title}</h2><button class="btn sm" data-a="an-mark" data-id="">すべてのタグへ</button></header><p class="num" style="font-size:1.5rem;font-weight:700">${yen(spent(mine))}</p><div class="rows" style="margin-top:8px">${by.map(
        (g) => {
          const n = S.node(g.key);
          return h`<div class="row">${bar(n ? `${S.node(n.path[0]).icon} ${n.path.map((x) => S.node(x).name).join(' › ')}` : '未分類', g.sum, g.count, base)}</div>`;
        },
      )}</div>${mine.length ? '' : h`<p class="sub">この期間の記録はありません。</p>`}</section>
        ${kids.length ? h`<section class="card"><header><h2>個別のタグの内訳</h2></header><div class="rows">${each.map(({ k, sum, count }) => h`<button class="row" data-a="an-mark" data-id="${k.id}">${bar(`#${k.name}`, sum, count, spent(mine))}</button>`)}${rest.count ? h`<div class="row">${bar('個別の指定なし', rest.sum, rest.count, spent(mine))}</div>` : ''}</div></section>` : ''}
        <section class="card"><header><h2>#${one.name}の推移（12か月）</h2></header>${columns(ms.map((m) => ({ ...m, label: `${Number(m.ym.slice(5))}月`, tip: `${mlabel(m.ym)}\n#${one.name} ${yen(m.payment)}` })))}</section>
        ${txGroups(mine.slice(0, ui.limit))}${mine.length > ui.limit ? h`<button class="btn" data-a="more">さらに表示</button>` : ''}`;
    }
    const sums = gs.map((g) => {
        const m = tx.filter((t) => counts(t) && t.marks.includes(g.id));
        return { ...g, sum: spent(m), count: m.length };
      }),
      bySum = (a, b) => b.sum - a.sum,
      rows = sums
        .filter((g) => !g.parent)
        .sort(bySum)
        .flatMap((g) => [g, ...sums.filter((x) => x.parent === g.id).sort(bySum)]),
      total = spent(flows(tx, spanRange()));
    return h`${spanNav()}<section class="card"><header><h2>集計タグごとの${outName()}</h2><a href="#/marks">タグの編集</a></header><p class="sub">1つの記録に複数のタグが付いたり、タグのない記録があったりするため、合計は${outName()}の総額（${yen(total)}）と一致しません。棒の長さは、総額に対する割合です。</p><div class="rows" style="margin-top:8px">${rows.map((g) => h`<button class="row ${g.parent ? 'kid' : ''}" data-a="an-mark" data-id="${g.id}">${bar(`#${g.name}`, g.sum, g.count, total)}</button>`)}</div></section>`;
  },
  cat() {
    const tx = sideFlows(spanTx(), spanRange()),
      gs = groupSum(tx, (t) => t.categoryId),
      total = gs.reduce((s, g) => s + g.sum, 0);
    const flow = cashView() && FLOWS[ui.anCat],
      cat = ui.anCat && S.catMap().get(ui.anCat);
    // 返済や預け入れは、相手ごとに分ける
    if (flow) {
      const list = tx.filter((t) => t.categoryId === flow.id),
        by = groupSum(list, (t) => (t.inc ? t.place || '支払元の記入なし' : t.entry ? entryName(t) : catNames(t.orig))),
        base = L.positiveSum(by),
        rows = list.map((t) => t.orig).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
      return h`${spanNav()}<section class="card"><header><h2>${flow.icon} ${flow.name}</h2><button class="btn sm" data-a="an-cat" data-id="">すべてのカテゴリへ</button></header><p class="num" style="font-size:1.5rem;font-weight:700">${yen(spent(list))}</p><div class="rows" style="margin-top:8px">${by.map((g) => h`<div class="row"><span class="mid"><span class="t wrap">${g.key}</span><span class="bar" style="display:block;--c:${color(flow)}"><i style="width:${Math.max(0, L.percent(g.sum, base))}%"></i></span></span><span class="amt num">${yen(g.sum)}<small>${g.count}件</small></span></div>`)}</div></section>${txGroups(rows.slice(0, ui.limit))}${rows.length > ui.limit ? h`<button class="btn" data-a="more">さらに表示</button>` : ''}`;
    }
    if (cat) {
      // 大カテゴリ → 中カテゴリ → 小カテゴリの順に掘り下げる
      const mid = ui.anGenre && S.node(ui.anGenre)?.path[0] === cat.id ? S.node(ui.anGenre) : null,
        key = mid ? 'subId' : 'genreId';
      const inCat = tx.filter((t) => (mid ? t.genreId === mid.id : t.categoryId === cat.id)),
        gs = groupSum(inCat, (t) => t[key]),
        st = spent(inCat),
        base = L.positiveSum(gs),
        about = isIn() && inCat.some((t) => t.about) ? groupSum(inCat, (t) => t.about || '') : [];
      return h`${spanNav()}<section class="card"><header><h2>${cat.icon} ${cat.name}${mid && ` › ${mid.name}`}</h2>${mid ? h`<button class="btn sm" data-a="an-genre" data-id="">${cat.name}へ戻る</button>` : h`<button class="btn sm" data-a="an-cat" data-id="">すべてのカテゴリへ</button>`}</header><p class="num" style="font-size:1.5rem;font-weight:700">${yen(st)}</p>${
        mid && !mid.kids.length
          ? ''
          : h`<div class="rows" style="margin-top:8px">${gs.map((g) => {
              const n = S.node(g.key),
                open = !mid && n,
                inner = h`<span class="mid"><span class="t">${n?.name || `${mid ? '小' : '中'}カテゴリなし`}</span><span class="bar" style="display:block;--c:${color(cat)}"><i style="width:${Math.max(0, L.percent(g.sum, base))}%"></i></span></span><span class="amt num">${yen(g.sum)}<small>${g.count}件</small></span>`;
              return open
                ? h`<button class="row" data-a="an-genre" data-id="${n.id}">${inner}</button>`
                : h`<div class="row">${inner}</div>`;
            })}</div>`
      }${about.length ? h`<h2 style="margin-top:14px">名目ごと</h2><div class="rows">${about.map((g) => h`<div class="row"><span class="mid"><span class="t">${g.key || BLANK.about}</span><span class="bar" style="display:block;--c:${color(cat)}"><i style="width:${Math.max(0, L.percent(g.sum, L.positiveSum(about)))}%"></i></span></span><span class="amt num">${yen(g.sum)}<small>${g.count}件</small></span></div>`)}</div>` : ''}</section>${txGroups(inCat.slice(0, ui.limit).map((t) => t.orig || t))}${inCat.length > ui.limit ? h`<button class="btn" data-a="more">さらに表示</button>` : ''}`;
    }
    return h`${spanNav()}${gs.length ? h`<div class="grid2"><div><section class="card">${catDonut(gs, sideName(), total)}</section></div><div><section class="card"><div class="rows">${gs.map((g) => catBar(g, L.positiveSum(gs)))}</div></section></div></div>` : h`<p class="empty">この期間の${sideName()}はありません。</p>`}`;
  },
  trend() {
    const yearly = ui.trend === 'year',
      n = S.node(ui.trendCat),
      mark = ui.trendMark,
      all = n || mark ? sideAll() : sideFlows(sideAll()),
      tx = all.filter((t) => (!n || (belongs(t, n.id) && !t.flow)) && (!mark || belongs(t, mark)));
    const name =
        [
          n && n.path.map((x) => S.node(x).name).join(' › '),
          mark && `#${groupName(mark)}`,
          isIn() && ui.anPayer && (ui.anPayer.slice(1) || BLANK.payer),
          isIn() && ui.anAbout && (ui.anAbout.slice(1) || BLANK.about),
        ]
          .filter(Boolean)
          .join(' ・ ') || sideName(),
      fill = n ? color(S.catMap().get(n.path[0])) : 'var(--c1)';
    const data = yearly
      ? yearTrend(tx)
      : months12()
          .map((ym) => ({ name: mlabel(ym), label: `${Number(ym.slice(5))}月`, list: L.inRange(tx, L.periodRange(ym)) }))
          .map((d) => ({ ...d, payment: spent(d.list) }));
    const parts = trendParts(n),
      bars = data.map((d) => ({ ...d, ...(parts && { stack: parts.split(d.list) }) }));
    // 途中の年を入れると平均が低く出るので、1年分そろった年だけで平均する
    const act = yearly ? data.filter((d) => !d.part) : data.filter((d) => d.payment),
      avg = act.length ? Math.round(act.reduce((s, d) => s + d.payment, 0) / act.length) : 0;
    return h`${seg('trend', ui.trend, [
      ['month', '月ごと'],
      ['year', '年ごと'],
    ])}<div class="filters two">${catFilters('trendCat', 'trendMark')}</div>${yearly ? '' : periodNav()}
      <section class="card"><header><h2>${name}の推移（${yearly ? '全期間' : '12か月'}）</h2></header>
      ${columns(
        bars.map((d) => ({
          ...d,
          tip: `${d.name}${d.part ? `（${d.part}）` : ''}\n${parts ? '合計 ' : ''}${yen(d.payment)}${
            parts
              ? d.stack
                  .filter((p) => p.value)
                  .map((p) => `\n${p.name} ${yen(p.value)}`)
                  .join('')
              : ''
          }`,
        })),
        fill,
      )}${data.some((d) => d.part) ? h`<p class="sub">薄い色は、1年分そろっていない年です。</p>` : ''}${bars.some((d) => d.stack?.some((p) => p.value < 0)) ? h`<p class="sub">値引きや返金でマイナスになった分は、0より下に描いています。合計はその分を引いた金額です。</p>` : ''}${
        parts
          ? trendLegend(
              parts,
              data.flatMap((d) => d.list),
              n,
            )
          : ''
      }</section>
      <section class="card hero"><p class="sub">${yearly ? `1年の平均（1年分そろった${act.length}年）` : `1か月の平均（記録がある${act.length}か月）`}</p><p class="big num">${act.length ? yen(avg) : '—'}</p></section>
      <section class="card"><div class="rows">${[...data].reverse().map((d) => h`<div class="row"><span class="mid"><span class="t">${d.name}</span>${d.part && h`<span class="s">${d.part}</span>`}</span><span class="amt num">${yen(d.payment)}</span></div>`)}</div></section>`;
  },
  year() {
    const ms = L.yearMonths(ui.year, firstMonth()),
      range = L.yearRange(ui.year, firstMonth()),
      tx = sideFlows(L.inRange(sideAll(), range), range);
    const rowOf = (name, arr, cls = '') =>
      h`<tr class="${cls}"><th scope="row">${name}</th>${arr.map((v) => h`<td>${v ? v.toLocaleString() : '–'}</td>`)}<td class="sum">${arr.reduce((a, b) => a + b, 0).toLocaleString()}</td></tr>`;
    const per = ms.map(() => []);
    tx.forEach((t) => per[ms.indexOf(L.periodOf(t.date))].push(t));
    const tot = per.map((x) => spent(x));
    const maps = per.map((x) => new Map(groupSum(x, (t) => t.categoryId).map((g) => [g.key, g.sum])));
    const byCat = [...sideCats(), { id: '', name: '未分類' }, ...Object.values(FLOWS)]
      .map((c) => [c.name, maps.map((m) => m.get(c.id) || 0)])
      .filter(([, a]) => a.some(Boolean))
      .map(([n, a]) => rowOf(n, a));
    return h`${yearNav()}<section class="card"><div class="scroll"><table><thead><tr><th>円</th>${ms.map((m) => h`<th scope="col">${Number(m.slice(5))}月</th>`)}<th scope="col">合計</th></tr></thead><tbody>${rowOf(sideName(), tot, 'sum')}${byCat}</tbody></table></div></section>`;
  },
  about() {
    return ANALYSIS.by('about');
  },
  by(k = 'place') {
    const tx = spanTx(),
      none = k === 'about' ? BLANK.about : isIn() ? BLANK.payer : 'お店の記入なし',
      gs = groupSum(tx, (t) => t[k] || ''),
      base = L.positiveSum(gs);
    // 収入は、支払元の下に名目ごと、名目の下に支払元ごとの内訳を出す
    const other = k === 'about' ? 'place' : 'about',
      inner = (key) => {
        const list = isIn() ? tx.filter((t) => (t[k] || '') === key) : [];
        return list.some((t) => t[other]) ? groupSum(list, (t) => t[other] || '') : [];
      };
    return h`${spanNav()}${gs.length ? h`<section class="card"><div class="rows">${gs.map((g) => h`<div class="row"><span class="mid"><span class="t">${g.key || none}</span><span class="bar" style="display:block;--c:var(--c1)"><i style="width:${Math.max(0, L.percent(g.sum, base))}%"></i></span>${inner(g.key).map((n) => h`<span class="s wrap num">${n.key || (other === 'about' ? BLANK.about : BLANK.payer)} ${yen(n.sum)}（${n.count}件）</span>`)}</span><span class="amt num">${yen(g.sum)}<small>${g.count}件</small></span></div>`)}</div></section>` : h`<p class="empty">この期間の記録はありません。</p>`}`;
  },
};

Object.assign(views, {
  analysis() {
    if (ui.an === (isIn() ? 'mark' : 'about')) ui.an = 'cat';
    const tabs = h`<div class="seg" role="group" aria-label="分析するもの">${choices(
      'side',
      [
        ['out', '支出'],
        ['in', '収入'],
        ['pl', '収支'],
        ['asset', '資産'],
      ],
      ui.side || 'out',
    )}</div>${TRENDS[ui.side] ? '' : seg('an', ui.an, [['cat', 'カテゴリ'], ['trend', '推移'], ['year', '年間表'], ['by', isIn() ? '支払元' : 'お店'], isIn() ? ['about', '名目'] : ['mark', 'タグ']])}`;
    // 上の2段（見方、分析するもの）は、何を選んでも同じ位置に出す
    return h`${head('分析')}${viewSeg()}${tabs}${TRENDS[ui.side] ? TRENDS[ui.side]() : h`${isIn() ? h`<div class="filters two in">${incFilters('anPayer', 'anAbout')}</div>` : ''}${ANALYSIS[ui.an]()}`}`;
  },
});

Object.assign(actions, {
  'trend-cat': (d) => {
    ui.trendCat = d.id;
    render(true);
  },
  'an-mark': (d) => {
    ui.anMark = d.id || null;
    ui.limit = 300;
    render(true);
  },
  'an-genre': (d) => {
    ui.anGenre = d.id || null;
    ui.limit = 300;
    render(true);
  },
  'an-cat': (d) => {
    ui.anCat = d.id || null;
    ui.anGenre = null;
    ui.an = 'cat';
    if (route() !== 'analysis') {
      Object.assign(ui, { side: d.side || 'out', anPayer: '', anAbout: '' });
      ui.span = 'month';
      toNow();
    }
    go('analysis');
  },
  side: (d) => {
    Object.assign(ui, { side: d.v, anCat: null, anGenre: null, trendCat: '', trendMark: '', anPayer: '', anAbout: '' });
    render(true);
  },
  'pl-in': (d) => {
    actions['pl-cat'](d);
    ui.side = 'in';
  },
  'pl-cat': (d) => {
    ui.side = 'out';
    ui.anCat = d.id || null;
    ui.anGenre = null;
    ui.an = 'cat';
    go('analysis');
  },
});
