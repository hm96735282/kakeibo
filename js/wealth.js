// 収入・収支・資産・借金の画面。app.js の部品を受け取って、画面・入力シート・操作を返す
import * as L from './lib.js';
import * as M from './money.js';
import * as S from './store.js';
import { h, raw } from './html.js';
import { pairs, worth } from './charts.js';

const { yen, today } = L;
const signed = (n) => `${n < 0 ? '−' : n ? '+' : ''}¥${Math.abs(n).toLocaleString('ja-JP')}`;
const md = (d) => `${Number(d.slice(5, 7))}月${Number(d.slice(8))}日`;
const ymd = (d) => `${d.slice(0, 4)}年${md(d)}`;
const sum = (a) => a.reduce((x, y) => x + y, 0);
// はじめからある収入の種類。ほかの種類は本人が足す（store.js の sources）
const INCOMES = [['salary', '💼', '給与'], ['bonus', '🎁', '賞与'], ['dividend', '📈', '配当・分配金'], ['interest', '🏦', '利息'], ['benefit', '📮', '給付']];
// 給与から引かれるもの。支出のカテゴリ（税金・社会保険料の小カテゴリ）に記録する
const DEDUCT = [['k16-1-1', '所得税'], ['k16-1-2', '住民税'], ['k16-2-4', '健康保険料'], ['k16-2-5', '介護保険料'], ['k16-2-6', '子ども・子育て支援金'], ['k16-2-2', '厚生年金保険料'], ['k16-2-7', '雇用保険料']];
// 源泉徴収票のように、社会保険料が合計しか分からないとき
const SOCIAL = ['k16-2', '社会保険料（合計）'], ALL = [...DEDUCT, SOCIAL];
const YEAR_END = '年末調整の還付';
const isPay = (type) => type === 'salary' || type === 'bonus';
const TAX = 'k16-1';
const ACCT = { nisa: 'NISA', tokutei: '特定口座' };
const FORMS = ['定期預金', '債券', '人に貸したお金', 'そのほか'];
const MOVES = [['borrow', '借りた'], ['repay', '返した'], ['lend', '預けた・貸した'], ['back', '戻ってきた'], ['buy', '株を買った'], ['sell', '株を売った'], ['refund', '立替が戻った']];

