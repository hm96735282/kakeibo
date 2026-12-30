// 収支と資産の画面
import * as L from './lib.js';
import * as M from './money.js';
import * as S from './store.js';
import { catBar } from './analysis.js';
import { asset, assetName, dueOf, itemOf } from './assets.js';
import { basisNote, seenAssets, viewSeg } from './basis.js';
import { doneRow, folded } from './details.js';
import { h } from './html.js';
import { FAR, signed, sum, today, yen } from './lib.js';
import { ALL_FORMS, FORMS, PAY, formOf } from './names.js';
import { views } from './registry.js';
import { firstMonth, head, md, spanNav, textLine, ui, yearName, ymd } from './ui.js';
import { priced } from './values.js';

// 収支。cash は預金・現金の増減、net は純資産の増減を合計にする
const OTHERS = {
  ...Object.fromEntries(
    ALL_FORMS.flatMap((f) => [
      [f.out, [f.icon, f.outName]],
      [f.back, [f.icon, f.backName]],
    ]),
  ),
  buy: ['📈', '株式購入'],
  sell: ['📈', '株式売却'],
  set: ['👛', '実際の額に合わせた分'],
};
export const result = (r, basis = ui.basis || 'cash') => {
  const s = M.statement(S.money(FAR).log, r.start, r.end),
    of = (l) => sum(l.map((t) => t.amount)),
    cash = basis === 'cash',
    keep = (l) => l.filter((t) => !t.flow && !(cash && t.due)),
    real = s.real + (cash ? s.unpaid : 0);
  const incomes = keep(s.incomes).map((t) => (t.id ? t : { ...t, ...S.interestIn() })),
    expenses = keep(s.expenses),
    repaid = cash ? s.repaid : [],
    paid = cash ? s.paid : [];
  // 実収入・実支出のほかに、預金・現金が動いたもの。まとめた名前は付けず、それぞれの名前で並べる
  const names = (l) => [...new Set(l.map((t) => asset(t.assetId || t.id)?.name).filter(Boolean))].slice(0, 4).join('、'),
    ex = (ic, name, v, sub = '') => ({ ic, name, v, sub }),
    marks = (l) => of(l.filter((t) => t.flow)),
    other = (k) => ex(...OTHERS[k], s.others.get(k) || 0),
    neg = (k) => ex(...OTHERS[k], -(s.others.get(k) || 0));
  const pack = (l) => (cash ? l.filter((e) => e.v) : []),
    ins = pack([
      ex('💳', '借入', of(s.loans), names(s.loans)),
      ...ALL_FORMS.map((f) => other(f.back)),
      ex('🔁', '実収入に入れない記録', marks(s.incomes)),
    ]);
  const outs = pack([
    ex('💳', '借金返済', of(repaid), names(repaid)),
    ...ALL_FORMS.map((f) => neg(f.out)),
    ex('⏳', PAY, of(paid), names(paid)),
    ex('🔁', '実支出に入れない記録', marks(s.expenses)),
  ]);
  const total = (l) => sum(l.map((e) => e.v)),
    got = of(incomes),
    spentReal = of(expenses);
  return {
    ...s,
    basis,
    incomes,
    expenses,
    real,
    got,
    spentReal,
    ins,
    outs,
    rest: pack(['buy', 'sell', 'set'].map(other)),
    income: got + total(ins),
    expense: spentReal + total(outs),
    has: s.incomes.length > 0 || s.loans.length > 0 || (!cash && s.gains.length > 0),
    total: cash ? s.cash : s.net,
  };
};
const bars = (p) => {
  const m = Math.max(p.income, p.expense, 1),
    one = (cls, name, v) =>
      h`<div class="${cls}"><p><span class="k">${name}</span><b class="num">${yen(v)}</b></p><i style="width:${Math.max(0, (v / m) * 100)}%"></i></div>`;
  return h`<div class="cmp">${one('in', p.basis === 'cash' ? '収入' : '実収入', p.income)}${one('out', p.basis === 'cash' ? '支出' : '実支出', p.expense)}</div>`;
};
// 合計の内訳。純資産のほうは、資産の画面の「理由」にも使う
const netRows = (p) =>
  h`${textLine('実収入 − 実支出', signed(p.real))}${p.gain ? textLine('値動きなど', signed(p.gain), S.brokerOut() ? '払わないことにした分など' : '株式の値動きや、払わないことにした分など') : ''}${p.marked ? textLine('実収支に入れない記録', signed(p.marked), '相手の資産や借金を登録していないので、純資産も増減します') : ''}${p.adj ? textLine('実際の額に合わせた分', signed(p.adj), '記録し忘れなど') : ''}${p.open ? textLine('前からある資産と借金の登録', signed(p.open)) : ''}`;