export function wealth(x) {
  const { ui, field, option, seg, head, icon, shell, toast, render, openSheet, closeSheet, drawSheet, confirmSheet, netButton, spanNav, periodNav, spent, catBar, groupSum, mlabel, fulldate, memoInput, yearName, firstMonth, plTabs } = x;
  const form = () => x.form();
  const payers = () => [...new Set([...S.incomes()].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).map((t) => t.payer).filter(Boolean))].slice(0, 30);
  const types = () => [...INCOMES, ...S.sources().map((t) => [t.id, t.icon, t.name])];
  const incType = (k) => { const t = types().find((v) => v[0] === k); return t ? { icon: t[1], name: t[2] } : { icon: '💰', name: 'そのほか' }; };
  const rate = () => S.setting('rate', M.RATE);
  const asset = (id) => S.assets().find((a) => a.id === id);
  const label = (a) => (a.type === 'stock' ? `${a.name}（${ACCT[a.acct]}）` : a.name);
  const FAR = '9999-12-31';
  const now = () => S.money(today());
  const item = (id) => now().items.get(id);
  const open = (type) => S.assets().filter((a) => a.type === type && (type === 'stock' ? item(a.id)?.cost > 0 || item(a.id)?.book > 0 : item(a.id)?.left > 0));

  // ---------- 収支 ----------
  const inc = (r) => [...S.incomes().filter((t) => t.date >= r.start && t.date <= r.end),
    ...S.money(FAR).log.filter((e) => e.interest && e.date >= r.start && e.date <= r.end).map((e) => ({ type: 'interest', amount: e.interest, date: e.date }))];
  const gains = (r) => S.money(FAR).log.filter((e) => e.gain && e.date >= r.start && e.date <= r.end);
  const payersOf = (list, type) => { const by = L.groupSum(list.filter((t) => t.type === type && t.payer), (t) => t.payer); return by.length ? h`<span class="s wrap">${by.slice(0, 4).map((g) => (by.length > 1 ? `${g.key} ${yen(g.sum)}` : g.key)).join('、')}${by.length > 4 ? 'など' : ''}</span>` : ''; };
  // 収支に入れる支出。会社から戻る立替（払い戻しあり）は入れない
  const own = (r) => L.inRange(S.txs(), r).filter((t) => !t.refund);
  const lent = (r) => L.inRange(S.txs(), r).filter((t) => t.refund && !t.excluded);
  const lentNote = (r) => { const l = lent(r); return l.length ? h`<p class="sub num" style="margin-top:8px">このほかに払い戻しありの支出 ${yen(L.spent(l))}（${l.length}件）。収支には入れません。</p>` : ''; };
  const result = (r) => { const list = inc(r), g = gains(r), income = sum(list.map((t) => t.amount)), expense = L.spent(own(r)), gain = sum(g.map((e) => e.gain)); return { list, gains: g, income, expense, gain, has: list.length > 0 || g.length > 0, total: income - expense + gain }; };
  const line = (t, v, s = '', cls = '') => h`<div class="row ${cls}"><span class="mid"><span class="t wrap">${t}</span>${s && h`<span class="s wrap">${s}</span>`}</span><span class="amt num">${v}</span></div>`;
  const bars = (p) => { const m = Math.max(p.income, p.expense, 1), one = (cls, name, v) => h`<div class="${cls}"><p><span class="k">${name}</span><b class="num">${yen(v)}</b></p><i style="width:${Math.max(0, (v / m) * 100)}%"></i></div>`; return h`<div class="cmp">${one('in', '収入', p.income)}${one('out', '支出', p.expense)}</div>`; };
  // 収入の記録がない期間は、赤字とは表示せず、支出だけを出す
  // shown を渡すと、収入の記録がないときに、その支出（払い戻しありを含むかは画面の設定どおり）を出す
  const hero = (name, p, extra = '', shown) => (p.has
    ? h`<section class="card hero"><p class="sub">${name}の収支</p><p class="big num">${signed(p.total)}</p>${p.gains.length ? h`<div class="rows split">${line('ふだんの収支', signed(p.income - p.expense), '収入 − 支出')}${line('株式などの損益', signed(p.gain))}</div>` : ''}${bars(p)}${extra}</section>`
    : h`<section class="card hero"><p class="sub">${name}の支出${shown && ui.noRefund ? '（払い戻しありを除く）' : ''}</p><p class="big num">${yen(shown ? shown.sum : p.expense)}</p>${shown ? shown.note : extra}<p class="sub">収入の記録はまだありません。入れると、収支を計算します。</p></section>`);
  const gainName = (e) => { const a = asset(e.r.assetId); return a ? label(a) : ''; };
  const gainWhy = (e) => (e.kind === 'value' ? `年末の時価に直した分　${yen(e.was)} → ${yen(e.book)}` : e.kind === 'sell' ? `${md(e.date)}に売った分` : e.kind === 'back' ? `${md(e.date)}に、預けた額より少なく戻った分` : `${md(e.date)}の返済で減った、これから払う利息など`);
  const views = {
    pl() {
      const yearly = ui.span === 'year', r = yearly ? L.yearRange(ui.year, firstMonth()) : L.periodRange(ui.period), p = result(r), name = yearly ? yearName(ui.year) : `${Number(ui.period.slice(5))}月`;
      const by = L.groupSum(p.list, (t) => t.type), cats = L.groupSum(own(r), (t) => t.categoryId), pos = L.positiveSum(cats);
      const ms = (yearly ? L.yearMonths(ui.year, firstMonth()) : Array.from({ length: 12 }, (_, i) => L.addMonths(ui.period, i - 11))).map((ym) => { const q = result(L.periodRange(ym)); return { label: `${Number(ym.slice(5))}月`, a: q.income, b: q.expense, tip: `${mlabel(ym)}\n収入 ${yen(q.income)}\n支出 ${yen(q.expense)}${q.has ? `\n収支 ${signed(q.income - q.expense)}` : '\n収入の記録なし'}${q.gains.length ? `\n株式などの損益 ${signed(q.gain)}` : ''}` }; });
      return h`${head('収支')}${plTabs('pl')}${spanNav()}${hero(name, p, lentNote(r))}
        <div class="grid2"><div><section class="card"><header><h2 class="in"><span class="k">収入</span></h2><b class="num">${yen(p.income)}</b></header>${by.length ? h`<div class="rows">${by.map((g) => h`<div class="row"><span class="ico plain">${incType(g.key).icon}</span><span class="mid"><span class="t">${incType(g.key).name}</span>${payersOf(p.list, g.key)}</span><span class="amt num">${yen(g.sum)}<small>${L.percent(g.sum, p.income).toFixed(1)}%</small></span></div>`)}</div>` : h`<p class="sub">この期間の収入の記録はありません。</p><button class="btn sm" style="margin-top:10px" data-a="kind" data-v="income">収入を入力</button>`}</section>
        ${p.gains.length ? h`<section class="card"><header><h2>株式などの損益</h2><b class="num">${signed(p.gain)}</b></header><div class="rows">${p.gains.map((e) => line(gainName(e), signed(e.gain), gainWhy(e)))}</div><p class="sub" style="margin-top:10px">年末の時価は、見込みの税金を引いた額で計算しています。</p></section>` : ''}</div>
        <div><section class="card"><header><h2 class="out"><span class="k">支出</span></h2><b class="num">${yen(p.expense)}</b></header>${cats.length ? h`<div class="rows">${cats.map((g) => catBar(g, pos, 'pl-cat'))}</div>` : h`<p class="sub">この期間の支出はありません。</p>`}</section></div></div>
        <section class="card"><header><h2>月ごとの収入と支出</h2></header><div class="legend"><span class="k in">収入</span><span class="k out">支出</span></div>${pairs(ms)}</section>`;
    },
    assets() {
      const st = S.start();
      const range = L.periodRange(ui.period), end = range.end < today() ? range.end : today(), s = S.money(end);
      if (!s.started) return h`${head('資産')}${periodNav()}<p class="empty">資産の計算は、${ymd(st.date)}からです。</p>`;
      const prev = S.money(L.addDays(range.start, -1)), first = !prev.started, t = M.sums(s.log, range.start, end), was = first ? st.cash + st.advance : prev.net, m = Number(ui.period.slice(5)), cur = end === today();
      const diff = (a, b) => (first ? '' : a === b ? h`<small>変わりなし</small>` : h`<small>先月より ${signed(a - b)}</small>`), mine = t.inc - t.exp;
      const row = (act, name, v, sub, d) => h`<button class="row" data-a="${act}"><span class="mid"><span class="t">${name}</span><span class="s wrap">${sub}</span></span><span class="amt num">${yen(v)}${d}</span></button>`;
      const n = (type) => [...s.items.values()].filter((i) => i.type === type && (type === 'stock' ? i.cost > 0 || i.book > 0 : i.left > 0)), stocks = n('stock'), priced = stocks.length && stocks.every((i) => i.price), debts = n('debt');
      const from = st.date.slice(0, 7), pts = Array.from({ length: 12 }, (_, i) => L.addMonths(ui.period, i - 11)).filter((ym) => ym >= from).map((ym) => { const e = L.periodRange(ym).end, q = S.money(e < today() ? e : today()); return { label: `${Number(ym.slice(5))}月`, up: q.assets, down: q.debt, net: q.net, tip: `${mlabel(ym)}${e > today() ? '（今日まで）' : '末'}\n資産 ${yen(q.assets)}\n負債 ${yen(q.debt)}\n純資産 ${yen(q.net)}` }; });
      return h`${head('資産')}${valueCard()}${periodNav()}${S.assets().length ? '' : h`<section class="card"><h2>借金や定期預金、株式を登録する</h2><p class="sub" style="margin:6px 0 12px">今あるものも、借りた日・預けた日・買った日の日付で入れてください。</p><div class="btns"><button class="btn sm" data-a="mv" data-v="borrow">借金</button><button class="btn sm" data-a="mv" data-v="lend">定期預金・債権</button><button class="btn sm" data-a="mv" data-v="buy">株式・投資信託</button></div></section>`}
        <div class="grid2"><div><section class="card hero"><p class="sub">純資産（資産から負債を引いた、自分の分）</p><p class="big num">${yen(s.net)}</p><p class="sub">${first ? `${ymd(st.date)}の0円から計算しています` : `先月末より ${signed(s.net - prev.net)}`}</p>${s.cash < 0 ? h`<p class="sub" style="margin-top:8px">${ymd(st.date)}の0円から計算しています。過去の収入を入れ終わるまでは、マイナスになります。</p>` : ''}${boxes(s)}</section>
        <section class="card"><header><h2>${m}月に純資産が${s.net === was ? '変わらなかった' : s.net > was ? '増えた' : '減った'}理由</h2></header><div class="rows">${line(first ? `${ymd(st.date)}の始まり` : `${Number(L.addMonths(ui.period, -1).slice(5))}月末の純資産`, yen(was))}${t.open ? line('前からある資産と借金の登録', signed(t.open)) : ''}${line(`${m}月の収支`, signed(mine), t.adv ? '会社の立替を除いた、自分の収入と支出' : '収入 − 支出')}${t.gain ? line('株式などの損益', signed(t.gain)) : ''}${t.adj ? line('実際の額に合わせた分', signed(t.adj), '記録し忘れなど。立替より多く戻った分も含む') : ''}${line(cur ? '今の純資産' : `${m}月末の純資産`, yen(s.net), '', 'tot')}</div><p class="sub" style="margin-top:12px">借入、返済、定期預金の出し入れ、株式の購入は、お金の置き場所が変わるだけなので、純資産は増減しません。</p></section></div>
        <div><section class="card"><header><h2 class="asset"><span class="k">資産（持っているもの）</span></h2><b class="num">${yen(s.assets)}</b></header><div class="rows">${row('cash', '預金・現金', s.cash, '自動で計算', diff(s.cash, prev.cash))}${row('deposits', '定期預金・債権', s.deposit, n('deposit').length ? `${n('deposit').length}件` : '定期預金、債券、人に貸したお金', diff(s.deposit, prev.deposit))}${row('stocks', '株式・投資信託', s.stock, !stocks.length ? 'NISAと特定口座' : priced && sum(stocks.map((i) => i.tax)) ? `年末の時価 ${yen(sum(stocks.map((i) => i.price)))} − 見込みの税金 ${yen(sum(stocks.map((i) => i.tax)))}` : `${stocks.length}件。年末の時価か、買った額`, diff(s.stock, prev.stock))}${row('advance', '立替中', s.advance, '会社から戻る予定の支出。自動で計算', diff(s.advance, prev.advance))}</div></section>
        <section class="card"><header><h2 class="debt"><span class="k">負債（これから払うもの）</span></h2><b class="num">${yen(s.debt)}</b></header>${debts.length ? h`<div class="rows">${debts.map((i) => { const a = asset(i.id); return h`<button class="row" data-a="debt" data-id="${a.id}"><span class="mid"><span class="t">${a.name}</span><span class="s wrap">${a.monthly ? `毎月${dayName(a.day)}に${yen(a.monthly)}ずつ、自動で減ります` : a.lender || '返したときに記録します'}</span></span><span class="amt num">${yen(i.left)}${prev.items.has(a.id) ? diff(i.left, prev.items.get(a.id).left) : ''}</span></button>`; })}</div>` : h`<p class="sub">登録した借金はありません。</p>`}<button class="btn sm" style="margin-top:14px" data-a="mv" data-v="borrow">借金を登録する</button></section></div></div>
        <section class="card"><header><h2>純資産の推移</h2></header><div class="legend"><span class="k asset">資産</span><span class="k debt">負債</span><span class="k net-k">純資産（線）</span></div>${worth(pts)}</section>`;
    },
  };
  const dayName = (d) => (Number(d) === 31 ? '末日' : `${d}日`);
  // 左に資産、右に負債と純資産を、金額に合わせた高さで並べる
  function boxes(s) {
    const left = [['預金・現金', s.cash], ['定期預金・債権', s.deposit], ['株式・投資信託', s.stock], ['立替中', s.advance]].filter(([, v]) => v).map((b) => [...b, 'asset']), right = [['負債', s.debt, 'debt'], ['純資産', s.net, 'own']].filter(([, v]) => v);
    if (s.net < 0) { left.push(['負債のほうが多い分', -s.net, 'lack']); right.pop(); }
    const all = Math.max(s.assets, s.debt); if (all <= 0 || left.some(([, v]) => v < 0)) return '';
    const col = (list) => h`<div>${list.sort((a, b) => (a[2] === b[2] ? b[1] - a[1] : 0)).map(([name, v, cls]) => h`<div class="b ${cls} ${v / all < 0.14 ? 'thin' : ''}" style="flex:${v / all < 0.14 ? 'none' : `${v} 1 0`}">${name}<b class="num">${yen(v)}</b></div>`)}</div>`;
    return h`<div class="bal">${col(left)}${col(right)}</div><p class="sub">左が持っているもの、右がその内訳です。</p>`;
  }
  // 年末の時価がまだのとき、翌年の2月から資産の画面に出す。ホームでは「お知らせ」に出す
  function valueCard() { const d = S.valuesDue(); return d ? h`<section class="card due"><h2>株式・投資信託の${d.year}年末の時価</h2><p class="sub" style="margin:6px 0 12px">${d.year}年12月31日の時価を入れると、${d.year}年の損益にさかのぼって入れます。</p><button class="btn pri" data-a="values">時価を入れる</button></section>` : ''; }
  // ホームの「お知らせ」に出すもの。時価の入力と、戻る予定の日が来た預け先
  const arrived = () => open('deposit').filter((a) => a.due && a.due <= today());
  const waiting = () => !!(S.valuesDue() || arrived().length);
  function notices(notice, btn) {
    const d = S.valuesDue();
    return [d && notice('📈', `株式・投資信託の${d.year}年末の時価を入れる`, `${d.year}年12月31日の時価を入れると、${d.year}年の損益にさかのぼって入れます。`, btn('入力', 'values', 'pri')),
      ...arrived().map((a) => notice('🏦', `${a.name}が戻る予定の日になりました`, `${fulldate(a.due)}・${yen(item(a.id).left)}。戻ってきた額を記録します。`, btn('入力', 'mv', 'pri', h`data-v="back" data-id="${a.id}"`)))].filter(Boolean);
  }
  function worthCard() {
    if (!S.incomes().length && !S.assets().length && !S.moves().length) return ''; // 支出しかないうちは、大きなマイナスになるだけなので出さない
    const s = now(), prev = S.money(L.addDays(`${today().slice(0, 7)}-01`, -1));
    return h`<section class="card hero"><header><p class="sub">純資産（今日）</p><button class="link" data-a="home-go" data-v="assets">資産</button></header><p class="big num">${yen(s.net)}</p>${prev.started ? h`<p class="sub">先月末より ${signed(s.net - prev.net)}</p>` : ''}<div class="two"><div class="asset"><span class="k">資産</span><b class="num">${yen(s.assets)}</b></div><div class="debt"><span class="k">負債</span><b class="num">${yen(s.debt)}</b></div></div></section>`;
  }
  // 次の返済と、満期などで戻る予定
  function planCard() {
    const list = [...open('debt').map((a) => { const p = M.nextPayment(a, item(a.id).left, today()); return p && { date: p.date, h: h`<button class="row" data-a="debt" data-id="${a.id}"><span class="mid"><span class="t">${a.name}の返済</span><span class="s">${fulldate(p.date)}・自動で記録</span></span><span class="amt num">${yen(p.amount)}</span></button>` }; }),
      ...open('deposit').filter((a) => a.due > today()).map((a) => ({ date: a.due, h: h`<button class="row" data-a="mv" data-v="back" data-id="${a.id}"><span class="mid"><span class="t">${a.name}</span><span class="s">${fulldate(a.due)}に戻る予定</span></span><span class="amt num">${yen(item(a.id).left)}</span></button>` }))].filter(Boolean).sort((a, b) => (a.date < b.date ? -1 : 1)).slice(0, 4);
    return list.length ? h`<section class="card"><header><h2>これからの予定</h2></header><div class="rows">${list.map((p) => p.h)}</div></section>` : '';
  }

  // ---------- 履歴に並べる、支出以外の記録 ----------
  // excluded を付け、支出の合計には入らないようにする
  function entries() {
    const log = new Map(S.money(FAR).log.map((e) => [e.r.id, e])), out = [], g = (v, name = '損益') => (v ? `${name} ${signed(v)}` : '');
    for (const t of S.incomes()) { const c = incType(t.type), a = t.stockId && asset(t.stockId); out.push({ ...t, entry: 'income', icon: c.icon, title: c.name, sub: [t.payer, a && label(a), t.memo], value: `+${yen(t.amount)}`, act: 'income-edit' }); }
    for (const a of S.assets()) {
      if (a.type === 'stock' && !a.opening) continue;
      const v = a.type === 'stock' ? a.opening.book : a.amount, name = a.opening ? { debt: '前からの借金', deposit: '前から預けていたお金', stock: '前から持っていた株' }[a.type] : { debt: '借りた', deposit: '預けた・貸した' }[a.type];
      out.push({ ...a, entry: 'move', icon: { debt: '💳', deposit: '🏦', stock: '📈' }[a.type], title: name, sub: [label(a), a.lender], value: yen(v), act: 'asset-edit' });
    }
    for (const m of S.moves()) {
      const a = asset(m.assetId), e = log.get(m.id); if (!['set', 'refund'].includes(m.type) && !a) continue;
      const [ic, title] = { repay: ['💳', '返した'], back: ['🏦', '戻ってきた'], buy: ['📈', '株を買った'], sell: ['📈', '株を売った'], value: ['📈', '年末の時価'], set: ['👛', '実際の額に合わせた'], refund: ['🏢', '立替が戻った'] }[m.type];
      out.push({ ...m, entry: 'move', icon: ic, title, sub: [a && label(a), m.auto && '自動で記録', m.memo], value: yen(m.type === 'repay' && e?.paid !== undefined ? e.paid : m.amount), note: m.type === 'back' ? (e?.interest ? g(e.interest, '利息') : g(e?.gain)) : ['set', 'refund'].includes(m.type) ? g(e?.adj, m.type === 'set' ? '差' : '立替より多い分') : g(e?.gain), act: m.type === 'value' ? 'values' : 'move-edit' });
    }
    return out.map((e) => ({ ...e, excluded: true, marks: [], sub: e.sub.filter(Boolean).join('・') })).sort((a, b) => (a.date !== b.date ? (a.date < b.date ? 1 : -1) : (b.createdAt || 0) - (a.createdAt || 0)));
  }
  const entryRow = (e, date) => h`<button class="row" data-a="${e.act}" data-id="${e.id}" data-y="${e.date.slice(0, 4)}"><span class="ico plain">${e.icon}</span><span class="mid"><span class="t">${e.title}</span><span class="s">${[date && fulldate(e.date), e.sub].filter(Boolean).join('・')}</span></span><span class="amt num ${e.entry === 'income' ? 'plus' : 'moved'}">${e.value}${e.note && h`<small>${e.note}</small>`}</span></button>`;
  const entrySlim = (e) => h`<button class="slim" data-a="${e.act}" data-id="${e.id}" data-y="${e.date.slice(0, 4)}"><span class="d num">${Number(e.date.slice(8))}日</span><span class="e plain">${e.icon}</span><span class="x">${e.sub || e.title}${e.sub && h`<small>${e.title}</small>`}</span><span class="amt num ${e.entry === 'income' ? 'plus' : 'moved'}">${e.value}${e.note && h`<small>${e.note}</small>`}</span></button>`;

  // ---------- 入力シート ----------
  const kindSeg = (cur) => h`<div class="seg" role="group" style="margin-top:4px">${[['tx', '支出'], ['income', '収入'], ['mv', '資産・借金']].map(([v, l]) => h`<button data-a="kind" data-v="${v}" aria-pressed="${String(v === cur)}">${l}</button>`)}</div>`;
  const money = (f, k, l, sub = '', ph = '') => h`<label class="field money"><span>${l}${sub && h`<small>${sub}</small>`}</span><input data-f="${k}" data-live value="${f[k] ?? ''}" inputmode="numeric" placeholder="${ph}" autocomplete="off" aria-label="${l}"></label>`;
  const pick = (f, k, opts) => h`<div class="seg" role="group" style="margin:12px 0">${opts.map(([v, l]) => h`<button data-a="mv-set" data-k="${k}" data-v="${v}" aria-pressed="${String((f[k] || '') === v)}">${l}</button>`)}</div>`;
  const dateField = (f, k = 'date', l = '日付') => field(l, h`<input type="date" data-f="${k}" data-live value="${f[k] || ''}">`);
  const note = (t) => h`<p class="sub" style="margin-top:14px">${t}</p>`;
  const out = (f) => h`<div id="out">${live(f)}</div>`;
  const total = (l, v, s = '') => h`<div class="sumline"><span><b>${l}</b>${s && h`<small>${s}</small>`}</span><b class="num">${v}</b></div>`;
  const num = (v) => (v === '' || v === undefined || v === null ? null : L.calc(String(v)));
  const n0 = (v) => num(v) ?? 0;
  const foot = (f, del = 'mv-del') => h`<div class="sh-foot">${f.id ? h`<button class="btn danger" data-a="${del}">削除</button>` : ''}<button class="btn pri" data-a="submit">保存</button></div>`;
  const dayField = (f) => field('返済日', h`<select data-f="day">${Array.from({ length: 31 }, (_, i) => option(String(i + 1), i === 30 ? '毎月末日' : `毎月${i + 1}日`, String(f.day)))}</select>`);
  const which = (f, list, l) => { const cur = asset(f.assetId), all = cur && !list.some((a) => a.id === cur.id) ? [cur, ...list] : list; return field(l, f.id ? h`<span>${cur ? label(cur) : ''}</span>` : h`<select data-f="assetId" data-redraw>${all.map((a) => option(a.id, label(a), f.assetId))}</select>`); };
  // 動きの対象になる株の、売る前や時価に直す前の額
  const before = (f, adv) => { const l = { start: S.start(), assets: S.assets(), moves: S.moves().filter((m) => m.id !== f.id), txs: adv ? S.txs() : [], incomes: [] }, s = M.run(l, L.isDate(f.date) && f.date >= S.start().date ? f.date : today()); return adv ? s.advance : s.items.get(f.assetId); };
  const sellPart = (f) => { const b = before(f) || { cost: 0, book: 0 }, q = f.part === 'some' ? Math.min(1, n0(f.sold) / (n0(f.held) || 1)) : 1; return { cost: b.cost * q, book: Math.round(b.book * q), all: b }; };
  // 税金の欄は、手で直すまで自動で計算する
  function autoTax(f) {
    if (f.taxSet || (f.kind === 'income' && f.base === 'net')) return;
    if (f.kind === 'income' && f.type === 'dividend') f.tax = M.dividendTax(asset(f.stockId)?.acct || 'tokutei', n0(f.amount), rate()).toLocaleString('ja-JP');
    else if (f.kind === 'mv' && f.mt === 'sell') f.tax = M.taxOn(asset(f.assetId)?.acct, n0(f.amount) - sellPart(f).cost, rate()).toLocaleString('ja-JP');
    else return;
    const el = document.querySelector('#sheet [data-f=tax]'); if (el) el.value = f.tax;
  }
  // 給与・賞与・配当の、引かれた額の合計。links は、すでに支出にある天引きを結び付けたもの
  const linked = (f) => (f.links || []).map((id) => S.txs().find((t) => t.id === id)).filter(Boolean);
  const cutOf = (f) => (f.type === 'dividend' ? n0(f.tax) : sum(ALL.map(([k]) => n0(f[k]))) - n0(f.back) + sum(linked(f).map((t) => t.amount)));
  // 総支給額と手取りは、最後に入力したほうを残し、もう一方を計算する
  function balance(f) {
    if (f.kind !== 'income' || !(isPay(f.type) || f.type === 'dividend')) return;
    const from = f.base === 'net' ? 'net' : 'amount', to = from === 'net' ? 'amount' : 'net', v = num(f[from]);
    f[to] = v === null ? '' : text(from === 'net' ? v + cutOf(f) : v - cutOf(f));
    const el = document.querySelector(`#sheet [data-f=${to}]`); if (el) el.value = f[to];
  }
  // その月の「税金・社会保険料」の支出のうち、まだどの給与にも結び付いていないもの
  function recorded(ym, id) {
    const used = new Set(S.incomes().filter((t) => t.id !== id).flatMap((t) => t.links || []));
    return S.txs().filter((t) => t.categoryId === 'k16' && t.date.startsWith(ym) && t.amount && !t.excluded && !t.incomeId && !used.has(t.id));
  }
  const leafName = (t) => S.node(t.subId || t.genreId || t.categoryId)?.name || '税金・社会保険料';
  function linkList(f) {
    if (!isPay(f.type) || !L.isDate(f.date)) return '';
    const ids = new Set(f.links || []), near = recorded(f.date.slice(0, 7), f.id), list = [...linked(f).filter((t) => !near.some((n) => n.id === t.id)), ...near];
    return list.length ? h`<h2 style="margin:18px 0 4px">すでに支出にある税金・社会保険料</h2><p class="sub">この給与から天引きされたものにチェックを付けます。支出は増やさず、総支給額にだけ足します。自分で納めた分には付けません。</p><div class="rows">${list.map((t) => h`<label class="row"><input type="checkbox" data-link="${t.id}" ${ids.has(t.id) && 'checked'}><span class="mid"><span class="t">${leafName(t)}</span><span class="s">${[md(t.date), t.place, t.item].filter(Boolean).join('・')}</span></span><span class="amt num">${yen(t.amount)}</span></label>`)}</div>` : '';
  }
  // 入力に合わせて変わる、計算の結果
  function live(f) {
    if (f.kind === 'income') {
      if (f.type === 'dividend') return '';
      return '';
    }
    if (f.kind === 'fit') { const v = n0(f.bank) + n0(f.hand) - n0(f.card), d = v - now().cash; return h`${total('実際の額', yen(v), `記録では ${yen(now().cash)}`)}${num(f.bank) === null && num(f.hand) === null ? '' : h`<p class="sub" style="text-align:right">${d ? `差 ${signed(d)}` : '差はありません'}</p>`}`; }
    if (f.kind === 'values') return h`${total(`${f.year}年の損益`, signed(sum(f.rows.map((x) => valueOf(x)?.gain || 0))))}`;
    if (f.kind !== 'mv') return '';
    if (f.mt === 'refund') { const v = num(f.amount); if (v === null) return ''; const had = before(f, true); return total('立替中の残り', yen(Math.max(0, had - v)), v > had ? `立替中の額より ${yen(v - had)}多く戻っています` : ''); }
    if (f.mt === 'back') { const left = before(f)?.left || 0, v = num(f.amount); if (v === null) return ''; if (f.part === 'some') return total('残り', yen(Math.max(0, left - v))); const d = v - left; return total(d < 0 ? '損失' : '利息', signed(d), '戻ってきた額 − 預けた額の残り'); }
    if (f.mt === 'sell') { if (num(f.amount) === null) return ''; const p = sellPart(f), net = n0(f.amount) - n0(f.tax), d = net - p.book; return total(d < 0 ? '損失' : '利益', signed(d), `手取り ${yen(net)} − 帳簿の額 ${yen(p.book)}`); }
    if (f.mt === 'repay') { const left = before(f)?.left || 0, v = num(f.amount); if (v === null) return ''; const rest = num(f.left) ?? Math.max(0, left - v), d = left - v - rest; return h`${total('返したあとの残り', yen(rest))}${d > 0 ? h`<p class="sub" style="text-align:right">減った利息など ${signed(d)}</p>` : ''}`; }
    if (f.mt === 'buy' && f.opening) { const c = num(f.amount), p = num(f.price); if (c === null || !f.acct || p === null) return ''; const tax = M.taxOn(f.acct, p - c, rate()); return total('資産に載せる額', yen(p - tax), `見込みの税金 ${yen(tax)}を引いた額`); }
    return '';
  }
  const valueOf = (r) => { const v = num(r.price); if (v === null) return null; const tax = M.taxOn(r.acct, v - r.cost, r.rate ?? rate()); return { tax, book: v - tax, gain: v - tax - r.book }; };
  const valueText = (r) => { const v = valueOf(r); return v ? h`${tri([['見込みの税金', yen(v.tax ? -v.tax : 0)], ['資産に載せる額', yen(v.book)], [`${r.year}年の損益（${yen(r.book)}から）`, signed(v.gain)]])}` : ''; };
  const tri = (rows) => rows.map(([l, v], i) => h`<p class="tri ${rows.length > 1 && i === rows.length - 1 ? 'last' : ''}"><span>${l}</span><span class="num">${v}</span></p>`);
  const none = (t, v, l) => h`<p style="margin:20px 0 12px">${t}</p><button class="btn" data-a="mv" data-v="${v}">${l}</button>`;
  const mv = {
    refund: (f) => h`${money(f, 'amount', '戻ってきた額', '会社などから戻ったお金')}${dateField(f)}${field('メモ', memoInput(f.memo || ''))}${out(f)}${note('「払い戻しあり」の支出が戻ってきたときに記録します。資産の「立替中」が減り、預金・現金が増えます。収入にも収支にも入りません。')}`,
    borrow: (f) => h`${money(f, 'amount', f.opening ? 'いまの残り' : '金額', '利息も含めて、これから払う合計')}${field('名前', h`<input data-f="name" value="${f.name || ''}" placeholder="例: 引っ越しのローン" autocomplete="off">`)}${field('借入元', h`<input data-f="lender" value="${f.lender || ''}" placeholder="任意。例: みほん銀行" autocomplete="off">`)}${f.opening && !f.id ? '' : dateField(f, 'date', f.opening ? '登録した日' : '借りた日')}${money(f, 'monthly', '毎月の返済額', '任意。入れると、残りが自動で減ります')}${dayField(f)}
      ${note(f.opening ? 'これからの返済だけを記録します。登録しても、預金・現金と収支は変わりません。' : '借りた額だけ、預金・現金と借金が増えます。収支には入りません。借りたお金での買い物や利息は、支出に記録してください。')}${f.id ? note('毎月の返済額や返済日を変えると、これからの返済に反映します。') : ''}`,
    repay: (f) => (open('debt').length || f.id ? h`${which(f, open('debt'), 'どの借金')}${money(f, 'amount', '返した金額')}${money(f, 'left', '返したあとの残り', '任意。利息が減って、残りの合計が変わったときだけ')}${dateField(f)}${out(f)}${note('毎月の返済は自動で記録するので、繰り上げて返したときだけ使います。収支には入りません。')}` : none('登録した借金がありません。', 'borrow', '借金を登録する')),
    lend: (f) => h`${field('種類', h`<select data-f="form">${FORMS.map((v) => option(v, v, f.form))}</select>`)}${money(f, 'amount', f.opening ? '預けた額・貸した額' : '金額')}${field('名前', h`<input data-f="name" value="${f.name || ''}" placeholder="例: みほん銀行の定期預金" autocomplete="off">`)}${f.opening && !f.id ? '' : dateField(f, 'date', f.opening ? '登録した日' : '日付')}${dateField(f, 'due', '戻る予定日')}${note(f.opening ? '登録しても、預金・現金と収支は変わりません。' : '預金・現金から移ります。収支には入りません。')}${note('戻る予定日は任意です。入れると、ホームの「これからの予定」に出します。')}`,
    back: (f) => (open('deposit').length || f.id ? h`${which(f, open('deposit'), 'どれ')}${pick(f, 'part', [['', '全部戻った'], ['some', '一部だけ']])}${line('預けた額の残り', yen(before(f)?.left || 0), '', 'flat')}${money(f, 'amount', '戻ってきた額', '税金を引いた後の、受け取った額')}${dateField(f)}${out(f)}${note(f.part ? '一部だけのときは、残りを減らすだけです。利息や損失は、全部戻ったときに計算します。' : '差額だけを、戻ってきた日の収入に入れます。少なく戻ったときは損失になります。')}` : none('預けたり貸したりしているお金がありません。', 'lend', '預けたものを登録する')),
    buy: (f) => h`${f.id && !f.opening ? field('銘柄', h`<span>${label(asset(f.assetId))}</span>`) : h`${field('銘柄', h`<input data-f="name" value="${f.name || ''}" list="stocks" placeholder="銘柄や商品の名前" autocomplete="off"><datalist id="stocks">${[...new Set(S.assets().filter((a) => a.type === 'stock').map((a) => a.name))].map((v) => h`<option value="${v}">`)}</datalist>`)}<p class="sub" style="margin-top:12px">口座の種類（必須。税金の見込みに使います）</p>${pick(f, 'acct', Object.entries(ACCT))}`}${money(f, 'amount', '買った額', '手数料も含めて払った額')}${f.opening ? money(f, 'price', '昨年末の時価', '任意。今年買ったものや、分からないときは空のまま') : ''}${f.opening ? '' : dateField(f)}${out(f)}${note(f.opening ? '年末の時価を入れるまでは、この額を資産に載せます。登録しても、預金・現金と収支は変わりません。' : '同じ銘柄と口座をすでに持っていれば、買い足しになります。収支には入りません。')}${f.acct === 'tokutei' ? note(`年末の時価から、利益の${rate()}%を見込みの税金として引きます。`) : f.acct === 'nisa' ? note('NISAは利益に税金がかからないので、見込みの税金は引きません。') : ''}`,
    sell: (f) => (open('stock').length || f.id ? h`${which(f, open('stock'), '銘柄')}${pick(f, 'part', [['', '全部'], ['some', '一部だけ']])}${line('帳簿の額', yen(before(f)?.book || 0), '前の年末に資産へ載せた額か、買った額', 'flat')}${f.part ? h`${money(f, 'held', '持っていた数')}${money(f, 'sold', '売った数')}` : ''}${money(f, 'amount', '売った額', '手数料を引いた額')}${money(f, 'tax', '引かれた税金', asset(f.assetId)?.acct === 'nisa' ? 'NISAは0円' : '税率から自動で計算。実際の額に直せます')}${dateField(f)}${out(f)}${note(`差額だけを、売った日の利益か損失に入れます。${f.part ? '帳簿の額と買った額は、売った数の割合で分けます。' : ''}`)}` : none('持っている株式や投資信託がありません。', 'buy', '買ったものを登録する')),
  };
  const mvTitle = (f) => (f.id ? `${f.opening ? '前からあるもの' : { borrow: '借金', repay: '返済', lend: '預けた・貸したお金', back: '戻ってきた記録', buy: '買った記録', sell: '売った記録', refund: '立替が戻った記録' }[f.mt]}を編集` : '資産・借金を入力');
  const sheets = {
    income(f) {
      const stocks = S.assets().filter((a) => a.type === 'stock'), pay = isPay(f.type);
      return shell(f.id ? '収入を編集' : '収入を入力', h`${f.id ? '' : kindSeg('income')}<div class="chips" role="group" aria-label="収入の種類">${[...types(), ...(types().some(([v]) => v === f.type) ? [] : [[f.type, '💰', 'そのほか']])].map(([v, ic, l]) => h`<button data-a="inc-type" data-v="${v}" aria-pressed="${String(v === f.type)}">${ic} ${l}</button>`)}<button data-a="source">＋ 種類を追加</button></div>
        ${money(f, 'amount', f.type === 'dividend' ? '税引前の金額' : pay ? '総支給額' : '金額', f.type === 'dividend' ? '収入に入ります' : pay ? '税金や社会保険料が引かれる前の額。手取りから計算もできます' : '')}
        ${f.type === 'dividend' ? h`${field('銘柄', h`<select data-f="stockId" data-redraw>${option('', '登録していない株など', f.stockId || '')}${stocks.map((a) => option(a.id, label(a), f.stockId || ''))}</select>`)}${money(f, 'tax', '引かれた税金', asset(f.stockId)?.acct === 'nisa' ? '国内の税金は0円です。外国株は、現地で引かれた税金を入れます' : '支出に入ります。税率から自動で計算し、実際の額に直せます')}` : ''}
        ${pay ? h`${note(`引かれた税金や社会保険料は、支出の「税金・社会保険料」に1件ずつ記録します。${f.last ? `${ymd(f.last)}の額を入れてあるので、変わったところを直してください。` : '引かれていないものは空のままにします。'}`)}<div id="links">${linkList(f)}</div>${ALL.filter(([k]) => k !== SOCIAL[0] || f[k]).map(([k, l]) => money(f, k, l))}${money(f, 'back', YEAR_END, '任意。給与と一緒に戻った所得税。支出のマイナスにします')}` : ''}${pay || f.type === 'dividend' ? money(f, 'net', '手取り', '振り込まれた額。預金・現金に増える額') : ''}
        ${field('支払元', h`<input data-f="payer" value="${f.payer || ''}" list="payers" placeholder="任意。例: 勤務先の名前" autocomplete="off"><datalist id="payers">${payers().map((v) => h`<option value="${v}">`)}</datalist>`)}
        ${dateField(f)}${field('メモ', memoInput(f.memo || ''))}${f.type === 'benefit' ? note('税金の還付は、「支出」の「税金・社会保険料」で「還付」を選んで記録します。') : ''}${f.type === 'interest' ? note('普通預金の利息など。定期預金の利息は、「資産・借金」の「戻ってきた」から自動で入ります。') : ''}`, foot(f, 'inc-del'));
    },
    // 収入の種類を足す・直す
    source(f) {
      const list = S.sources();
      return shell(f.id ? '収入の種類を編集' : '収入の種類を追加', h`${field('名前', h`<input data-f="name" value="${f.name}" placeholder="例: フリマの売上" autocomplete="off">`)}${field('アイコン', h`<input data-f="icon" value="${f.icon}" placeholder="絵文字を1つ" autocomplete="off">`)}
        ${!f.id && list.length ? h`<h2 style="margin:22px 0 6px">追加した種類</h2><div class="rows">${list.map((t) => h`<button class="row" data-a="source-edit" data-id="${t.id}"><span class="ico plain">${t.icon}</span><span class="mid"><span class="t">${t.name}</span></span></button>`)}</div>` : ''}`,
      h`<div class="sh-foot">${f.id ? h`<button class="btn danger" data-a="source-del">削除</button>` : ''}<button class="btn" data-a="source-back">戻る</button><button class="btn pri" data-a="submit">保存</button></div>`, '');
    },
    mv(f) { return shell(mvTitle(f), h`${f.id ? '' : h`${kindSeg('mv')}<div class="chips" role="group" aria-label="何があったか">${MOVES.map(([v, l]) => h`<button data-a="mv-type" data-v="${v}" aria-pressed="${String(v === f.mt)}">${l}</button>`)}</div>`}${mv[f.mt](f)}`, !(!f.id && { repay: 'debt', back: 'deposit', sell: 'stock' }[f.mt] && !open({ repay: 'debt', back: 'deposit', sell: 'stock' }[f.mt]).length) ? foot(f) : '', ''); },
    fit(f) { return shell('実際の額に合わせる', h`<p class="sub" style="margin:10px 0">大きくずれたと感じたときだけ使います。差は「実際の額に合わせた分」として残し、収支には入れません。</p>${money(f, 'bank', '普通預金の残高', '通帳やアプリの金額')}${money(f, 'hand', '財布などの現金')}${money(f, 'card', '引き落とし前のカード利用額', 'カード会社のアプリなどの金額。ここで引きます')}${out(f)}`, h`<div class="sh-foot"><button class="btn pri" data-a="submit">この額に合わせる</button></div>`, ''); },
    values(f) { return shell(`${f.year}年末の時価`, h`<p class="sub" style="margin:10px 0">${f.year}年12月31日の時価を、証券会社の書類を見て入れます。12月31日の記録として、さかのぼって計算し直します。</p>${f.years.length > 1 ? field('年', h`<select data-f="year" data-redraw>${f.years.map((y) => option(String(y), `${y}年末`, String(f.year)))}</select>`) : ''}<div class="vals">${f.rows.map((r, i) => h`<div class="val"><label class="field money"><span><b>${r.name}</b><small>${ACCT[r.acct]}・買った額 ${yen(r.cost)}</small></span><input data-v="${i}" value="${r.price}" inputmode="numeric" autocomplete="off" aria-label="${r.name}の時価"></label><div class="vt">${valueText(r)}</div></div>`)}</div>${out(f)}${note('別の銘柄の損失と相殺して税金が減る分は計算に入れないので、見込みの税金は多めに出ることがあります。')}`, h`<div class="sh-foot"><button class="btn pri" data-a="submit">この時価に直す</button></div>`, ''); },
    rate(f) { return shell('見込みの税率', h`${money(f, 'rate', '税率（%）')}${note('上場株式や投資信託の利益と配当にかかる税率です。2027年の時点では、所得税など15.315%と住民税5%の、合計20.315%です。変えると、これから入れる時価や配当の計算に使います。')}`, h`<div class="sh-foot"><button class="btn" data-a="rate-reset">20.315%に戻す</button><button class="btn pri" data-a="submit">保存</button></div>`, ''); },
    // 資産の内訳を見る画面
    detail(f) { return shell(...details[f.of](f), '', ''); },
  };
  const bigNum = (l, v) => h`<p class="sub" style="margin-top:10px">${l}</p><p class="num" style="font-size:1.9rem;font-weight:700">${yen(v)}</p>`;
  const btns = (...b) => h`<div class="btns" style="margin-top:18px">${b}</div>`;
  const MOVED = { income: '収入', tx: '支出', debt: '借りた', deposit: '預けた・貸した', repay: '借金を返した', back: '預けたお金が戻った', buy: '株を買った', sell: '株を売った', refund: '立替が戻った', set: '実際の額に合わせた分' };
  const details = {
    cash() {
      const st = S.start(), first = `${today().slice(0, 7)}-01`, prev = S.money(L.addDays(first, -1)), s = now(), by = new Map();
      for (const e of s.log) if (e.date >= first && e.cash) { const k = e.kind === 'open' ? e.r.type : e.kind; by.set(k, (by.get(k) || 0) + e.cash); }
      return ['預金・現金', h`${bigNum('今の額', s.cash)}<h2 style="margin:18px 0 6px">${Number(first.slice(5, 7))}月の動き</h2><div class="rows">${line(prev.started ? `${Number(L.addDays(first, -1).slice(5, 7))}月末` : `${ymd(st.date)}の始まり`, yen(prev.started ? prev.cash : st.cash))}${Object.keys(MOVED).filter((k) => by.has(k)).map((k) => line(MOVED[k], signed(by.get(k)), k === 'tx' ? '会社の立替も含む。集計に含めない記録は除く' : ''))}</div>${btns(h`<button class="btn" data-a="fit">実際の額に合わせる</button>`)}${note(`${ymd(st.date)}の0円から、すべての記録で計算しています。カードで払った分は、使った日に引いています。そのため、まだ引き落とされていない分だけ、通帳の残高より少なく見えます。`)}`];
    },
    deposits() { const list = open('deposit'); return ['定期預金・債権', h`${bigNum('合計（預けた額の残り）', now().deposit)}<div class="rows" style="margin-top:8px">${list.map((a) => h`<button class="row" data-a="asset-edit" data-id="${a.id}"><span class="mid"><span class="t">${a.name}</span><span class="s wrap">${a.form}${a.due ? `・戻る予定 ${ymd(a.due)}` : ''}</span></span><span class="amt num">${yen(item(a.id).left)}</span></button>`)}</div>${btns(h`<button class="btn" data-a="mv" data-v="lend">預けた・貸した</button>`, list.length ? h`<button class="btn" data-a="mv" data-v="back">戻ってきた</button>` : '')}`]; },
    stocks() {
      const list = open('stock');
      return ['株式・投資信託', h`${bigNum('資産に載せている額', now().stock)}<div class="rows" style="margin-top:8px">${list.map((a) => { const i = item(a.id); return h`<button class="row stock" data-a="asset-edit" data-id="${a.id}"><span class="top"><b>${a.name}</b><span class="tagx">${ACCT[a.acct]}</span></span><span class="s">買った額 ${yen(i.cost)}</span>${i.price ? tri([[`${i.valued.slice(0, 4)}年末の時価`, yen(i.price)], ['見込みの税金', yen(i.tax ? -i.tax : 0)], [i.book === i.price - i.tax ? '差し引いた額' : '差し引いた額（その後の買い足しも含む）', yen(i.book)]]) : tri([['いま載せている額', yen(i.book)]])}</button>`; })}</div>${btns(h`<button class="btn" data-a="mv" data-v="buy">買った</button>`, list.length ? h`<button class="btn" data-a="mv" data-v="sell">売った</button><button class="btn" data-a="values">年末の時価</button>` : '')}<div class="sumline" style="margin-top:14px"><span>見込みの税率</span><b class="num">${rate()}%</b><button class="btn sm" data-a="rate">変える</button></div>${note('買った年の年末までは、買った額のままです。年末の時価は翌年の2月から入れられます。12月31日にさかのぼって時価へ直し、差をその年の損益に入れます。')}`];
    },
    advance() {
      const list = S.txs().filter((t) => t.refund && !t.excluded && t.date <= today()).slice(0, 12), v = now().advance;
      return ['立替中', h`${bigNum('会社から戻る予定の額', v)}${v > 0 ? h`<button class="btn pri" style="margin-top:14px" data-a="refund-back">戻ってきた</button>` : ''}<h2 style="margin:20px 0 6px">「払い戻しあり」の最近の支出</h2>${list.length ? h`<div class="rows">${list.map((t) => x.txRow(t, true))}</div>` : h`<p class="sub">まだありません。</p>`}${note('支出の入力で「払い戻しあり」を選ぶと増え、「戻ってきた」を記録すると減ります。')}`];
    },
    debt(f) {
      const a = asset(f.id), left = item(f.id)?.left || 0, p = M.nextPayment(a, left, today()), list = S.moves().filter((m) => m.assetId === a.id).sort((q, r) => (q.date < r.date ? 1 : -1)).slice(0, 12), done = a.amount ? Math.min(1, Math.max(0, 1 - left / a.amount)) : 1;
      return [a.name, h`${bigNum('残り（これから払う合計）', left)}<i class="prog" style="--p:${done * 100}%"></i><p class="sub">${p ? `このまま返すと、あと${p.times}回、${mlabel(p.last)}に終わる見込みです。` : left ? '毎月の返済額が入っていないので、返したときに記録します。' : '返し終わりました。'}</p><div class="rows" style="margin-top:8px">${a.lender ? line('借入元', a.lender) : ''}${line(a.opening ? '登録したときの残り' : '借りた額', yen(a.amount), ymd(a.date))}${a.monthly ? line('毎月の返済', yen(a.monthly), `毎月${dayName(a.day)}`) : ''}</div>${btns(left ? h`<button class="btn" data-a="mv" data-v="repay" data-id="${a.id}">繰り上げて返した</button>` : '', h`<button class="btn" data-a="asset-edit" data-id="${a.id}">内容を直す</button>`)}${list.length ? h`<h2 style="margin:20px 0 6px">最近の返済</h2><div class="rows">${list.map((m) => h`<button class="row" data-a="move-edit" data-id="${m.id}"><span class="mid"><span class="t">${ymd(m.date)}</span><span class="s">${m.auto ? '自動で記録' : '繰り上げて返した分など'}</span></span><span class="amt num">${yen(m.amount)}</span></button>`)}</div>` : ''}`];
    },
  };

  // ---------- 保存 ----------
  const put = (list) => S.put(list);
  const stop = (t) => { toast(t); return false; };
  const okDate = (d, a) => { const st = S.start(); if (!L.isDate(d)) return stop('日付を入力してください'); if (d < st.date) return stop(`${ymd(st.date)}より前の日付は入れられません`); if (a && d < a.date) return stop(`登録した${ymd(a.date)}より前の日付です`); return true; };
  const okMoney = (v, name = '金額', zero) => { const n = num(v); if (n === null) return stop(v ? `${name}を読み取れません` : `${name}を入力してください`); if (n < 0 || (!n && !zero)) return stop(`${name}を確かめてください`); return true; };
  const dedId = (id, k) => `ded-${id}-${k}`;
  const submits = {
    async income(f) {
      balance(f); if (!okMoney(f.amount)) return false;
      if (!L.isDate(f.date)) return stop('日付を入力してください');
      const id = f.id || S.uid(), createdAt = f.createdAt || Date.now(), pay = isPay(f.type), amount = num(f.amount);
      const want = f.type === 'dividend' ? [[TAX, '配当の税金', f.tax]] : pay ? [...ALL.map(([k, l]) => [k, l, f[k]]), ['back', YEAR_END, f.back]] : [];
      for (const [, l, v] of want) if (v && (num(v) === null || num(v) < 0)) return stop(`${l}を読み取れません`);
      const links = pay ? linked(f).map((t) => t.id) : [];
      if (pay && !f.id && !links.length && ALL.every(([k]) => !f[k])) return stop('引かれた税金や社会保険料を入力してください。何も引かれていないときは、どれかに0を入れます');
      if (num(f.net) < 0) return stop('引かれた額の合計が、金額より大きくなっています');
      // 同じ月に同じ種類の支出がもうあるときは、二重にならないか1度だけ確かめる
      const twice = pay && !f.twiceOk ? recorded(f.date.slice(0, 7), f.id).filter((t) => !links.includes(t.id)).map((t) => t.subId || t.genreId).find((k) => n0(f[k]) && !S.record(dedId(id, k))) : null;
      if (twice) { f.twiceOk = true; return stop(`この月には「${S.node(twice).name}」がもう支出にあります。天引きならチェックを付けて、欄は空にしてください。別のものなら、もう一度「保存」を押します`); }
      const old = new Map((f.id ? S.deductions(f.id) : []).map((t) => [t.id, t])), list = [{ id, kind: 'income', data: { type: f.type, amount, date: f.date, memo: (f.memo || '').trim(), createdAt, ...((f.payer || '').trim() && { payer: f.payer.trim() }), ...(f.base === 'net' && (pay || f.type === 'dividend') && { net: num(f.net) }), ...(links.length && { links }), ...(f.type === 'dividend' && f.stockId && { stockId: f.stockId }) } }];
      for (const [k, item, v] of want) {
        const tid = dedId(id, k), was = S.record(tid);
        if (n0(v)) { old.delete(tid); list.push({ id: tid, kind: 'tx', data: { ...(was?.data || { type: 'payment', tags: S.pathOf(k === 'back' ? DEDUCT[0][0] : k), place: '', item, memo: '', excluded: false }), amount: k === 'back' ? -num(v) : num(v), date: f.date, incomeId: id, createdAt } }); }
      }
      for (const tid of old.keys()) list.push({ id: tid, kind: 'tx', data: S.record(tid).data, deleted: true });
      await put(list); if (!f.id) ui.period = L.periodOf(f.date);
      toast(`収入 ${yen(amount)}を${f.id ? '更新' : '記録'}しました`); return true;
    },
    async source(f) {
      const name = f.name.trim(), icon = f.icon.trim() || '💰'; if (!name) return stop('名前を入力してください');
      if (types().some(([v, , l]) => v !== f.id && L.nameKey(l) === L.nameKey(name))) return stop('同じ名前の種類があります');
      // IDは名前から決め、MacとiPhoneで同じ名前を足しても1つになるようにする
      const own = `src-${L.nameKey(name)}`.slice(0, 180), was = S.record(own), id = f.id || (was && !was.deleted ? S.uid() : own);
      await put([{ id, kind: 'source', data: { name, icon, createdAt: (f.id && S.record(id).data.createdAt) || Date.now() } }]);
      toast('保存しました'); if (!f.id) { f.from.type = id; f.from.taxSet = false; fillPay(f.from); } openSheet(f.from); return false;
    },
    async mv(f) {
      const id = f.id || S.uid(), createdAt = f.createdAt || Date.now(), old = f.id && asset(f.id), name = (f.name || '').trim(), op = !!f.opening;
      if (!okMoney(f.amount)) return false;
      const amount = num(f.amount), a = asset(f.assetId);
      if (f.mt === 'borrow' || f.mt === 'lend') {
        if (!name) return stop('名前を入力してください');
        if (!okDate(f.date)) return false;
        const base = { name, amount, date: f.date, createdAt, ...(op && { opening: true }) };
        if (f.mt === 'lend') { if (f.due && !L.isDate(f.due)) return stop('戻る予定日を確かめてください'); await put([{ id, kind: 'asset', data: { type: 'deposit', ...base, form: f.form, due: f.due || null } }]); }
        else {
          if (f.monthly && !okMoney(f.monthly, '毎月の返済額', true)) return false;
          const monthly = n0(f.monthly), day = Number(f.day), plan = old && (old.monthly !== monthly || old.day !== day);
          // 返済の予定を変えたときは、過ぎた分をさかのぼって作らない
          await put([{ id, kind: 'asset', data: { type: 'debt', ...base, lender: (f.lender || '').trim(), monthly, day, payFrom: plan ? L.addDays(today(), 1) : old?.payFrom || f.date } }]);
          await S.runRecurring();
        }
      } else if (f.mt === 'buy') {
        if (f.id && !op) { if (!okDate(f.date)) return false; await put([{ id, kind: 'move', data: { type: 'buy', assetId: f.assetId, amount, date: f.date, createdAt } }]); toast('保存しました'); return true; }
        if (!name) return stop('銘柄を入力してください');
        if (!f.acct) return stop('NISAか特定口座かを選んでください');
        if (!op && !okDate(f.date)) return false;
        const twin = S.assets().find((s) => s.type === 'stock' && s.id !== f.id && s.acct === f.acct && L.nameKey(s.name) === L.nameKey(name));
        if (op) {
          if (twin) return stop('同じ銘柄と口座が、もう登録されています');
          if (f.price && !okMoney(f.price, '昨年末の時価')) return false;
          const p = num(f.price); await put([{ id, kind: 'asset', data: { type: 'stock', name, acct: f.acct, date: f.date, createdAt, opening: { cost: amount, book: p === null ? amount : p - M.taxOn(f.acct, p - amount, rate()), price: p } } }]);
        } else {
          const sid = twin?.id || S.uid();
          await put([...(twin ? [] : [{ id: sid, kind: 'asset', data: { type: 'stock', name, acct: f.acct, date: f.date, createdAt } }]), { id, kind: 'move', data: { type: 'buy', assetId: sid, amount, date: f.date, createdAt } }]);
        }
      } else if (f.mt === 'refund') {
        if (!okDate(f.date)) return false;
        await put([{ id, kind: 'move', data: { type: 'refund', amount, date: f.date, memo: (f.memo || '').trim(), createdAt } }]);
      } else {
        if (!a) return stop('対象を選んでください');
        if (!okDate(f.date, a.type === 'stock' && !a.opening ? null : a)) return false;
        const data = { type: f.mt, assetId: a.id, amount, date: f.date, createdAt };
        if (f.mt === 'repay') { if (f.left && !okMoney(f.left, '返したあとの残り', true)) return false; if (num(f.left) !== null) data.left = num(f.left); if (f.auto) data.auto = true; }
        if (f.mt === 'back' && f.part) data.part = true;
        if (f.mt === 'sell') {
          if (f.tax && !okMoney(f.tax, '引かれた税金', true)) return false;
          data.tax = n0(f.tax);
          if (f.part) { if (!okMoney(f.held, '持っていた数') || !okMoney(f.sold, '売った数')) return false; if (num(f.sold) > num(f.held)) return stop('売った数が、持っていた数より多くなっています'); Object.assign(data, { held: num(f.held), sold: num(f.sold) }); }
        }
        await put([{ id, kind: 'move', data }]);
      }
      toast('保存しました'); return true;
    },
    async fit(f) {
      if (!f.bank && !f.hand) return stop('普通預金の残高か、現金を入力してください');
      for (const k of ['bank', 'hand', 'card']) if (f[k] && num(f[k]) === null) return stop('金額を読み取れません');
      await put([{ id: S.uid(), kind: 'move', data: { type: 'set', amount: n0(f.bank) + n0(f.hand) - n0(f.card), date: today(), createdAt: Date.now() } }]); toast('実際の額に合わせました'); return true;
    },
    async values(f) {
      const rows = f.rows.filter((r) => r.price !== ''); if (!rows.length) return stop('時価を入力してください');
      for (const r of rows) if (!okMoney(r.price, `${r.name}の時価`, true)) return false;
      const date = `${f.year}-12-31`;
      // 12月31日の、ほかの記録より後に計算する
      await put(rows.map((r) => ({ id: M.valueId(r.id, f.year), kind: 'move', data: { type: 'value', assetId: r.id, amount: num(r.price), rate: r.rate ?? rate(), date, createdAt: Date.parse(`${f.year + 1}-01-02T00:00:00Z`) } })));
      toast('年末の時価に直しました'); return true;
    },
    async rate(f) { const v = Number(String(f.rate).normalize('NFKC').replace('%', '')); if (!(v >= 0 && v < 100) || f.rate === '') return stop('税率を確かめてください'); await S.setSetting('rate', v); toast('保存しました'); return true; },
  };

  // ---------- 操作 ----------
  const blank = (mt, o = {}) => ({ kind: 'mv', mt, amount: '', date: today(), name: '', day: today().slice(8).replace(/^0/, ''), form: FORMS[0], part: '', opening: '', acct: '', assetId: { repay: 'debt', back: 'deposit', sell: 'stock' }[mt] ? open({ repay: 'debt', back: 'deposit', sell: 'stock' }[mt])[0]?.id : undefined, ...o });
  const text = (v) => (v === null || v === undefined ? '' : typeof v === 'number' ? v.toLocaleString('ja-JP') : String(v));
  const detail = (of) => (d) => openSheet({ kind: 'detail', of, id: d.id });
  // 新しい給与や賞与には、前回の総支給額と引かれた額を、はじめから入れておく
  function fillPay(f) {
    if (f.id) return f;
    if (f.last) f.amount = '';
    f.last = null; f.back = ''; f.links = []; f.base = 'gross'; f[SOCIAL[0]] = ''; for (const [k] of DEDUCT) f[k] = '';
    // その月の税金などがもう支出にあるときは、二重にならないように入れない
    const last = isPay(f.type) && !(L.isDate(f.date) && recorded(f.date.slice(0, 7)).length) && S.incomes().filter((t) => t.type === f.type && !t.id.startsWith('slip-') && S.deductions(t.id).length).sort((a, b) => b.createdAt - a.createdAt)[0];
    if (!last) { balance(f); return f; }
    if (!f.payer) f.payer = last.payer || '';
    const by = new Map(S.deductions(last.id).map((t) => [t.id, t.amount]));
    for (const [k] of DEDUCT) f[k] = text(by.get(dedId(last.id, k)));
    f.last = last.date; if (!f.amount) f.amount = text(last.amount);
    balance(f); return f;
  }
  const valueRows = (year) => S.held(year).filter((i) => asset(i.id)).map((i) => { const v = S.record(M.valueId(i.id, year)), on = v && !v.deleted; return { ...asset(i.id), cost: i.cost, book: i.book, year, price: on ? text(v.data.amount) : '', ...(on && { rate: v.data.rate }) }; });
  // 年末に株を持っていて、時価を入れられる年（新しい順）
  function valueYears() {
    const last = Number(today().slice(0, 4)) - (today().slice(5) >= '02-01' ? 1 : 2), out = [];
    for (let y = last; y >= Number(S.start().date.slice(0, 4)); y--) if (S.held(y).length) out.push(y);
    return out;
  }
  const back = () => ({ amount: now().advance > 0 ? text(now().advance) : '' });
  const incomeForm = (o = {}) => fillPay({ kind: 'income', type: 'salary', amount: '', date: today(), memo: '', ...o });
  const actions = {
    kind: (d) => { const f = form(), date = f?.date && L.isDate(f.date) ? f.date : today(); openSheet(d.v === 'tx' ? x.blankTx({ date }) : d.v === 'income' ? incomeForm({ date }) : blank('borrow', { date })); },
    'inc-type': (d) => { const f = form(); if (f.type === d.v) return; f.type = d.v; f.taxSet = false; fillPay(f); autoTax(f); balance(f); drawSheet(); },
    'income-edit': (d) => { const t = S.incomes().find((i) => i.id === d.id); if (!t) return; const ds = S.deductions(t.id), by = new Map(ds.map((q) => [q.id, q.amount])); openSheet({ kind: 'income', ...t, amount: text(t.amount), tax: text(by.get(dedId(t.id, TAX)) ?? 0), taxSet: true, back: text(-by.get(dedId(t.id, 'back')) || ''), links: [...(t.links || [])], base: t.net === undefined ? 'gross' : 'net', net: text(t.net), ...Object.fromEntries(ALL.map(([k]) => [k, text(by.get(dedId(t.id, k)))])) }); balance(form()); },
    source: () => openSheet({ kind: 'source', name: '', icon: '💰', from: form() }),
    'source-edit': (d) => { const t = S.sources().find((v) => v.id === d.id); if (t) openSheet({ kind: 'source', id: t.id, name: t.name, icon: t.icon, from: form().from }); },
    'source-back': () => openSheet(form().from),
    'source-del': async () => { const f = form(), n = S.incomes().filter((t) => t.type === f.id).length; if (n) return toast(`この種類の収入が${n}件あるので、削除できません`); await S.remove([f.id]); if (f.from.type === f.id) { f.from.type = 'salary'; fillPay(f.from); } toast('削除しました'); openSheet(f.from); },
    'inc-del': async () => { const f = form(), ids = [f.id, ...S.deductions(f.id).map((t) => t.id)]; closeSheet(); await S.remove(ids); render(true); toast('削除しました', { label: '元に戻す', fn: async () => { await S.restoreDeleted(ids); render(true); } }); },
    mv: (d) => openSheet(blank(d.v, { ...(d.id && { assetId: d.id }) })),
    'mv-type': (d) => { const f = form(); openSheet(blank(d.v, { date: f.date, ...(d.v === 'refund' && back()) })); },
    'mv-set': (d) => { const f = form(); f[d.k] = d.v; autoTax(f); drawSheet(); },
    'mv-del': () => {
      const f = form(), a = asset(f.id), ids = a ? [a.id, ...S.moves().filter((m) => m.assetId === a.id).map((m) => m.id)] : [f.id];
      const go = async () => { closeSheet(); await S.remove(ids); render(true); toast('削除しました', { label: '元に戻す', fn: async () => { await S.restoreDeleted(ids); render(true); } }); };
      if (ids.length > 1) confirmSheet(`「${label(a)}」を削除しますか？`, `これまでの返済や売買などの記録${ids.length - 1}件も消え、預金・現金の計算からも外れます。返し終わったときや売ったときは、削除せずに「返した」「売った」を記録してください。`, '削除する', go); else return go();
    },
    'asset-edit': (d) => { const a = asset(d.id); if (!a) return;
      if (a.type === 'stock') { if (a.opening) openSheet(blank('buy', { ...a, opening: '1', amount: text(a.opening.cost), price: text(a.opening.price) })); else openSheet({ kind: 'stockname', id: a.id, name: a.name, acct: a.acct }); }
      else openSheet(blank(a.type === 'debt' ? 'borrow' : 'lend', { ...a, amount: text(a.amount), monthly: text(a.monthly || ''), day: text(a.day || 1), opening: a.opening ? '1' : '' })); },
    'move-edit': (d) => { const m = S.moves().find((i) => i.id === d.id); if (!m) return; if (m.type === 'set') return confirmSheet('実際の額に合わせた記録', `${ymd(m.date)}に、預金・現金を${yen(m.amount)}に合わせました。取り消すと、合わせる前の計算に戻ります。`, '取り消す', async () => { await S.remove([m.id]); render(true); }); openSheet(blank(m.type, { ...m, amount: text(m.amount), left: text(m.left), tax: text(m.tax), taxSet: true, held: text(m.held), sold: text(m.sold), part: m.part || m.held ? 'some' : '' })); },
    fit: () => openSheet({ kind: 'fit', bank: '', hand: '', card: '' }),
    // まだの年があればその年、なければいちばん新しい年を開く
    values: (d) => {
      const years = valueYears(), year = Number(d.id ? d.y : S.valuesDue()?.year || years[0]); if (!year) return toast('年末の時価は、翌年の2月から入れられます');
      openSheet({ kind: 'values', year, rows: valueRows(year), years });
    },
    rate: () => openSheet({ kind: 'rate', rate: text(rate()) }), 'rate-reset': () => { form().rate = text(M.RATE); drawSheet(); },
    'refund-back': () => openSheet(blank('refund', back())),
    cash: detail('cash'), deposits: detail('deposits'), stocks: detail('stocks'), advance: detail('advance'), debt: detail('debt'),
  };
  // 買った記録から作った株の、名前と口座の種類を直す
  sheets.stockname = (f) => shell('銘柄を編集', h`${field('銘柄', h`<input data-f="name" value="${f.name}" autocomplete="off">`)}<p class="sub" style="margin-top:12px">口座の種類</p>${pick(f, 'acct', Object.entries(ACCT))}<h2 style="margin:18px 0 6px">買った・売った記録</h2><div class="rows">${entries().filter((e) => e.assetId === f.id).map((e) => entryRow(e, true))}</div>`, foot(f), '');
  submits.stockname = async (f) => { const { id, ...data } = asset(f.id), name = f.name.trim(); if (!name) return stop('銘柄を入力してください'); if (S.assets().some((s) => s.type === 'stock' && s.id !== id && s.acct === f.acct && L.nameKey(s.name) === L.nameKey(name))) return stop('同じ銘柄と口座が、もう登録されています'); await put([{ id, kind: 'asset', data: { ...data, name, acct: f.acct } }]); toast('保存しました'); return true; };

  // 入力のたびに、計算の結果だけを書き換える
  function input(el) {
    const f = form(); if (!f) return;
    if (el.dataset.link) { f.links = el.checked ? [...(f.links || []), el.dataset.link] : f.links.filter((id) => id !== el.dataset.link); balance(f); return; }
    if (f.kind === 'income' && el.dataset.f === 'date' && isPay(f.type)) {
      if (f.last && L.isDate(f.date) && recorded(f.date.slice(0, 7), f.id).length) { f.last = null; for (const [k] of ALL) f[k] = ''; drawSheet(); return; }
      const box = document.querySelector('#links'); if (box) box.innerHTML = h`${linkList(f)}`.toString();
    }
    if (f.kind === 'income' && ['amount', 'net'].includes(el.dataset.f)) f.base = el.dataset.f === 'net' ? 'net' : 'gross';
    if (f.kind === 'values' && el.dataset.f === 'year') { f.year = Number(el.value); f.rows = valueRows(f.year); return; }
    if (f.kind === 'values' && el.dataset.v) { const r = f.rows[el.dataset.v]; r.price = el.value; el.closest('.val').querySelector('.vt').innerHTML = valueText(r).toString(); }
    else if (['stockId', 'assetId'].includes(el.dataset.f)) f.taxSet = false; // 銘柄を選び直したら、税金も計算し直す
    else if (!('live' in el.dataset)) return;
    if (el.dataset.f === 'tax') f.taxSet = el.value !== ''; else autoTax(f);
    balance(f);
    const o = document.querySelector('#out'); if (o) o.innerHTML = h`${live(f)}`.toString();
  }

  // 入力し終えた金額に、3桁ごとの区切りを付ける
  function tidyNumber(el) { const f = form(), k = el.dataset.f; if (!f || f.kind === 'rate' || el.type === 'date' || !(k || el.dataset.v) || !el.closest('.money')) return; const v = num(el.value); if (v === null) return; el.value = v.toLocaleString('ja-JP'); if (el.dataset.v) f.rows[el.dataset.v].price = el.value; else f[k] = el.value; }

  // ---------- 保存していない変更の一覧に出す文字 ----------
  const facts = {
    source: (d) => [['名前', d.name], ['アイコン', d.icon]],
    income: (d) => [['種類', incType(d.type).name], ['支払元', d.payer], ['金額', yen(d.amount)], ['日付', d.date?.replace(/-/g, '/')], ['メモ', d.memo]],
    asset: (d) => [['名前', d.name], ['金額', d.type === 'stock' ? (d.opening ? yen(d.opening.book) : '') : yen(d.amount)], ['日付', d.date?.replace(/-/g, '/')], ['口座', ACCT[d.acct]], ['借入元', d.lender], ['毎月の返済', d.monthly ? `${dayName(d.day)}に${yen(d.monthly)}` : ''], ['戻る予定', d.due?.replace(/-/g, '/')]],
    move: (d) => [['金額', yen(d.amount)], ['日付', d.date?.replace(/-/g, '/')], ['税金', d.tax ? yen(d.tax) : ''], ['残り', d.left !== undefined ? yen(d.left) : '']],
  };
  const changeTitle = (kind, d) => (kind === 'income' ? incType(d.type).name : kind === 'source' ? `収入の種類: ${d.name}` : kind === 'asset' ? `${{ debt: '借金', deposit: '預けた・貸した', stock: '株式' }[d.type]}: ${d.name}` : `${{ repay: '返した', back: '戻ってきた', buy: '株を買った', sell: '株を売った', value: '年末の時価', set: '実際の額に合わせた', refund: '立替が戻った' }[d.type]}${asset(d.assetId) ? `: ${asset(d.assetId).name}` : ''}`);
  return { types, incType, recorded, leafName, isPay, dedId, put, stop, num, n0, money, note, line, views, lentNote, sheets, actions, submits, input, tidyNumber, entries, entryRow, entrySlim, kindSeg, hero, result, inc, notices, waiting, worthCard, planCard, facts, changeTitle };
}