const cashRows = (p) =>
  h`${textLine('実収入 − 実支出', signed(p.real))}${p.ins.map((e) => textLine(e.name, signed(e.v)))}${p.outs.map((e) => textLine(e.name, signed(-e.v)))}${p.rest.map((e) => textLine(e.name, signed(e.v)))}`;
export const unpaidNote = (p) =>
  p.unpaid ? h`<p class="sub num" style="margin-top:8px">このほかに、未払いの支出 ${yen(p.unpaid)}。預金・現金は減っていません。</p>` : '';
// 収入の記録がない期間は、赤字とは表示せず、支出だけを出す
// 収入がないときは、支出の合計だけを出す
export const hero = (name, p, r) => {
  if (!p.has)
    return h`<section class="card hero"><p class="sub">${name}の${p.basis === 'cash' ? '支出' : '実支出'}</p><p class="big num">${yen(p.expense)}</p>${p.outs.length ? h`<p class="sub num">うち${p.outs.map((e) => `${e.name} ${yen(e.v)}`).join('、')}</p>` : ''}${p.basis === 'cash' ? unpaidNote(p) : ''}<p class="sub">収入の記録はまだありません。入れると、収支を計算します。</p></section>`;
  const cash = p.basis === 'cash',
    at = (d) => S.money(d)[cash ? 'cash' : 'net'],
    from = at(L.addDays(r.start, -1));
  return h`<section class="card hero"><p class="sub">${name}の${cash ? '現金収支' : '実収支'}（${cash ? '預金・現金' : '純資産'}の増減）</p><p class="big num">${signed(p.total)}</p><p class="sub num">${cash ? '預金・現金' : '純資産'} ${yen(from)} → ${yen(at(r.end))}</p>
      ${cash ? (p.ins.length || p.outs.length || p.rest.length ? h`<div class="rows split">${cashRows(p)}</div>` : '') : h`<div class="rows split">${netRows(p)}</div>`}${bars(p)}${cash ? unpaidNote(p) : ''}</section>`;
};
const gainName = (e) => {
  const a = asset(e.r.assetId);
  return a ? assetName(a) : '';
};
const yearEnd = (m) => m.date.endsWith('-12-31');
const gainWhy = (e) =>
  e.kind === 'value'
    ? `${yearEnd(e) ? '年末' : md(e.date)}の${priced(asset(e.r.assetId)) ? '時価' : '額'}に直した分　${yen(e.was)} → ${yen(e.book)}`
    : e.kind === 'sell'
      ? `${md(e.date)}に売った分`
      : e.kind === 'waive'
        ? `${md(e.date)}に、払わないことにした分`
        : e.kind === 'pay'
          ? `${md(e.date)}に、元の額より多く払った分`
          : e.kind === 'back'
            ? `${md(e.date)}に、元の額より少なく戻った分`
            : `${md(e.date)}の返済で減った、これから払う利息など`;
const doneDebts = (end) =>
  folded(
    '返し終わった借金',
    S.assets()
      .filter((a) => a.type === 'debt' && a.date <= end && !(itemOf(a.id)?.left > 0))
      .map((a) => doneRow(a, 'debt', `${ymd(a.date)}に借りた ${yen(a.got ?? a.amount)}`)),
  );
const doneDues = (end) =>
  folded(
    '済んだ未払い分',
    S.txs()
      .filter((t) => t.due && t.date <= end && !(itemOf(t.id)?.left > 0))
      .map((t) => dueOf(t.id))
      .map((a) => doneRow(a, 'due', `${ymd(a.date)}の支出 ${yen(a.amount)}`)),
  );
// 分析の画面に出す、収支と資産の推移。月ごとは選んだ月までの12か月、年ごとは全期間
// 預けた・貸したお金は、種類ごとに分けて見せる。ないものは出さない
export const byForm = (s, f) =>
  sum([...s.items.values()].filter((i) => i.type === 'deposit' && formOf(asset(i.id)?.form) === f).map((i) => i.left));
const hasForm = (f) => seenAssets().some((a) => a.type === 'deposit' && formOf(a.form) === f);
export const formRows = () => ALL_FORMS.filter(hasForm);
export const dayName = (d) => (Number(d) === 31 ? '末日' : `${d}日`);
// 左に資産、右に負債と純資産を、金額に合わせた高さで並べる
function boxes(s) {
  const left = [['預金・現金', s.cash], ...ALL_FORMS.map((f) => [f.name, byForm(s, f)]), ['株式・投資信託', s.stock]]
      .filter(([, v]) => v)
      .map((b) => [...b, 'asset']),
    right = [
      ['負債', s.debt, 'debt'],
      ['純資産', s.net, 'own'],
    ].filter(([, v]) => v);
  if (s.net < 0) {
    left.push(['負債のほうが多い分', -s.net, 'lack']);
    right.pop();
  }
  const all = Math.max(s.assets, s.debt);
  if (all <= 0 || left.some(([, v]) => v < 0)) return '';
  const col = (list) =>
    h`<div>${list.sort((a, b) => (a[2] === b[2] ? b[1] - a[1] : 0)).map(([name, v, cls]) => h`<div class="b ${cls} ${v / all < 0.14 ? 'thin' : ''}" style="flex:${v / all < 0.14 ? 'none' : `${v} 1 0`}">${name}<b class="num">${yen(v)}</b></div>`)}</div>`;
  return h`<div class="bal">${col(left)}${col(right)}</div><p class="sub">左が持っているもの、右がその内訳です。</p>`;
}

Object.assign(views, {
  pl() {
    const yearly = ui.span === 'year',
      r = yearly ? L.yearRange(ui.year, firstMonth()) : L.periodRange(ui.period),
      basis = ui.basis || 'cash',
      p = result(r, basis),
      name = yearly ? yearName(ui.year) : `${Number(ui.period.slice(5))}月`;
    const by = L.groupSum(p.incomes, (t) => t.categoryId),
      posIn = L.positiveSum(by),
      cats = L.groupSum(p.expenses, (t) => t.categoryId),
      pos = L.positiveSum(cats);
    const row = (ic, name, v, s = '', pct = '') =>
      h`<div class="row"><span class="ico plain">${ic}</span><span class="mid"><span class="t wrap">${name}</span>${s}</span><span class="amt num">${v}${pct && h`<small>${pct}</small>`}</span></div>`;
    // 実収入（実支出）の小計のあとに、借入や返済などを並べる
    const extra = (name, v, list) =>
      list.length
        ? h`${textLine(name, yen(v), '', 'tot')}${list.map((e) => row(e.ic, e.name, yen(e.v), e.sub ? h`<span class="s wrap">${e.sub}</span>` : ''))}`
        : '';
    return h`${head('収支')}${viewSeg()}${spanNav()}${hero(name, p, r)}<p class="sub" style="margin:-4px 4px 14px">${basisNote(basis)}</p>
        <div class="grid2"><div><section class="card"><header><h2 class="in"><span class="k">${basis === 'cash' ? '収入' : '実収入'}</span></h2><b class="num">${yen(p.income)}</b></header>${by.length || p.ins.length ? h`<div class="rows">${by.map((g) => catBar(g, posIn, 'pl-in'))}${extra('実収入', p.got, p.ins)}</div>` : h`<p class="sub">この期間の収入の記録はありません。</p>`}</section>
        ${p.rest.length ? h`<section class="card"><header><h2>${p.rest.some((e) => e.ic === '📈') ? '株式' : '預金・現金の調整'}</h2><b class="num">${signed(sum(p.rest.map((e) => e.v)))}</b></header><div class="rows">${p.rest.map((e) => row(e.ic, e.name, signed(e.v)))}</div><p class="sub" style="margin-top:10px">収入にも支出にも入れず、預金・現金の増減として数えます。</p></section>` : ''}
        ${basis === 'cash' || !p.gains.length ? '' : h`<section class="card"><header><h2>値動きなど</h2><b class="num">${signed(p.gain)}</b></header><div class="rows">${p.gains.map((e) => textLine(gainName(e), signed(e.gain), gainWhy(e)))}</div>${p.gains.some((e) => e.kind === 'value' && asset(e.r.assetId)?.type === 'stock') ? h`<p class="sub" style="margin-top:10px">時価は、見込みの税金を引いた額で計算しています。</p>` : ''}</section>`}</div>
        <div><section class="card"><header><h2 class="out"><span class="k">${basis === 'cash' ? '支出' : '実支出'}</span></h2><b class="num">${yen(p.expense)}</b></header>${cats.length || p.expense ? h`<div class="rows">${cats.map((g) => catBar(g, pos, 'pl-cat'))}${extra('実支出', p.spentReal, p.outs)}</div>` : h`<p class="sub">この期間の支出はありません。</p>`}</section></div></div>`;
  },
  assets() {
    const st = S.start();
    // 選んだ月か年の終わり（途中なら今日）の内訳と、その前の月か年の終わりからの増減
    const yearly = ui.span === 'year',
      range = yearly ? L.yearRange(ui.year, firstMonth()) : L.periodRange(ui.period),
      end = range.end < today() ? range.end : today(),
      s = S.money(end);
    if (!s.started) return h`${head('資産')}${viewSeg()}${spanNav()}<p class="empty">資産の計算は、${ymd(st.date)}からです。</p>`;
    const prev = S.money(L.addDays(range.start, -1)),
      first = !prev.started,
      basis = ui.basis || 'cash',
      isCash = basis === 'cash',
      key = isCash ? 'cash' : 'net',
      what = isCash ? '預金・現金' : '純資産',
      t = result({ start: range.start, end }, basis),
      was = first ? st.cash : prev[key],
      cur = end === today();
    const name = yearly ? yearName(ui.year) : `${Number(ui.period.slice(5))}月`,
      before = yearly ? `${yearName(ui.year - 1)}末` : `${Number(L.addMonths(ui.period, -1).slice(5))}月末`,
      last = yearly ? '前の年末' : '先月末',
      at = cur ? '今日' : `${name}末`;
    const diff = (a, b) => (first ? '' : a === b ? h`<small>変わりなし</small>` : h`<small>${last}より ${signed(a - b)}</small>`);
    const row = (act, name, v, sub, d) =>
      h`<button class="row" data-a="${act}"><span class="mid"><span class="t">${name}</span><span class="s wrap">${sub}</span></span><span class="amt num">${yen(v)}${d}</span></button>`;
    const n = (type) => [...s.items.values()].filter((i) => i.type === type && (type === 'stock' ? i.cost > 0 || i.book > 0 : i.left > 0)),
      stocks = n('stock'),
      priced = stocks.length && stocks.every((i) => i.price),
      debts = n('debt'),
      dues = n('due').filter((i) => asset(i.id));
    // 現金収支では預金・現金、実収支では純資産を主にして、増減の理由も、それぞれの収支の内訳で出す
    const top = h`<section class="card hero"><p class="sub">${at}の${isCash ? '預金・現金' : '純資産（資産から負債を引いた、自分の分）'}</p><p class="big num">${yen(s[key])}</p><p class="sub">${first ? `${ymd(st.date)}の0円から計算しています` : `${last}より ${signed(s[key] - prev[key])}`}</p>${isCash ? h`<button class="link" style="margin-top:8px" data-a="cash">今月の動きと計算のしかた</button>` : boxes(s)}</section>
        <section class="card"><header><h2>${name}に${what}が${s[key] === was ? '変わらなかった' : s[key] > was ? '増えた' : '減った'}理由</h2></header><div class="rows">${textLine(first ? `${ymd(st.date)}の始まり` : `${before}の${what}`, yen(was))}${isCash ? cashRows(t) : netRows(t)}${textLine(cur ? `今の${what}` : `${name}末の${what}`, yen(s[key]), '', 'tot')}</div><p class="sub" style="margin-top:12px">${isCash ? `借入、返済、定期預金の出し入れ${S.brokerOut() ? '' : '、株式の売買'}も、預金・現金の増減として数えます。` : `借入、返済、定期預金の出し入れ${S.brokerOut() ? '' : '、株式の購入'}は、お金の置き場所が変わるだけなので、純資産は増減しません。`}</p></section>`;
    const cashRow = row('cash', '預金・現金', s.cash, '自動で計算', diff(s.cash, prev.cash));
    return h`${head('資産')}${viewSeg()}${spanNav()}${seenAssets().length ? '' : h`<p class="note">借金や定期預金${S.brokerOut() ? '' : '、株式'}は、「入力」の「区分」から記録すると、ここに出ます。</p>`}
        <div class="grid2"><div>${top}</div>
        <div>${isCash ? h`<p class="sub" style="margin:4px 4px 10px">次は、預金・現金には入らないものです。合わせた額は「実収支」で見られます。</p>` : ''}<section class="card"><header><h2 class="asset"><span class="k">${isCash ? '預金・現金のほかの資産' : '資産（持っているもの）'}</span></h2><b class="num">${yen(s.assets - (isCash ? s.cash : 0))}</b></header><div class="rows">${isCash ? '' : cashRow}${ALL_FORMS.filter(
          (f) => f === FORMS[0] || hasForm(f),
        ).map((f) => {
          const l = n('deposit').filter((i) => formOf(asset(i.id)?.form) === f);
          return row(
            h`deposits" data-v="${f.out}`,
            f.name,
            byForm(s, f),
            l.length ? `${l.length}件` : 'なし',
            diff(byForm(s, f), byForm(prev, f)),
          );
        })}${S.brokerOut() ? '' : row('stocks', '株式・投資信託', s.stock, !stocks.length ? 'NISAと特定口座' : priced && sum(stocks.map((i) => i.tax)) ? `時価 ${yen(sum(stocks.map((i) => i.price)))} − 見込みの税金 ${yen(sum(stocks.map((i) => i.tax)))}` : `${stocks.length}件。時価か、買った額`, diff(s.stock, prev.stock))}</div></section>
        <section class="card"><header><h2 class="debt"><span class="k">負債（これから払うもの）</span></h2><b class="num">${yen(s.debt)}</b></header>${
          debts.length
            ? h`<div class="rows">${debts.map((i) => {
                const a = asset(i.id);
                return h`<button class="row" data-a="debt" data-id="${a.id}"><span class="mid"><span class="t">${a.name}</span><span class="s wrap">${a.monthly ? `毎月${dayName(a.day)}に${yen(a.monthly)}ずつ、自動で減ります` : a.lender || '返したときに記録します'}</span></span><span class="amt num">${yen(i.left)}${prev.items.has(a.id) ? diff(i.left, prev.items.get(a.id).left) : ''}</span></button>`;
              })}</div>`
            : dues.length
              ? ''
              : h`<p class="sub">登録した借金はありません。</p>`
        }${
          dues.length
            ? h`<div class="rows">${dues.map((i) => {
                const a = asset(i.id);
                return h`<button class="row" data-a="due" data-id="${a.id}"><span class="mid"><span class="t">${a.name}</span><span class="s">未払い</span></span><span class="amt num">${yen(i.left)}</span></button>`;
              })}</div>`
            : ''
        }${doneDebts(end)}${doneDues(end)}</section></div></div>`;
  },
});
