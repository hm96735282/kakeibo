// 収入・収支・資産・借金の画面。app.js の部品を受け取って、画面・入力シート・操作を返す
import * as L from './lib.js';
import * as M from './money.js';
import * as S from './store.js';
import { h, raw } from './html.js';
import { columns, pairs, worth } from './charts.js';

const { yen, today } = L;
const { signed } = L;
const md = (d) => `${Number(d.slice(5, 7))}月${Number(d.slice(8))}日`;
const ymd = (d) => `${d.slice(0, 4)}年${md(d)}`;
const sum = (a) => a.reduce((x, y) => x + y, 0);
const isPay = (kind) => kind === 'salary' || kind === 'bonus';
const ACCT = { nisa: 'NISA', tokutei: '特定口座' };
const FORMS = ['定期預金', '債券', '人に貸したお金', 'そのほか'];
// 金額と日付を、支出・収入の入力と同じ欄で入れるもの
const BIG = ['borrow', 'repay', 'pay', 'lend', 'back', 'buy', 'sell', 'refund'];

export function wealth(x) {
  const { ui, field, option, seg, head, icon, shell, toast, render, openSheet, closeSheet, drawSheet, confirmSheet, spanNav, periodNav, viewSeg, spent, catBar, groupSum, mlabel, fulldate, memoInput, yearName, firstMonth, dateText, inputDate, dateInput, catPicker, amountBox, padKeys, touch } = x;
  const form = () => x.form();
  // 名目は、同じ支払元・同じカテゴリの収入を区別するための、自由な文字
  const abouts = () => [...new Set([...S.incomes()].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).map((t) => t.about).filter(Boolean))].slice(0, 50);
  const payers = () => [...new Set([...S.incomes()].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)).map((t) => t.payer).filter(Boolean))].slice(0, 30);
  // 収入のアイコンと、「勤労収入 › 給与」のような名前
  const incOf = (t) => { const c = S.catMap().get(t.categoryId); return { icon: c?.icon || '💰', name: [t.categoryId, t.genreId, t.subId].map((id) => id && S.node(id)?.name).filter(Boolean).join(' › ') || '未分類' }; };
  const rate = () => S.setting('rate', M.RATE);
  // まだ払っていない支出も、借金と同じように ID で引けるようにする
  const dueOf = (id) => { const t = S.record(id); if (!t || t.deleted || t.kind !== 'tx' || !t.data.due) return undefined; const c = S.describe(t.data); const base = t.data.item || t.data.place || S.node(c.subId || c.genreId || c.categoryId)?.name || '支出'; return { id, type: 'due', base, name: `${base}（${mlabel(t.data.date.slice(0, 7))}）`, date: t.data.date, amount: t.data.amount, tags: t.data.tags }; };
  const asset = (id) => S.assets().find((a) => a.id === id) || dueOf(id);
  const duePays = (id) => S.moves().filter((m) => m.assetId === id);
  // 1回でまとめて払った未払い精算は、未払いごとの記録に分け、同じ group を付ける。手数料は fee-<group> の1件にまとめる
  const payKey = (m) => m.group || m.id;
  const paysOf = (m) => { const list = S.moves().filter((o) => o.type === 'pay' && payKey(o) === payKey(m) && o.date === m.date); return [...list.filter((o) => o.id === payKey(m)), ...list.filter((o) => o.id !== payKey(m))]; };
  const payFee = (list) => { const key = payKey(list[0]), t = S.record(`fee-${key}`); return t && !t.deleted && (list.some((m) => m.id === key) || !S.live(key)) ? { id: t.id, ...t.data } : null; };
  // 元の支出を消すときに、一緒に消す記録。ほかの未払いとまとめて払っていれば、手数料は残す
  const dueTrail = (id) => duePays(id).flatMap((m) => { const list = m.type === 'pay' ? paysOf(m) : [], fee = list.length === 1 && payFee(list); return [m.id, fee && fee.id].filter(Boolean); });
  // 「国民年金（2024年4月〜2024年6月・3件）」のように、まとめて呼ぶ
  function payNames(list) {
    const by = new Map(); for (const a of list.filter(Boolean)) by.set(a.base, [...(by.get(a.base) || []), a]);
    const names = [...by].map(([n, l]) => { const ds = l.map((a) => a.date.slice(0, 7)).sort(); return l.length === 1 ? label(l[0]) : `${n}（${[...new Set([ds[0], ds.at(-1)])].map(mlabel).join('〜')}・${l.length}件）`; });
    return names.length > 3 ? `${names.slice(0, 3).join('、')}、ほか${names.length - 3}種類` : names.join('、');
  }
  const dueText = (t) => (item(t.id)?.left === 0 ? '未払い（支払済）' : '未払い');
  const FROM = { repay: 'debt', pay: 'due', waive: 'due', back: 'deposit', sell: 'stock' };
  const label = (a) => (a.type === 'stock' ? `${a.name}（${ACCT[a.acct]}）` : a.name);
  const FAR = '9999-12-31';
  const now = () => S.money(today());
  const item = (id) => now().items.get(id);
  const open = (type) => type === 'due' ? S.txs().filter((t) => t.due && item(t.id)?.left > 0).map((t) => dueOf(t.id)).reverse() : S.assets().filter((a) => a.type === type && (type === 'stock' ? item(a.id)?.cost > 0 || item(a.id)?.book > 0 : item(a.id)?.left > 0));

  // ---------- 収支 ----------

  // 立替払いを現金収支と預金・現金に含めるか（設定）。実収支には、どちらでも含めない
  const lentIn = () => S.setting('lentCash') === true;
  const lentNote = (r, cash) => { if (cash && lentIn()) return ''; const l = L.inRange(S.txs(), r).filter((t) => t.refund && !t.excluded); return l.length ? h`<p class="sub num" style="margin-top:8px">このほかに立替払い ${yen(L.spent(l))}（${l.length}件）。あとで戻るお金として、${cash ? '支出にも預金・現金にも' : '実支出に'}数えていません。</p>` : ''; };
  // 収支。cash は預金・現金の増減、net は純資産の増減を合計にする
  const OTHERS = { deposit: ['🏦', '定期預金などの預け入れ'], back: ['🏦', '定期預金などの引き出し'], buy: ['📈', '株を買った'], sell: ['📈', '株を売った'], lent: ['🏢', '立替払い'], set: ['👛', '実際の額に合わせた分'] };
  const result = (r, basis = ui.basis || 'cash') => {
    const s = M.statement(S.money(FAR).log, r.start, r.end), of = (l) => sum(l.map((t) => t.amount)), cash = basis === 'cash', keep = (l) => l.filter((t) => !t.flow && !(cash && t.due)), real = s.real + (cash ? s.unpaid : 0);
    const incomes = keep(s.incomes).map((t) => (t.id ? t : { ...t, ...S.interestIn() })), expenses = keep(s.expenses), repaid = cash ? s.repaid : [], paid = cash ? s.paid : [];
    // 実収入・実支出のほかに、預金・現金が動いたもの。まとめた名前は付けず、それぞれの名前で並べる
    const names = (l) => [...new Set(l.map((t) => asset(t.assetId || t.id)?.name).filter(Boolean))].slice(0, 4).join('、'), ex = (ic, name, v, sub = '') => ({ ic, name, v, sub }), marks = (l) => of(l.filter((t) => t.flow && !t.gift)), gift = of(s.incomes.filter((t) => t.gift)), other = (k) => ex(...OTHERS[k], s.others.get(k) || 0), neg = (k) => ex(...OTHERS[k], -(s.others.get(k) || 0));
    const pack = (l) => (cash ? l.filter((e) => e.v) : []), ins = pack([ex('💳', '借入', of(s.loans), names(s.loans)), other('back'), ex('🔁', '実収入に入れない記録', marks(s.incomes))]);
    const outs = pack([ex('💳', '返済', of(repaid), names(repaid)), neg('deposit'), neg('lent'), ex('⏳', L.PAID.pay, of(paid), names(paid)), ex('🔁', '実支出に入れない記録', marks(s.expenses))]);
    const total = (l) => sum(l.map((e) => e.v)), got = of(incomes), spentReal = of(expenses);
    return { ...s, basis, incomes, expenses, real, got, spentReal, ins, outs, rest: pack(['buy', 'sell', 'set'].map(other)), income: got + total(ins), expense: spentReal + total(outs), has: s.incomes.length > 0 || s.loans.length > 0 || (!cash && s.gains.length > 0), gift, marked: s.marked - gift, total: (cash ? s.cash : s.net) - gift };
  };
  const line = (t, v, s = '', cls = '') => h`<div class="row ${cls}"><span class="mid"><span class="t wrap">${t}</span>${s && h`<span class="s wrap">${s}</span>`}</span><span class="amt num">${v}</span></div>`;
  const bars = (p) => { const m = Math.max(p.income, p.expense, 1), one = (cls, name, v) => h`<div class="${cls}"><p><span class="k">${name}</span><b class="num">${yen(v)}</b></p><i style="width:${Math.max(0, (v / m) * 100)}%"></i></div>`; return h`<div class="cmp">${one('in', p.basis === 'cash' ? '収入' : '実収入', p.income)}${one('out', p.basis === 'cash' ? '支出' : '実支出', p.expense)}</div>`; };
  // 設定で収入に含めない仕送り。合計から除き、別に出す
  const giftName = () => S.giftNode()?.name || '仕送り', giftRow = (p) => (p.gift ? line(giftName(), signed(p.gift), '設定で、収入には含めないようにしています') : ''), giftNote = (n) => (n ? h`<p class="sub num" style="margin-top:8px">このほかに${giftName()} ${yen(n)}。設定で、収入には含めないようにしています。</p>` : '');
  // 分析の収入の下に出す、含めていない仕送りの合計。r がなければ全期間
  const giftSum = (r) => { const l = S.incomes().filter((t) => t.gift && (!r || (t.date >= r.start && t.date <= r.end))); return l.length ? giftNote(sum(l.map((t) => t.amount))) : ''; };
  // 合計の内訳。純資産のほうは、資産の画面の「理由」にも使う
  const netRows = (p) => h`${line('実収入 − 実支出', signed(p.real))}${p.gain ? line('そのほかの損益', signed(p.gain), '株式の値動きや、払わないことにした分など') : ''}${p.marked ? line('実収支に入れない記録', signed(p.marked), '相手の資産や借金を登録していないので、純資産も増減します') : ''}${p.adj ? line('実際の額に合わせた分', signed(p.adj), '記録し忘れなど') : ''}${p.open ? line('前からある資産と借金の登録', signed(p.open)) : ''}`;
  const cashRows = (p) => h`${line('実収入 − 実支出', signed(p.real))}${p.ins.map((e) => line(e.name, signed(e.v)))}${p.outs.map((e) => line(e.name, signed(-e.v)))}${p.rest.map((e) => line(e.name, signed(e.v)))}`;
  const BASIS = { get cash() { return lentIn() ? '借入、返済、預け入れ、立替払いなども数えます。未払いは、払うまで数えません。' : '借入、返済、預け入れなども数えます。未払いは、払うまで数えません。立替払いも数えません（設定で変えられます）。'; }, net: '実収入と実支出に、株式の値動きなどを足したものです。未払いも数え、立替払いや借入、返済などは数えません。' };
  const unpaidNote = (p) => (p.unpaid ? h`<p class="sub num" style="margin-top:8px">このほかに、未払いの支出 ${yen(p.unpaid)}。預金・現金は減っていません。</p>` : '');
  // 収入の記録がない期間は、赤字とは表示せず、支出だけを出す
  // 収入がないときは、支出の合計だけを出す
  const hero = (name, p, r) => {
    if (!p.has) return h`<section class="card hero"><p class="sub">${name}の${p.basis === 'cash' ? '支出' : '実支出'}</p><p class="big num">${yen(p.expense)}</p>${p.outs.length ? h`<p class="sub num">うち${p.outs.map((e) => `${e.name} ${yen(e.v)}`).join('、')}</p>` : ''}${p.basis === 'cash' ? unpaidNote(p) : ''}${lentNote(r, p.basis === 'cash')}<p class="sub">収入の記録はまだありません。入れると、収支を計算します。</p></section>`;
    const cash = p.basis === 'cash', at = (d) => S.money(d)[cash ? 'cash' : 'net'], from = at(L.addDays(r.start, -1));
    return h`<section class="card hero"><p class="sub">${name}の${cash ? '現金収支' : '実収支'}（${p.gift ? `${giftName()}を除く` : `${cash ? '預金・現金' : '純資産'}の増減`}）</p><p class="big num">${signed(p.total)}</p>${p.gift ? h`<p class="sub num">${giftName()} ${signed(p.gift)}を足すと、${cash ? '預金・現金' : '純資産'}の増減は <span class="nb">${signed(p.total + p.gift)}</span></p>` : ''}<p class="sub num">${cash ? '預金・現金' : '純資産'} ${yen(from)} → ${yen(at(r.end))}</p>
      ${cash ? (p.ins.length || p.outs.length || p.rest.length ? h`<div class="rows split">${cashRows(p)}</div>` : '') : h`<div class="rows split">${netRows(p)}</div>`}${bars(p)}${cash ? unpaidNote(p) : ''}${lentNote(r, p.basis === 'cash')}</section>`;
  };
  const gainName = (e) => { const a = asset(e.r.assetId); return a ? label(a) : ''; };
  const yearEnd = (m) => m.date.endsWith('-12-31');
  const gainWhy = (e) => (e.kind === 'value' ? `${yearEnd(e) ? '年末' : md(e.date)}の${asset(e.r.assetId)?.type === 'deposit' ? '額' : '時価'}に直した分　${yen(e.was)} → ${yen(e.book)}` : e.kind === 'sell' ? `${md(e.date)}に売った分` : e.kind === 'waive' ? `${md(e.date)}に、払わないことにした分` : e.kind === 'pay' ? `${md(e.date)}に、元の額より多く払った分` : e.kind === 'back' ? `${md(e.date)}に、預けた額より少なく戻った分` : `${md(e.date)}の返済で減った、これから払う利息など`);
  const views = {
    pl() {
      const yearly = ui.span === 'year', r = yearly ? L.yearRange(ui.year, firstMonth()) : L.periodRange(ui.period), basis = ui.basis || 'cash', p = result(r, basis), name = yearly ? yearName(ui.year) : `${Number(ui.period.slice(5))}月`;
      const by = L.groupSum(p.incomes, (t) => t.categoryId), posIn = L.positiveSum(by), cats = L.groupSum(p.expenses, (t) => t.categoryId), pos = L.positiveSum(cats);
      const row = (ic, name, v, s = '', pct = '') => h`<div class="row"><span class="ico plain">${ic}</span><span class="mid"><span class="t wrap">${name}</span>${s}</span><span class="amt num">${v}${pct && h`<small>${pct}</small>`}</span></div>`;
      // 実収入（実支出）の小計のあとに、借入や返済などを並べる
      const extra = (name, v, list) => (list.length ? h`${line(name, yen(v), '', 'tot')}${list.map((e) => row(e.ic, e.name, yen(e.v), e.sub ? h`<span class="s wrap">${e.sub}</span>` : ''))}` : '');
      return h`${head('収支')}${viewSeg()}${spanNav()}${hero(name, p, r)}<p class="sub" style="margin:-4px 4px 14px">${BASIS[basis]}</p>
        <div class="grid2"><div><section class="card"><header><h2 class="in"><span class="k">${basis === 'cash' ? '収入' : '実収入'}</span></h2><b class="num">${yen(p.income)}</b></header>${by.length || p.ins.length ? h`<div class="rows">${by.map((g) => catBar(g, posIn, 'pl-in'))}${extra('実収入', p.got, p.ins)}</div>` : h`<p class="sub">この期間の${p.gift ? `、${giftName()}のほかの` : ''}収入の記録はありません。</p>`}${giftNote(p.gift)}</section>
        ${p.rest.length ? h`<section class="card"><header><h2>${p.rest.some((e) => e.ic === '📈') ? '株式' : '預金・現金の調整'}</h2><b class="num">${signed(sum(p.rest.map((e) => e.v)))}</b></header><div class="rows">${p.rest.map((e) => row(e.ic, e.name, signed(e.v)))}</div><p class="sub" style="margin-top:10px">収入にも支出にも入れず、預金・現金の増減として数えます。</p></section>` : ''}
        ${basis === 'cash' || !p.gains.length ? '' : h`<section class="card"><header><h2>そのほかの損益</h2><b class="num">${signed(p.gain)}</b></header><div class="rows">${p.gains.map((e) => line(gainName(e), signed(e.gain), gainWhy(e)))}</div>${p.gains.some((e) => e.kind === 'value' && asset(e.r.assetId)?.type === 'stock') ? h`<p class="sub" style="margin-top:10px">年末の時価は、見込みの税金を引いた額で計算しています。</p>` : ''}</section>`}</div>
        <div><section class="card"><header><h2 class="out"><span class="k">${basis === 'cash' ? '支出' : '実支出'}</span></h2><b class="num">${yen(p.expense)}</b></header>${cats.length || p.expense ? h`<div class="rows">${cats.map((g) => catBar(g, pos, 'pl-cat'))}${extra('実支出', p.spentReal, p.outs)}</div>` : h`<p class="sub">この期間の支出はありません。</p>`}</section></div></div>`;
    },
    assets() {
      const st = S.start();
      // 選んだ月か年の終わり（途中なら今日）の内訳と、その前の月か年の終わりからの増減
      const yearly = ui.span === 'year', range = yearly ? L.yearRange(ui.year, firstMonth()) : L.periodRange(ui.period), end = range.end < today() ? range.end : today(), s = S.money(end);
      if (!s.started) return h`${head('資産')}${viewSeg()}${spanNav()}<p class="empty">資産の計算は、${ymd(st.date)}からです。</p>`;
      const prev = S.money(L.addDays(range.start, -1)), first = !prev.started, basis = ui.basis || 'cash', isCash = basis === 'cash', key = isCash ? 'cash' : 'net', what = isCash ? '預金・現金' : '純資産', t = result({ start: range.start, end }, basis), was = first ? st.cash : prev[key], cur = end === today();
      const name = yearly ? yearName(ui.year) : `${Number(ui.period.slice(5))}月`, before = yearly ? `${yearName(ui.year - 1)}末` : `${Number(L.addMonths(ui.period, -1).slice(5))}月末`, last = yearly ? '前の年末' : '先月末', at = cur ? '今日' : `${name}末`;
      const diff = (a, b) => (first ? '' : a === b ? h`<small>変わりなし</small>` : h`<small>${last}より ${signed(a - b)}</small>`);
      const row = (act, name, v, sub, d) => h`<button class="row" data-a="${act}"><span class="mid"><span class="t">${name}</span><span class="s wrap">${sub}</span></span><span class="amt num">${yen(v)}${d}</span></button>`;
      const n = (type) => [...s.items.values()].filter((i) => i.type === type && (type === 'stock' ? i.cost > 0 || i.book > 0 : i.left > 0)), stocks = n('stock'), priced = stocks.length && stocks.every((i) => i.price), debts = n('debt'), dues = n('due').filter((i) => asset(i.id));
      // 現金収支では預金・現金、実収支では純資産を主にして、増減の理由も、それぞれの収支の内訳で出す
      const top = h`<section class="card hero"><p class="sub">${at}の${isCash ? '預金・現金' : '純資産（資産から負債を引いた、自分の分）'}</p><p class="big num">${yen(s[key])}</p><p class="sub">${first ? `${ymd(st.date)}の0円から計算しています` : `${last}より ${signed(s[key] - prev[key])}`}</p>${s.cash < 0 ? h`<p class="sub" style="margin-top:8px">${ymd(st.date)}の0円から計算しています。過去の収入を入れ終わるまでは、マイナスになります。</p>` : ''}${isCash ? h`<button class="link" style="margin-top:8px" data-a="cash">今月の動きと計算のしかた</button>` : boxes(s)}</section>
        <section class="card"><header><h2>${name}に${what}が${s[key] === was ? '変わらなかった' : s[key] > was ? '増えた' : '減った'}理由</h2></header><div class="rows">${line(first ? `${ymd(st.date)}の始まり` : `${before}の${what}`, yen(was))}${isCash ? cashRows(t) : netRows(t)}${giftRow(t)}${line(cur ? `今の${what}` : `${name}末の${what}`, yen(s[key]), '', 'tot')}</div><p class="sub" style="margin-top:12px">${isCash ? '借入、返済、定期預金の出し入れ、株式の売買も、預金・現金の増減として数えます。' : '借入、返済、定期預金の出し入れ、株式の購入は、お金の置き場所が変わるだけなので、純資産は増減しません。'}</p></section>`;
      const cashRow = row('cash', '預金・現金', s.cash, '自動で計算', diff(s.cash, prev.cash)), lentRow = s.lent ? line('立替払いの合計', yen(s.lent), '預金・現金から引いた分。あとで戻るとみなし、純資産は減らしません') : '';
      return h`${head('資産')}${viewSeg()}${spanNav()}${S.assets().length ? '' : h`<p class="note">借金や定期預金、株式は、「入力」の「区分」から記録すると、ここに出ます。</p>`}
        <div class="grid2"><div>${top}</div>
        <div>${isCash ? h`<p class="sub" style="margin:4px 4px 10px">次は、預金・現金には入らないものです。合わせた額は「実収支」で見られます。</p>` : ''}<section class="card"><header><h2 class="asset"><span class="k">${isCash ? '預金・現金のほかの資産' : '資産（持っているもの）'}</span></h2><b class="num">${yen(s.assets - (isCash ? s.cash : 0))}</b></header><div class="rows">${isCash ? '' : cashRow}${row('deposits', '定期預金・債権', s.deposit, n('deposit').length ? `${n('deposit').length}件` : '定期預金、債券、人に貸したお金', diff(s.deposit, prev.deposit))}${row('stocks', '株式・投資信託', s.stock, !stocks.length ? 'NISAと特定口座' : priced && sum(stocks.map((i) => i.tax)) ? `年末の時価 ${yen(sum(stocks.map((i) => i.price)))} − 見込みの税金 ${yen(sum(stocks.map((i) => i.tax)))}` : `${stocks.length}件。年末の時価か、買った額`, diff(s.stock, prev.stock))}${lentRow}</div></section>
        <section class="card"><header><h2 class="debt"><span class="k">負債（これから払うもの）</span></h2><b class="num">${yen(s.debt)}</b></header>${debts.length ? h`<div class="rows">${debts.map((i) => { const a = asset(i.id); return h`<button class="row" data-a="debt" data-id="${a.id}"><span class="mid"><span class="t">${a.name}</span><span class="s wrap">${a.monthly ? `毎月${dayName(a.day)}に${yen(a.monthly)}ずつ、自動で減ります` : a.lender || '返したときに記録します'}</span></span><span class="amt num">${yen(i.left)}${prev.items.has(a.id) ? diff(i.left, prev.items.get(a.id).left) : ''}</span></button>`; })}</div>` : dues.length ? '' : h`<p class="sub">登録した借金はありません。</p>`}${dues.length ? h`<div class="rows">${dues.map((i) => { const a = asset(i.id); return h`<button class="row" data-a="due" data-id="${a.id}"><span class="mid"><span class="t">${a.name}</span><span class="s">未払い</span></span><span class="amt num">${yen(i.left)}</span></button>`; })}</div>` : ''}${doneDebts(end)}${doneDues(end)}</section></div></div>`;
    },
  };
  // 返し終わった借金も、あとから記録を見たり直したりできるようにする
  const doneRow = (a, act, sub) => h`<button class="row" data-a="${act}" data-id="${a.id}"><span class="mid"><span class="t">${label(a)}</span><span class="s">${sub}</span></span></button>`;
  const folded = (name, list) => (list.length ? h`<details class="td-bad"><summary style="color:var(--accent)">${name}（${list.length}件）</summary><div class="rows">${list}</div></details>` : '');
  const doneDebts = (end) => folded('返し終わった借金', S.assets().filter((a) => a.type === 'debt' && a.date <= end && !(item(a.id)?.left > 0)).map((a) => doneRow(a, 'debt', `${ymd(a.date)}に借りた ${yen(a.got ?? a.amount)}`)));
  const doneDues = (end) => folded('済んだ未払い分', S.txs().filter((t) => t.due && t.date <= end && !(item(t.id)?.left > 0)).map((t) => dueOf(t.id)).map((a) => doneRow(a, 'due', `${ymd(a.date)}の支出 ${yen(a.amount)}`)));
  // 分析の画面に出す、収支と資産の推移。月ごとは選んだ月までの12か月、年ごとは全期間
  const KINDS = [['', '純資産'], ['cash', '預金・現金'], ['deposit', '定期預金・債権'], ['stock', '株式・投資信託'], ['debt', '負債']];
  function spans() {
    const from = S.start().date, part = (r) => (r.end > today() ? '（今日まで）' : '');
    if (ui.trend !== 'year') return Array.from({ length: 12 }, (_, i) => L.addMonths(ui.period, i - 11)).map((ym) => ({ name: mlabel(ym), label: `${Number(ym.slice(5))}月`, ...L.periodRange(ym) })).filter((r) => r.end >= from && r.start <= today()).map((r) => ({ ...r, part: part(r) }));
    const at = (d) => L.yearOf(L.periodOf(d), firstMonth()), a = at(from), b = at(today());
    return Array.from({ length: b - a + 1 }, (_, i) => ({ name: yearName(a + i), label: String(a + i), ...L.yearRange(a + i, firstMonth()) })).map((r) => ({ ...r, part: part(r) }));
  }
  const trendNav = (mid = '') => h`${seg('trend', ui.trend, [['month', '月ごと'], ['year', '年ごと']])}${mid}${ui.trend === 'year' ? '' : periodNav()}`;
  const trends = {
    pl() {
      const basis = ui.basis || 'cash', cash = basis === 'cash', list = spans().map((r) => ({ ...r, q: result(r, basis) }));
      // 収支の合計には入るが、収入にも支出にも入らないもの
      const extraOf = (q, sep = '　') => { const v = q.total - q.income + q.expense; return v ? `${sep}${cash ? '株式の売買など' : '株式の値動きなど'} ${signed(v)}` : ''; };
      return h`${trendNav()}<section class="card"><header><h2>${cash ? '現金収支' : '実収支'}の推移</h2></header><div class="legend"><span class="k in">${cash ? '収入' : '実収入'}</span><span class="k out">${cash ? '支出' : '実支出'}</span></div>${list.length ? pairs(list.map(({ q, ...r }) => ({ label: r.label, a: q.income, b: q.expense, tip: `${r.name}${r.part}\n収入 ${yen(q.income)}\n支出 ${yen(q.expense)}${extraOf(q, '\n')}${q.gift ? `\nほかに${giftName()} ${yen(q.gift)}` : ''}${q.has ? `\n収支 ${signed(q.total)}` : '\n収入の記録なし'}` }))) : ''}</section>
        <section class="card"><div class="rows">${[...list].reverse().map(({ q, ...r }) => line(`${r.name}${r.part}`, q.has ? signed(q.total) : '—', `収入 ${yen(q.income)}　支出 ${yen(q.expense)}${extraOf(q)}${q.gift ? `　ほかに${giftName()} ${yen(q.gift)}` : ''}${q.has ? '' : '　収入の記録なし'}`))}</div></section>`;
    },
    asset() {
      const isCash = (ui.basis || 'cash') === 'cash', k = isCash ? 'cash' : ui.anAsset || '', name = KINDS.find(([v]) => v === k)[1], list = spans().map((r) => ({ ...r, q: S.money(r.end < today() ? r.end : today()) })), val = (q) => (k ? q[k] : q.net), color = k === 'debt' ? 'var(--c4)' : 'var(--c1)';
      const tip = (r) => `${r.name}${r.part || '末'}\n${k ? `${name} ${yen(val(r.q))}` : `資産 ${yen(r.q.assets)}\n負債 ${yen(r.q.debt)}\n純資産 ${yen(r.q.net)}`}`;
      const kinds = isCash ? '' : h`<div class="chips" role="group" aria-label="見るもの">${KINDS.map(([v, l]) => h`<button data-a="set" data-k="anAsset" data-v="${v}" aria-pressed="${String(v === k)}">${l}</button>`)}</div>`;
      return h`${trendNav(kinds)}
        <section class="card"><header><h2>${name}の推移</h2></header>${!list.length ? '' : k ? columns(list.map((r) => ({ label: r.label, payment: val(r.q), stack: [{ name, value: val(r.q), color }], tip: tip(r) }))) : h`<div class="legend"><span class="k asset">資産</span><span class="k debt">負債</span><span class="k net-k">純資産（線）</span></div>${worth(list.map((r) => ({ label: r.label, up: r.q.assets, down: r.q.debt, net: r.q.net, tip: tip(r) })))}`}</section>
        <section class="card"><div class="rows">${list.map((r, i) => line(`${r.name}${r.part || '末'}`, h`${yen(val(r.q))}${i ? h`<small>${val(r.q) === val(list[i - 1].q) ? '変わりなし' : `${ui.trend === 'year' ? '前の年末' : '前の月末'}より ${signed(val(r.q) - val(list[i - 1].q))}`}</small>` : ''}`, k ? '' : `資産 ${yen(r.q.assets)}　負債 ${yen(r.q.debt)}`)).reverse()}</div></section>`;
    },
  };
  const dayName = (d) => (Number(d) === 31 ? '末日' : `${d}日`);
  // 左に資産、右に負債と純資産を、金額に合わせた高さで並べる
  function boxes(s) {
    const left = [['預金・現金', s.cash], ['定期預金・債権', s.deposit], ['株式・投資信託', s.stock], ['立替払いの合計', s.lent]].filter(([, v]) => v).map((b) => [...b, 'asset']), right = [['負債', s.debt, 'debt'], ['純資産', s.net, 'own']].filter(([, v]) => v);
    if (s.net < 0) { left.push(['負債のほうが多い分', -s.net, 'lack']); right.pop(); }
    const all = Math.max(s.assets, s.debt); if (all <= 0 || left.some(([, v]) => v < 0)) return '';
    const col = (list) => h`<div>${list.sort((a, b) => (a[2] === b[2] ? b[1] - a[1] : 0)).map(([name, v, cls]) => h`<div class="b ${cls} ${v / all < 0.14 ? 'thin' : ''}" style="flex:${v / all < 0.14 ? 'none' : `${v} 1 0`}">${name}<b class="num">${yen(v)}</b></div>`)}</div>`;
    return h`<div class="bal">${col(left)}${col(right)}</div><p class="sub">左が持っているもの、右がその内訳です。</p>`;
  }
  // ホームの「お知らせ」に出すもの。時価の入力と、戻る予定の日が来た預け先
  const arrived = () => open('deposit').filter((a) => a.due && a.due <= today());
  const waiting = () => !!(S.valuesDue() || arrived().length);
  // 前からあった借入と返済を「奨学金 › 貸与型」に移した知らせと、ふつうの支出に入っていそうな返済の案内
  function loanNotices(notice, btn) {
    const ids = new Set(S.assets().filter((a) => a.loan === 'auto').map((a) => a.id)), n = (type) => S.moves().filter((m) => m.type === type && ids.has(m.assetId)).length, back = n('repay'), found = S.setting('loanKeep') ? [] : loanPays();
    return [ids.size && !S.setting('loanSeen') && notice('🎓', `借入${ids.size + n('more')}件と返済${back}件を「奨学金 › 貸与型」に移しました`, '金額・日付・借金の残り・収支は変わっていません。奨学金ではないものは、「資産」でその借金を開き、「内容を直す」で「ほかの借入」に戻せます。', btn('確認した', 'loan-seen')),
      found.length && notice('🎓', `支出に、奨学金の返済と思われる記録が${found.length}件あります`, '選んだものを、借金の返済に移せます。', btn('確かめる', 'loan-pays', 'pri'))];
  }
  // 奨学金の返済と思われる支出。sure は、奨学金の返済と書いてあるか、お店が借入元と同じもの。same は、同じ月に同じ額の返済がもうあるもの
  function loanPays() {
    const debts = S.assets().filter((a) => a.type === 'debt' && a.loan); if (!debts.length) return [];
    const names = debts.flatMap((a) => [a.lender, a.name]).map((v) => L.nameKey(v)).filter((s) => s.length > 1), pays = new Set(S.moves().filter((m) => m.type === 'repay' && debts.some((a) => a.id === m.assetId)).map((m) => `${m.date.slice(0, 7)}-${m.amount}`));
    return S.txs().filter((t) => t.amount > 0 && !t.refund && !t.due && !t.incomeId && !t.excluded && !String(t.id).startsWith('int-')).flatMap((t) => {
      const s = L.nameKey([t.place, t.item, t.memo, ...[t.categoryId, t.genreId, t.subId].map((id) => id && S.node(id)?.name)].filter(Boolean).join(' ')), who = [t.place, t.item].map((v) => L.nameKey(v)), from = names.some((n) => who.includes(n)), word = /奨学|学生支援機構|jasso/.test(s);
      if (!word && !from) return [];
      const same = pays.has(`${t.date.slice(0, 7)}-${t.amount}`); return [{ ...t, same, sure: !same && !/手数料|保証料|利息|延滞/.test(s) && (from || /返済|返還/.test(s)) }];
    });
  }
  // 選んだ支出を返済に変えたときの記録。元の支出の内容は was に残す。over は、借金の残りより多いか、借りる前の日付で、返済にできないもの
  function loanMoves(f) {
    const list = f.list.filter((t) => f.sel.has(t.id)), rows = list.map((t) => ({ id: `repay-${t.id}`, kind: 'move', data: { type: 'repay', assetId: f.to, amount: t.amount, date: t.date, createdAt: t.createdAt || Date.now(), memo: [t.place, t.item, t.memo].filter(Boolean).join('・'), was: S.record(t.id).data } })), ids = new Set(rows.map((r) => r.id));
    const l = { start: S.start(), assets: S.assets(), moves: [...S.moves(), ...rows.map((r) => ({ id: r.id, ...r.data }))], txs: S.txs().filter((t) => t.due), incomes: [] }, s = M.run(l, FAR), paid = new Map(s.log.filter((e) => ids.has(e.r.id)).map((e) => [e.r.id, e.paid]));
    return { list, rows, over: rows.filter((r) => paid.get(r.id) !== r.data.amount), left: M.run(l, today()).items.get(f.to)?.left || 0 };
  }
  function notices(notice, btn) {
    const d = S.valuesDue(), olds = S.moves().filter((m) => m.type === 'refund'), slips = slipPays();
    return [d && notice('📈', `株式・投資信託の${d.year}年末の時価を入れる`, `${d.year}年12月31日の時価を入れると、${d.year}年の損益にさかのぼって入れます。`, btn('入力', 'values', 'pri')),
      ...loanNotices(notice, btn), ...arrived().map((a) => notice('🏦', `${a.name}が戻る予定の日になりました`, `${fulldate(a.due)}・${yen(item(a.id).left)}。戻ってきた額を記録します。`, btn('入力', 'mv', 'pri', h`data-v="back" data-id="${a.id}"`))), olds.length && !S.setting('backKeep') && notice('🏢', `以前に入れた「立替の戻り」が${olds.length}件あります`, `合計 ${yen(sum(olds.map((m) => m.amount)))}。立替払いを収支から外したので、これらも収支や預金・現金に数えていません。`, h`${btn('残す', 'back-keep')}${btn('削除', 'back-drop', 'pri')}`), slips.length && !S.setting('slipKeep') && notice('🧾', `源泉徴収票との差として足した給与が${slips.length}件あります`, `${slips.map((t) => `${t.date.slice(0, 4)}年 ${yen(t.amount)}`).join('、')}。照らし合わせる機能はなくしましたが、足した記録は残っています。通帳や明細から同じ年の給与を入れたときは、二重にならないか確かめてください。`, h`${btn('残す', 'slip-keep')}${btn('削除', 'slip-drop')}`)].filter(Boolean);
  }
  function worthCard() {
    if (!S.incomes().length && !S.assets().length && !S.moves().length) return ''; // 支出しかないうちは、大きなマイナスになるだけなので出さない
    const s = now(), prev = S.money(L.addDays(`${today().slice(0, 7)}-01`, -1));
    if ((ui.basis || 'cash') === 'cash') return h`<section class="card hero"><header><p class="sub">預金・現金（今日）</p><button class="link" data-a="home-go" data-v="assets">資産</button></header><p class="big num">${yen(s.cash)}</p>${prev.started ? h`<p class="sub">先月末より ${signed(s.cash - prev.cash)}</p>` : ''}</section>`;
    return h`<section class="card hero"><header><p class="sub">純資産（今日）</p><button class="link" data-a="home-go" data-v="assets">資産</button></header><p class="big num">${yen(s.net)}</p>${prev.started ? h`<p class="sub">先月末より ${signed(s.net - prev.net)}</p>` : ''}<div class="two"><div class="asset"><span class="k">資産</span><b class="num">${yen(s.assets)}</b></div><div class="debt"><span class="k">負債</span><b class="num">${yen(s.debt)}</b></div></div></section>`;
  }
  // 次の返済と、満期などで戻る予定
  function planCard() {
    const list = [...open('debt').map((a) => { const p = M.nextPayment(a, item(a.id).left, today()); return p && { date: p.date, h: h`<button class="row" data-a="debt" data-id="${a.id}"><span class="mid"><span class="t">${a.name}の返済</span><span class="s">${fulldate(p.date)}・自動で記録</span></span><span class="amt num">${yen(p.amount)}</span></button>` }; }),
      ...open('deposit').filter((a) => a.due > today()).map((a) => ({ date: a.due, h: h`<button class="row" data-a="asset-edit" data-id="${a.id}"><span class="mid"><span class="t">${a.name}</span><span class="s">${fulldate(a.due)}に戻る予定</span></span><span class="amt num">${yen(item(a.id).left)}</span></button>` }))].filter(Boolean).sort((a, b) => (a.date < b.date ? -1 : 1)).slice(0, 4);
    return list.length ? h`<section class="card"><header><h2>これからの予定</h2></header><div class="rows">${list.map((p) => p.h)}</div></section>` : '';
  }

  // ---------- 履歴に並べる、支出以外の記録 ----------
  // excluded を付け、支出の合計には入らないようにする
  // 貸与型の奨学金の借入と返済は、「奨学金 › 貸与型」のカテゴリでも探せるようにする
  const loanCat = () => { const [categoryId, genreId = null, subId = null] = S.pathOf(S.loanNode()?.id); return categoryId ? { categoryId, genreId, subId } : {}; };
  const loanName = () => { const n = S.loanNode(); return n ? `${S.node(n.path[0]).name}（${n.name}）` : '奨学金（貸与型）'; };
  function entries() {
    const log = new Map(S.money(FAR).log.map((e) => [e.r.id, e])), out = [], g = (v, name = '損益') => (v ? `${name} ${signed(v)}` : '');
    for (const t of S.incomes()) { const c = incOf(t), a = t.stockId && asset(t.stockId); out.push({ ...t, entry: 'income', icon: c.icon, title: c.name, sub: [t.payer, t.about, a && label(a), t.flow && (t.gift ? '収入に含めない' : '実収入に入れない'), t.est && '手取りから逆算', t.given && '総額を入力', t.memo], value: signed(t.amount), act: 'income-edit' }); }
    for (const a of S.assets()) {
      if (a.type === 'stock' && !a.opening) continue;
      const v = a.type === 'stock' ? a.opening.book : a.amount, name = a.opening ? { debt: '前からの借金', deposit: '前から預けていたお金', stock: '前から持っていた株' }[a.type] : { debt: '借入', deposit: a.form === FORMS[0] ? '定期預金の預け入れ' : '預けた・貸した' }[a.type], bor = a.type === 'debt' && !a.opening, dep = a.type === 'deposit' && !a.opening;
      out.push({ ...a, entry: 'move', ...(a.loan && loanCat()), ...((bor || dep) && { split: bor ? 'borrow' : 'lend', side: bor ? 'income' : 'tx', flow: true, sumName: bor ? '借入' : '預け入れ' }), icon: a.loan ? '🎓' : { debt: '💳', deposit: '🏦', stock: '📈' }[a.type], title: a.loan ? `${loanName()}の${name}` : name, sub: [label(a), a.lender !== a.name && a.lender, a.memo], value: bor ? signed(v) : dep ? signed(-v) : yen(v), act: 'asset-edit' });
    }
    for (const m of S.moves()) {
      const a = asset(m.assetId), e = log.get(m.id); if (!['set', 'refund'].includes(m.type) && !a) continue;
      if (m.type === 'pay') {
        const list = paysOf(m); if (list[0].id !== m.id) continue;
        const v = sum(list.map((o) => log.get(o.id)?.paid ?? o.amount)), fee = payFee(list);
        out.push({ ...m, entry: 'move', split: 'pay', side: 'tx', flow: true, sumName: L.PAID.pay, amount: v, icon: '⏳', title: L.PAID.pay, sub: [payNames(list.map((o) => asset(o.assetId))), fee && `ほかに手数料 ${yen(fee.amount)}`, list.map((o) => o.memo).find(Boolean)], value: signed(-v), note: g(sum(list.map((o) => log.get(o.id)?.gain || 0))), act: 'move-edit' }); continue;
      }
      const [ic, title] = { more: ['💳', '追加の借入'], repay: ['💳', '返済'], pay: ['⏳', L.PAID.pay], waive: ['⏳', '払わないことにした分'], back: ['🏦', a?.form === FORMS[0] ? '定期預金の引き出し' : '戻ってきた'], buy: ['📈', '株を買った'], sell: ['📈', '株を売った'], value: a?.type === 'deposit' ? ['🏦', yearEnd(m) ? '年末の額' : '残りの額・評価額'] : ['📈', yearEnd(m) ? '年末の時価' : '時価'], set: ['👛', '実際の額に合わせた'], refund: ['🏢', '以前の「立替の戻り」'] }[m.type];
      out.push({ ...m, entry: 'move', split: m.type === 'more' ? 'borrow' : ['repay', 'pay', 'back', 'buy', 'sell'].includes(m.type) ? m.type : '', ...(a?.loan && loanCat()), ...(['repay', 'pay'].includes(m.type) && { side: 'tx', flow: true, sumName: m.type === 'pay' ? L.PAID.pay : '返済', amount: e?.paid ?? m.amount }), ...(m.type === 'more' && { side: 'income', flow: true, sumName: '借入' }), ...(m.type === 'back' && { side: 'income', flow: true, sumName: '引き出し', moved: m.amount - (e?.interest || 0) }), icon: a?.loan ? '🎓' : ic, title: a?.loan ? `${loanName()}の${title}` : title, sub: [a && label(a), m.auto && '自動で記録', m.type === 'refund' && '収支に数えない', m.memo], value: ((v) => (['repay', 'pay', 'buy'].includes(m.type) ? signed(-v) : ['more', 'back', 'sell'].includes(m.type) ? signed(v) : yen(v)))(m.type === 'repay' && e?.paid !== undefined ? e.paid : m.amount), note: m.type === 'back' ? (e?.interest ? g(e.interest, '利息') : g(e?.gain)) : m.type === 'set' ? g(e?.adj, '差') : g(e?.gain), act: m.type === 'value' && a?.type !== 'deposit' && yearEnd(m) ? 'values' : 'move-edit' });
    }
    return out.map((e) => ({ ...e, excluded: true, marks: [], sub: e.sub.filter(Boolean).join('・') })).sort((a, b) => (a.date !== b.date ? (a.date < b.date ? 1 : -1) : (b.createdAt || 0) - (a.createdAt || 0)));
  }
  const entryRow = (e, date) => h`<button class="row" data-a="${e.act}" data-id="${e.id}" data-y="${e.date.slice(0, 4)}"><span class="ico plain">${e.icon}</span><span class="mid"><span class="t">${e.title}</span><span class="s">${[date && dateText(e.date, date), e.sub].filter(Boolean).join('・')}</span></span><span class="amt num ${e.entry === 'income' ? 'plus' : 'moved'}">${e.value}${e.note && h`<small>${e.note}</small>`}</span></button>`;
  // 借金や預け先の名前
  const entryName = (e) => { const a = asset(e.assetId || e.id); return a ? label(a) : e.title; };
  const entrySlim = (e) => h`<button class="slim" data-a="${e.act}" data-id="${e.id}" data-y="${e.date.slice(0, 4)}"><span class="d num">${Number(e.date.slice(8))}日</span><span class="e plain">${e.icon}</span><span class="x">${e.sub || e.title}${e.sub && h`<small>${e.title}</small>`}</span><span class="amt num ${e.entry === 'income' ? 'plus' : 'moved'}">${e.value}${e.note && h`<small>${e.note}</small>`}</span></button>`;

  // ---------- 入力シート ----------
  const kindSeg = (cur) => h`<div class="seg" role="group" style="margin-top:4px">${[['tx', '支出'], ['income', '収入']].map(([v, l]) => h`<button data-a="kind" data-v="${v}" aria-pressed="${String(v === cur)}">${l}</button>`)}</div>`;
  const money = (f, k, l, sub = '', ph = '') => h`<label class="field money"><span>${l}${sub && h`<small>${sub}</small>`}</span><input data-f="${k}" data-live value="${f[k] ?? ''}" inputmode="numeric" placeholder="${ph}" autocomplete="off" aria-label="${l}"></label>`;
  const pick = (f, k, opts) => h`<div class="seg" role="group" style="margin:12px 0">${opts.map(([v, l]) => h`<button data-a="mv-set" data-k="${k}" data-v="${v}" aria-pressed="${String((f[k] || '') === v)}">${l}</button>`)}</div>`;
  const dateField = (f, k = 'date', l = '日付') => k === 'date' ? dateInput(f, l) : field(l, h`<input type="date" data-f="${k}" data-live value="${f[k] || ''}">`);
  const note = (t) => h`<p class="sub" style="margin-top:14px">${t}</p>`;
  const out = (f) => h`<div id="out">${live(f)}</div>`;
  const total = (l, v, s = '') => h`<div class="sumline"><span><b>${l}</b>${s && h`<small>${s}</small>`}</span><b class="num">${v}</b></div>`;
  const num = (v) => (v === '' || v === undefined || v === null ? null : L.calc(String(v)));
  const n0 = (v) => num(v) ?? 0;
  // 保存してある支出を開いて、区分を「未払い精算」などに変えているとき、その支出のID
  const swapOf = (f) => (f.kind === 'mv' && !f.id && f.from?.kind === 'tx' && f.from.id) || '';
  // 選べる未払い（古い順）と、それぞれの残り。直しているときは、その支払いをする前の残りにする
  function duesOf(f) {
    const own = new Set(f.id ? paysOf(S.moves().find((m) => m.id === f.id)).map((m) => m.id) : []), swap = swapOf(f);
    const at = M.run({ start: S.start(), assets: S.assets(), moves: S.moves().filter((m) => !own.has(m.id)), txs: S.txs().filter((t) => t.due), incomes: [] }, FAR).items;
    return S.txs().filter((t) => t.due && t.id !== swap && at.get(t.id)?.left > 0).map((t) => ({ ...dueOf(t.id), left: at.get(t.id).left })).sort((a, b) => (a.date === b.date ? 0 : a.date < b.date ? -1 : 1));
  }
  const leafOf = (tags) => { const c = S.describe({ tags }); return c.subId || c.genreId || c.categoryId; }, catName = (tags) => incOf(S.describe({ tags })).name;
  // 「ここで作る」未払いのもとにする支出。開いた支出か、選んだ未払いか、直しているときは元の支出
  const dueBase = (f) => { const swap = swapOf(f), pick = !swap && [...f.sel].find((id) => S.live(id)); return (swap ? S.record(swap).data : f.id && S.record(f.id).data.was) || (pick && S.record(pick).data) || null; };
  // 選んだ分と、払った額の割り当て
  function payPlan(f, dues = duesOf(f)) {
    const base = dueBase(f), rows = [...dues.filter((a) => f.sel.has(a.id)), ...f.news.map((k) => ({ id: `new:${k}`, k, fresh: true, base: base?.item || base?.place || '', name: `ここで作る分${L.isDate(f[`day:${k}`]) ? `（${mlabel(f[`day:${k}`].slice(0, 7))}）` : ''}`, date: f[`day:${k}`] || '', left: num(f[`amt:${k}`]) || 0, tags: base?.tags || [] }))].sort((a, b) => (a.date === b.date ? 0 : (a.date || FAR) < (b.date || FAR) ? -1 : 1));
    for (const x of rows) x.set = f.manual ? num(f[`to:${x.id}`]) : null;
    const s = M.spread(rows, num(f.expr) ?? 0, f.manual ? num(f.fee) : null); rows.forEach((x, i) => { x.off = s.offs[i]; });
    const old = f.id && payFee(paysOf(S.moves().find((m) => m.id === f.id))), top = [...rows].sort((a, b) => b.off - a.off)[0], from = f.feeFrom && rows.find((x) => leafOf(x.tags) === f.feeFrom);
    return { ...s, rows, left: sum(rows.map((x) => x.left)), old, tags: from ? from.tags : old ? old.tags : top?.tags || [] };
  }
  const payError = (p) => {
    const big = p.rows.find((x) => x.off > x.left); if (big) return `「${big.name}」に充てる額が、残り（${yen(big.left)}）より多くなっています`;
    if (p.over < 0) return `充てる額と手数料の合計が、払った額より ${yen(-p.over)}多くなっています`;
    return p.over > 0 ? `払った額のうち ${yen(p.over)}が、どの分にも充てられていません。充てる額か手数料を直してください` : '';
  };
  // はじめに選んでおく分。開いた支出なら、同じカテゴリで額の近いものか、古い順に払った額まで
  function payInit(f) {
    f.sel = new Set(); f.news = []; f.fee = ''; f.feeFrom = ''; f.manual = '';
    const swap = swapOf(f), v = num(f.expr) || 0;
    if (f.id) {
      const list = paysOf(S.moves().find((m) => m.id === f.id)), fee = payFee(list); list.forEach((m) => f.sel.add(m.assetId)); f.expr = String(sum(list.map((m) => m.amount)) + (fee?.amount || 0));
      const p = payPlan(f); if (p.fee !== (fee?.amount || 0) || p.rows.some((x) => x.off !== list.find((m) => m.assetId === x.id).amount)) { f.manual = '1'; f.fee = text(fee?.amount || 0); list.forEach((m) => { f[`to:${m.assetId}`] = text(m.amount); }); }
    } else if (f.assetId) f.sel.add(f.assetId);
    else if (swap) {
      const mine = leafOf(S.record(swap).data.tags), list = duesOf(f).filter((a) => a.date <= f.date && leafOf(a.tags) === mine), near = [...list].sort((a, b) => Math.abs(v - a.left) - Math.abs(v - b.left))[0];
      if (near && (Math.abs(v - near.left) <= near.left / 10 || v < near.left)) f.sel.add(near.id); else fitDues(f, list);
      if (!f.sel.size) { f.news = ['1']; f['amt:1'] = text(v || ''); f['day:1'] = ''; }
    } else { const list = duesOf(f); if (list.length === 1) f.sel.add(list[0].id); }
    delete f.assetId; return f;
  }
  // 古い順に、払った額に収まる分まで選ぶ
  function fitDues(f, list) { let v = num(f.expr) || 0; f.sel = new Set(); for (const a of list) { if (a.left > v) break; v -= a.left; f.sel.add(a.id); } }
  // 選ぶ欄を、名前ごとにまとめる。件数が多ければ、年ごとにも分ける
  function dueGroups(f, dues) {
    const key = (a) => `${a.base}|${leafOf(a.tags)}`, count = new Map(); dues.forEach((a) => count.set(key(a), (count.get(key(a)) || 0) + 1));
    const by = new Map(); for (const a of dues) { const y = count.get(key(a)) > 12 ? `${a.date.slice(0, 4)}年` : '', k = `${key(a)}|${y}`; if (!by.has(k)) by.set(k, { name: [a.base, y].filter(Boolean).join(' '), list: [] }); by.get(k).list.push(a); }
    return [...by.values()];
  }
  const foot = (f, del = 'mv-del') => h`<div class="sh-foot">${f.id ? h`<button class="btn danger" data-a="${del}">削除</button>` : ''}<button class="btn pri" data-a="submit">保存</button></div>`;
  const dayField = (f) => field('返済日', h`<select data-f="day">${Array.from({ length: 31 }, (_, i) => option(String(i + 1), i === 30 ? '毎月末日' : `毎月${i + 1}日`, String(f.day)))}</select>`);
  const which = (f, list, l) => { const cur = asset(f.assetId), all = cur && !list.some((a) => a.id === cur.id) ? [cur, ...list] : list; return field(l, f.id ? h`<span>${cur ? label(cur) : ''}</span>` : h`<select data-f="assetId" data-redraw>${all.map((a) => option(a.id, label(a), f.assetId))}</select>`); };
  // 動きの対象になる株の、売る前や時価に直す前の額
  const before = (f) => { if (f.assetId === 'new') return { left: num(f.dueAmount) || 0 }; const l = { start: S.start(), assets: S.assets(), moves: S.moves().filter((m) => m.id !== f.id), txs: S.txs().filter((t) => t.due), incomes: [] }, s = M.run(l, L.isDate(f.date) && f.date >= S.start().date ? f.date : today()); return s.items.get(f.assetId); };
  const sellPart = (f) => { const b = before(f) || { cost: 0, book: 0 }, q = f.part === 'some' ? Math.min(1, n0(f.sold) / (n0(f.held) || 1)) : 1; return { cost: b.cost * q, book: Math.round(b.book * q), all: b }; };
  // 税金の欄は、手で直すまで自動で計算する
  function autoTax(f) {
    if (f.expr !== undefined) f.amount = f.expr;
    if (f.taxSet || f.kind !== 'mv' || f.mt !== 'sell') return;
    f.tax = M.taxOn(asset(f.assetId)?.acct, n0(f.amount) - sellPart(f).cost, rate()).toLocaleString('ja-JP');
    const el = document.querySelector('#sheet [data-f=tax]'); if (el) el.value = f.tax;
  }
  // 以前の「源泉徴収票と照らし合わせる」で、差としてまとめて足した給与
  const slipPays = () => S.incomes().filter((t) => /^slip-\d{4}$/.test(t.id)).sort((a, b) => (a.date < b.date ? -1 : 1));
  // その月の「税金・社会保険料」の支出のうち、まだどの給与にも結び付いていないもの
  function recorded(ym) {
    const used = new Set(S.incomes().flatMap((t) => t.links || []));
    return S.txs().filter((t) => t.categoryId === 'k16' && t.date.startsWith(ym) && t.amount && !t.excluded && !t.incomeId && !used.has(t.id));
  }
  // 入力に合わせて変わる、計算の結果
  function live(f) {
    if (f.kind === 'values') {
      const n = f.rows.filter((r) => valueOf(r)).length, a = stockGains(S.moves()), b = stockGains(drafted(f)), ys = [...new Set([...a.keys(), ...b.keys()])].filter((y) => (a.get(y) || 0) !== (b.get(y) || 0)).sort();
      return h`${total(`${f.year}年末の時価による損益`, signed(sum(f.rows.map((r) => valueOf(r)?.gain || 0))), `${f.rows.length}件のうち${n}件を入力`)}${ys.length ? h`<h2 style="margin:14px 0 4px">保存すると変わる、株式の損益</h2><div class="rows" id="changes">${ys.map((y) => line(`${y}年`, signed(b.get(y) || 0), `今は ${signed(a.get(y) || 0)}`))}</div>` : ''}`;
    }
    if (f.kind !== 'mv') return '';
    if (f.expr !== undefined) f.amount = f.expr;
    if (f.mt === 'pay') {
      const p = payPlan(f), n = p.rows.length, bad = payError(p), short = p.rows.filter((x) => x.off < x.left); if (!n) return h`<p class="sub">どの未払いの分かを選んでください。</p>`;
      if (num(f.expr) === null) return total('選んだ分の残り', yen(p.left), `${n}件`);
      return h`${total('選んだ分の残り', yen(p.left), `${n}件`)}${bad ? h`<p class="sub late">${bad}</p>` : h`${total('手数料・加算額', yen(p.fee), p.fee ? `払った日の実支出（${catName(p.tags)}）になります` : '')}${total('払ったあとの残り', yen(p.rest))}${short.length ? h`<p class="sub late">払った額が、選んだ分の残りより少なくなっています。${n > 1 && !f.manual ? '古い分から順に充て、' : ''}残りは未払いのまま残します。</p>${short.map((x) => line(x.name, yen(x.off), `${x.off ? '' : 'この支払いには含めません。'}残り ${yen(x.left - x.off)}`, 'flat'))}` : ''}`}`;
    }
    if (f.mt === 'back') { const left = before(f)?.left || 0, v = num(f.amount); if (v === null) return ''; if (f.part === 'some') return total('残り', yen(Math.max(0, left - v))); const d = v - left; return total(d < 0 ? '損失' : '利息', signed(d), '戻ってきた額 − 預けた額の残り'); }
    if (f.mt === 'sell') { if (num(f.amount) === null) return ''; const p = sellPart(f), net = n0(f.amount) - n0(f.tax), d = net - p.book; return total(d < 0 ? '損失' : '利益', signed(d), `手取り ${yen(net)} − 帳簿の額 ${yen(p.book)}`); }
    if (f.mt === 'repay') { const left = before(f)?.left || 0, v = num(f.amount); if (v === null) return ''; const rest = num(f.left) ?? Math.max(0, left - v), d = left - v - rest; return h`${total('返したあとの残り', yen(rest))}${d > 0 ? h`<p class="sub" style="text-align:right">減った利息など ${signed(d)}</p>` : ''}`; }
    if (f.mt === 'buy' && f.opening) { const c = num(f.amount), p = num(f.price); if (c === null || !f.acct || p === null) return ''; const tax = M.taxOn(f.acct, p - c, rate()); return total('資産に載せる額', yen(p - tax), `見込みの税金 ${yen(tax)}を引いた額`); }
    return '';
  }
  // 1株（1口、1万口）の値段で入れたときは、数を掛けて評価額にする。小数も使える
  const dec = (v) => { const t = String(v ?? '').normalize('NFKC').replace(/[,\s¥円]/g, ''); return /^\d+(\.\d+)?$/.test(t) ? Number(t) : null; };
  const priceOf = (r) => { if (!r.per) return num(r.price); const u = dec(r.unit), n = dec(r.qty); return u === null || n === null ? null : Math.round((u * n) / Number(r.per)); };
  const valueSig = (r) => JSON.stringify([priceOf(r), r.per, r.per ? [dec(r.unit), dec(r.qty)] : 0]);
  const valueData = (r) => ({ type: 'value', assetId: r.id, amount: priceOf(r), rate: r.rate ?? rate(), date: `${r.year}-12-31`, createdAt: Date.parse(`${r.year + 1}-01-02T00:00:00Z`), ...(r.per && { per: r.per, unit: dec(r.unit), qty: dec(r.qty) }) }); // 12月31日の、ほかの記録より後に計算する
  const edited = (f) => Object.values(f.all).flat().filter((r) => valueSig(r) !== r.sig);
  // 入力中の時価も入れた、動きの一覧
  const drafted = (f) => { const list = edited(f), ids = new Set(list.map((r) => M.valueId(r.id, r.year))); return [...S.moves().filter((m) => !ids.has(m.id)), ...list.filter((r) => priceOf(r) !== null).map((r) => ({ id: M.valueId(r.id, r.year), ...valueData(r) }))]; };
  const stocksOnly = (moves) => { const own = S.assets().filter((a) => a.type === 'stock'), ids = new Set(own.map((a) => a.id)); return { start: S.start(), assets: own, moves: moves.filter((m) => ids.has(m.assetId)) }; };
  // 年ごとの、株式の損益（時価への修正と、売った分）
  const stockGains = (moves) => { const by = new Map(); for (const e of M.run(stocksOnly(moves), FAR).log) if (e.gain) { const y = e.date.slice(0, 4); by.set(y, (by.get(y) || 0) + e.gain); } return by; };
  const valueOf = (r) => { const v = priceOf(r); if (v === null) return null; const tax = M.taxOn(r.acct, v - r.cost, r.rate ?? rate()); return { tax, book: v - tax, gain: v - tax - r.book }; };
  const valueText = (r) => { const v = valueOf(r); return v ? h`${tri([...(r.per ? [['評価額の合計', yen(priceOf(r))]] : []), ['見込みの税金', yen(v.tax ? -v.tax : 0)], ['資産に載せる額', yen(v.book)], [`${r.year}年の損益（${yen(r.book)}から）`, signed(v.gain)]])}` : ''; };
  const tri = (rows) => rows.map(([l, v], i) => h`<p class="tri ${rows.length > 1 && i === rows.length - 1 ? 'last' : ''}"><span>${l}</span><span class="num">${v}</span></p>`);
  const none = (t, v, l) => h`<p style="margin:20px 0 12px">${t}</p><button class="btn" data-a="mv" data-v="${v}">${l}</button>`;
  // 毎月の返済を自動で記録する借金の、その月の分。手で入れたときは同じIDに上書きし、二重にしない
  const monthly = (f) => { const a = asset(f.assetId), id = a && L.isDate(f.date) && M.payId(a, f.date.slice(0, 7)), t = id && S.record(id); return t && !t.deleted ? t.data : null; };
  const debtList = (f) => open('debt').filter((a) => !f.loan || a.loan);
  const debtPick = (f) => (!f.id && debtList(f).length ? field('どの借金', h`<select data-f="to" data-redraw>${option('', '新しく借りた', f.to || '')}${debtList(f).map((a) => option(a.id, `${label(a)}に追加`, f.to || ''))}</select>`) : '');
  // その資産・借金の、これまでの動き。押すと1件ずつ直せる
  const past = (f) => { const list = f.id && asset(f.id) ? entries().filter((e) => e.assetId === f.id) : []; return list.length ? h`<h2 style="margin:18px 0 6px">これまでの記録</h2><div class="rows">${list.map((e) => entryRow(e, true))}</div>` : ''; };
  const borrowForm = (f) => (f.to ? h`${debtPick(f)}${note('同じ借金の残りと、預金・現金が増えます。奨学金のように、何回かに分けて受け取る借入に使います。')}` : h`${debtPick(f)}${field('借入元', h`<input data-f="lender" value="${f.lender || ''}" placeholder="例: みほん銀行" autocomplete="off">`)}${field('名前', h`<input data-f="name" value="${f.name || ''}" placeholder="任意。例: 引っ越しのローン" autocomplete="off">`)}${f.got === undefined ? '' : money(f, 'interest', '利息の合計', '任意。残りに足し、同じ額を支出に記録します')}${money(f, 'monthly', '毎月の返済額', '任意。入れると、毎月の返済を自動で記録します')}${dayField(f)}${f.id && !f.planned ? field('返済の記録を始める日', h`<input type="date" data-f="start" value="${f.start || ''}">`) : ''}
      ${note(f.opening ? '前からある借金として登録したものです。登録したときの預金・現金と収支は変わっていません。' : f.got !== undefined ? '金額は、通帳に入金された額です。預金・現金は、この額だけ増えます。' : '金額は、利息も含めてこれから払う合計です。預金・現金と借金が同じ額だけ増え、収支では、給与などの実収入とは分けて、「借入」として出します。')}${f.id ? note(f.planned ? '毎月の返済額や返済日を変えると、これからの返済に反映します。' : '毎月の返済額を入れると、「返済の記録を始める日」からの返済を自動で記録します。空なら明日からです。すでに支出に記録した返済があるときは、その後の日にしてください。') : ''}${past(f)}`);
  const mv = {
    value: (f) => h`${field('どれ', h`<span>${label(asset(f.assetId))}</span>`)}${money(f, 'amount', `${ymd(f.date)}の額`)}${note('その日の額です。前の額との差を、利息や値動きとして損益に入れます。預金・現金は動きません。')}`,
    refund: (f) => h`${field('メモ', memoInput(f.memo || ''))}${note('以前の画面で入れた記録です。今は、立替払いも戻った分も、収支や預金・現金に数えません。いらなければ削除してください。')}`,
    borrow: (f) => h`${!f.id && f.loan ? catPicker({ ...f, kind: 'income' }) : f.id ? h`<div class="field marks"><span>カテゴリ</span><div class="chips" role="group" aria-label="借入のカテゴリ">${[['1', loanName()], ['', 'ほかの借入']].map(([v, l]) => h`<button data-a="mv-set" data-k="loan" data-v="${v}" aria-pressed="${String((f.loan || '') === v)}">${l}</button>`)}</div></div>` : ''}${borrowForm(f)}${!f.id && f.loan ? note('貸与型は、あとで返すお金です。実収入には数えず、借金として「資産」に残します。返したときは、「支出」の区分「借金の返済」で記録します。') : ''}`,
    more: (f) => h`${field('どの借金', h`<span>${label(asset(f.assetId))}</span>`)}${money(f, 'amount', '追加で借りた額')}${dateField(f)}${note('同じ借金の残りと、預金・現金が増えます。奨学金のように、何回かに分けて受け取る借入に使います。')}`,
    repay(f) {
      if (!open('debt').length && !f.id) return none('登録した借金がありません。借りたときに「収入」の「借入」で記録すると、ここで返済を選べます。', 'borrow', '借入を入力');
      const a = asset(f.assetId), auto = !!a?.monthly && !f.id, was = auto && !f.part && monthly(f);
      return h`${which(f, open('debt'), 'どの借金')}${auto ? pick(f, 'part', [['', '毎月の返済'], ['extra', '繰り上げ返済']]) : ''}${was?.auto ? note(`${md(was.date)}に自動で記録した${yen(was.amount)}を、この金額と日付に置き換えます。`) : auto && !f.part ? note('この月の自動の返済の代わりに記録します。二重にはなりません。') : ''}
        ${!auto || f.part ? money(f, 'left', '返したあとの残り', '任意。利息が減って、残りの合計が変わったときだけ') : ''}${out(f)}${note('預金・現金と借金の残りが減ります。収支では、実支出とは分けて、「返済」として出します。購入のときに支出へ入れた利息も含む額なので、利息を別に記録する必要はありません。')}`;
    },
    pay(f) {
      const swap = swapOf(f), dues = duesOf(f);
      if (!dues.length && !f.id && !swap) return h`<p style="margin:20px 0 12px">未払いの記録がまだありません。先に、払っていなかった支出を、支払い状況「未払い」で記録すると、ここで選べます。</p><button class="btn" data-a="split" data-v="due">「未払い」を入力</button>`;
      const p = payPlan(f, dues), base = dueBase(f), kinds = [...new Map(p.rows.map((x) => [leafOf(x.tags), x])).entries()], months = [...new Set(p.rows.filter((x) => L.isDate(x.date)).map((x) => mlabel(x.date.slice(0, 7))))];
      const share = (x) => (f.manual ? money(f, `to:${x.id}`, `「${x.name}」に充てる額`, '', x.set === null ? '古い順' : '') : '');
      const row = (a) => h`<label class="row"><input type="checkbox" data-due="${a.id}" ${f.sel.has(a.id) && 'checked'}><span class="mid"><span class="t wrap">${a.name}</span><span class="s wrap">${ymd(a.date)}・${catName(a.tags)}${a.date > f.date ? h`<br><span class="late">払った日より後の未払いです</span>` : ''}</span></span><span class="amt num">${yen(a.left)}</span></label>`;
      return h`<h2 class="dues-h stay">どの分<small class="num">${p.rows.length ? `${p.rows.length}件を選択中　残りの合計 ${yen(p.left)}` : 'まとめて払ったときは、いくつでも選べます'}</small></h2>
        ${dues.length > 1 ? h`<button class="btn" data-a="due-fit">払った額まで、古い順に選ぶ</button>` : ''}
        ${dueGroups(f, dues).map((g) => h`${g.list.length > 1 ? h`<div class="due-g"><b>${g.name}</b><small>${g.list.length}件 ${yen(sum(g.list.map((a) => a.left)))}</small><button data-a="due-all" data-ids="${g.list.map((a) => a.id).join(' ')}">${g.list.every((a) => f.sel.has(a.id)) ? 'すべて外す' : 'すべて選ぶ'}</button></div>` : ''}<div class="rows">${g.list.map(row)}</div>`)}
        ${f.news.map((k) => h`<div class="due-new"><div class="due-g"><b>ここで作る未払い</b><button data-a="due-cut" data-k="${k}">やめる</button></div>${money(f, `amt:${k}`, '元の額', '手数料や加算額を除いた、本来払う額')}${dateField(f, `day:${k}`, '未払いになった日')}</div>`)}
        ${base ? h`<button class="btn" style="margin-top:12px" data-a="due-new">＋ 記録がない未払いを${f.news.length ? 'もう1件' : 'ここで'}作る</button>` : ''}${f.news.length ? note(`納付期限など、本来払うはずだった日を入れます。その日の実支出として、${swap ? '開いた支出' : f.id ? '元の支出' : '選んだ未払い'}と同じカテゴリ（${catName(base?.tags || [])}）で「未払い」を記録し、この支払いと結び付けます。`) : ''}
        ${months.length ? note(`実支出には、未払いを記録した${months.length > 1 ? 'それぞれの月' : months[0]}に数えています。今回は預金・現金だけが減ります（手数料があれば、その分は今回の実支出になります）。`) : ''}
        ${out(f)}${f.manual ? h`<h2 class="dues-h">内訳<small>空の欄には、残りを古い順に充てます</small></h2>${p.rows.map(share)}${money(f, 'fee', '手数料・加算額', '空なら、余った額を手数料にします')}` : ''}
        ${p.rows.length ? h`<button class="btn" style="margin-top:12px" data-a="mv-set" data-k="manual" data-v="${f.manual ? '' : '1'}">${f.manual ? '内訳を自動に戻す' : '内訳を自分で決める'}</button>` : ''}
        ${kinds.length > 1 ? h`${field('手数料のカテゴリ', h`<select data-f="feeFrom" data-redraw>${option('', p.old ? '今の記録のまま' : '自動（いちばん多く払った分）', f.feeFrom)}${kinds.map(([k, x]) => option(k, catName(x.tags), f.feeFrom))}</select>`)}${note('選んだ分のカテゴリが分かれているので、手数料をどれに入れるかを選べます。')}` : ''}
        ${note('金額には、手数料や加算額も含めて、1回で実際に払った額を入れます。選んだ分の残りを超えた額を、手数料として分けます。')}`;
    },
    waive: (f) => h`${which(f, open('due'), 'どの分')}${line('払わないことにする額', yen(f.id ? num(f.amount) : before(f)?.left || 0), '', 'flat')}${dateField(f)}${note('追納の期限が過ぎたときなどに使います。負債から外し、実収支ではその分を戻します。預金・現金は変わりません。')}`,
    lend: (f) => h`${field('種類', h`<select data-f="form">${FORMS.map((v) => option(v, v, f.form))}</select>`)}${field('名前', h`<input data-f="name" value="${f.name || ''}" placeholder="例: みほん銀行の定期預金" autocomplete="off">`)}${dateField(f, 'due', '戻る予定日')}${note(f.opening ? '登録しても、預金・現金と収支は変わりません。' : '預金・現金から移します。収支では、実支出とは分けて、「預け入れ」として出します。')}${note('戻る予定日は任意です。入れると、ホームの「これからの予定」に出します。')}${past(f)}`,
    back: (f) => (open('deposit').length || f.id ? h`${which(f, open('deposit'), 'どれ')}${pick(f, 'part', [['', '全部引き出した'], ['some', '一部だけ']])}${line('預けた額の残り', yen(before(f)?.left || 0), '', 'flat')}${out(f)}${note('金額には、税金を引いた後の、受け取った額を入れます。')}${note(f.part ? '一部だけのときは、残りを減らすだけです。利息や損失は、全部戻ったときに計算します。' : '預けた額との差は、「利息」として実収入に入れます。預けた額より少ないときは損失になります。')}` : none('預けているお金がありません。', 'lend', '預け入れを入力')),
    buy: (f) => h`${f.id && !f.opening ? field('銘柄', h`<span>${label(asset(f.assetId))}</span>`) : h`${field('銘柄', h`<input data-f="name" value="${f.name || ''}" list="stocks" placeholder="銘柄や商品の名前" autocomplete="off"><datalist id="stocks">${[...new Set(S.assets().filter((a) => a.type === 'stock').map((a) => a.name))].map((v) => h`<option value="${v}">`)}</datalist>`)}<p class="sub" style="margin-top:12px">口座の種類（必須。税金の見込みに使います）</p>${pick(f, 'acct', Object.entries(ACCT))}`}${f.opening ? money(f, 'price', '昨年末の時価', '任意。今年買ったものや、分からないときは空のまま') : ''}${out(f)}${f.opening ? '' : note('金額は、手数料も含めて払った額です。')}${note(f.opening ? '年末の時価を入れるまでは、この額を資産に載せます。登録しても、預金・現金と収支は変わりません。' : '同じ銘柄と口座をすでに持っていれば、買い足しになります。収入にも支出にも入りません。')}${f.acct === 'tokutei' ? note(`年末の時価から、利益の${rate()}%を見込みの税金として引きます。`) : f.acct === 'nisa' ? note('NISAは利益に税金がかからないので、見込みの税金は引きません。') : ''}${f.opening ? h`${toValues(f.id)}${past(f)}` : ''}`,
    sell: (f) => (open('stock').length || f.id ? h`${which(f, open('stock'), '銘柄')}${pick(f, 'part', [['', '全部'], ['some', '一部だけ']])}${line('帳簿の額', yen(before(f)?.book || 0), '前の年末に資産へ載せた額か、買った額', 'flat')}${f.part ? h`${money(f, 'held', '持っていた数')}${money(f, 'sold', '売った数')}` : ''}${money(f, 'tax', '引かれた税金', asset(f.assetId)?.acct === 'nisa' ? 'NISAは0円' : '税率から自動で計算。実際の額に直せます')}${out(f)}${note(`金額は、手数料を引いた額です。差額だけを、売った日の利益か損失に入れます。${f.part ? '帳簿の額と買った額は、売った数の割合で分けます。' : ''}`)}` : none('持っている株式や投資信託がありません。', 'buy', '株式の購入を入力')),
  };
  const mvTitle = (f) => (swapOf(f) ? '支出を編集' : f.id ? `${f.opening ? '前からあるもの' : { borrow: '借金', more: '追加の借入', repay: '返済', pay: '支払い', waive: '払わないことにした記録', lend: '預けた・貸したお金', back: '戻ってきた記録', buy: '買った記録', sell: '売った記録', value: 'その日の額', refund: '立替の戻り' }[f.mt]}を編集` : { borrow: '入力', more: '追加の借入を記録', repay: '入力', pay: '入力', waive: '払わないことにする', lend: '入力', back: '入力', buy: '入力', sell: '入力', refund: '入力' }[f.mt]);
  // 区分。はじめは実支出・実収入で、ほかを選ぶと、それに合わせた欄に変わる
  // 立替払いと未払いは支出の印（refund と due）、借入や返済などは資産の動き（mv）として記録する
  const SPLIT = { tx: [['real', '実支出'], ['lent', '立替払い'], ['repay', '借金の返済'], ['lend', '定期預金・債権の預け入れ'], ['buy', '株式の購入']], income: [['real', '実収入'], ['borrow', '借入'], ['back', '定期預金・債権の引き出し'], ['sell', '株式の売却']] };
  // 実支出の支払い状況。未払いも、その支払いも実支出のことなので、区分とは段を分ける
  const PAID = Object.entries(L.PAID), splitName = (v) => [...SPLIT.tx, ...PAID].find(([k]) => k === v)[1], isReal = (v) => ['real', 'due', 'pay'].includes(v);
  const sideOf = (f) => (f.kind === 'mv' ? (SPLIT.income.some(([v]) => v === f.mt) ? 'income' : 'tx') : f.kind), splitOf = (f) => (f.kind === 'mv' ? f.mt : f.refund ? 'lent' : f.flow ? 'flow' : f.due ? 'due' : 'real');
  const SPLIT_NOTE = { lent: '会社などからあとで戻る支出です。実支出の合計には入れず、戻ったときの記録もいりません。現金収支と預金・現金に含めるかは、設定で選べます。', due: `支払いの猶予など、まだ払っていない支出です。預金・現金は減らさず、「資産」の負債に残します。実支出には、この日付の月に数えます。払ったら、支払い状況の「${L.PAID.pay}」で記録します。` };
  function splitPick(f) {
    const side = sideOf(f), cur = splitOf(f), saved = f.newId || (f.id && (f.kind !== 'tx' || f.incomeId)), own = ['real', 'lent', 'due'];
    // 保存済みの支出も、返済や未払い精算などに変えられる（swapOf）。繰り返しやリマインドから開いたもの、給与に結び付いた税金、保存済みの収入は、記録の形が同じものどうしでだけ変えられる。「入れない」は、以前の画面で印を付けた記録にだけ出す
    const list = [...SPLIT[side].filter(([v]) => !saved || own.includes(v)), ...(f.flow || f.wasFlow ? [['flow', side === 'income' ? '実収入に入れない' : '実支出に入れない']] : [])];
    return list.length > 1 ? h`<div class="field marks split-pick"><span>区分</span><div class="chips" role="group" aria-label="区分">${list.map(([v, l]) => h`<button data-a="split" data-v="${v}" aria-pressed="${String(v === cur || (v === 'real' && side === 'tx' && isReal(cur)))}">${l}</button>`)}${!saved && !f.id && !swapOf(f) && valueYears().length ? h`<button data-a="values">年末の時価 ›</button>` : ''}</div></div>${side === 'tx' && isReal(cur) ? h`<div class="field marks paid-pick"><span>支払い状況</span><div class="chips" role="group" aria-label="支払い状況">${PAID.filter(([v]) => !saved || v !== 'pay').map(([v, l]) => h`<button data-a="split" data-v="${v}" aria-pressed="${String(v === cur || (v === 'paid' && cur === 'real'))}">${l}</button>`)}</div></div>` : ''}${f.kind === 'tx' && SPLIT_NOTE[cur] ? note(SPLIT_NOTE[cur]) : ''}` : '';
  }
  const INC_NOTE = { salary: '税金や社会保険料が引かれる前の、総支給額を入れます。引かれた分は「支出」に記録します。', dividend: '税金が引かれる前の額を入れます。引かれた税金は「支出」に記録します。', benefit: '税金の還付は、「支出」の「税金・社会保険料」で「還付」を選んで記録します。', interest: '普通預金の利息などを入れます。定期預金の利息は、「定期預金・債権の引き出し」を記録すると自動で分かれます。' };
  INC_NOTE.bonus = INC_NOTE.salary;
  const kindOf = (f) => L.earnKind([f.categoryId, f.genreId, f.subId].filter(Boolean));
  const sheets = {
    income(f) {
      return shell(f.id ? '収入を編集' : '入力', h`${f.id ? '' : kindSeg('income')}${amountBox(f)}${dateField(f)}${splitPick(f)}${catPicker(f)}
        ${field('支払元', h`<input data-f="payer" value="${f.payer || ''}" list="payers" placeholder="任意。例: 勤務先の名前" autocomplete="off"><datalist id="payers">${payers().map((v) => h`<option value="${v}">`)}</datalist>`)}
        ${field('名目', h`<input data-f="about" value="${f.about || ''}" list="abouts" placeholder="任意。例: 出張手当" autocomplete="off"><datalist id="abouts">${abouts().map((v) => h`<option value="${v}">`)}</datalist>`)}
        ${field('メモ', memoInput(f.memo || ''))}${INC_NOTE[kindOf(f)] ? note(INC_NOTE[kindOf(f)]) : ''}${f.est ? note(`この金額は、通帳の手取り ${yen(f.net)}から逆算したものです。給与明細で総支給額が分かったら、金額と、同じ日の所得税の支出を直してください。`) : f.given ? note(`通帳の手取り ${yen(f.net)}に対して、総額を入力したものです。所得税や年末調整の還付は、同じ日の支出にあります。`) : ''}`,
      f.pad ? padKeys() : h`<div class="sh-foot">${f.id ? h`<button class="btn danger" data-a="inc-del">削除</button>` : h`<button class="btn" data-a="submit" data-next="1">保存して続ける</button>`}<button class="btn pri" data-a="submit">保存</button></div>`);
    },
    mv(f) {
      const from = FROM[f.mt], swap = swapOf(f), can = f.id || !from || open(from).length || (swap && f.mt === 'pay'), two = f.expr !== undefined; autoTax(f);
      // 金額、日付、区分の位置は、支出や収入の入力と同じにする
      const top = two && h`${f.id || swap ? '' : kindSeg(sideOf(f))}${amountBox(f)}${dateField(f, 'date', f.opening ? '登録した日' : '日付')}${f.id ? '' : splitPick(f)}`;
      return shell(mvTitle(f), h`${top}${swap ? note(`保存すると、開いた支出を「${splitName(f.mt)}」の記録に置き換えます。${/lent|due/.test(splitOf({ ...S.record(swap).data, kind: 'tx' })) ? '' : '預金・現金は変わりません。'}`) : ''}${mv[f.mt](f)}${f.id && S.record(f.id)?.data.was ? h`<button class="btn" style="margin-top:14px" data-a="mv-back">ふつうの支出に戻す</button>` : ''}`, f.pad ? padKeys() : can ? foot(f) : '', can ? '保存' : '');
    },
    values(f) {
      const filled = f.rows.filter((r) => valueOf(r)).length, box = (r, i, k, l) => h`<label class="field money"><span>${l}</span><input data-v="${i}" data-p="${k}" value="${r[k]}" inputmode="decimal" autocomplete="off" aria-label="${r.name}の${l}"></label>`;
      const row = (r, i) => h`<div class="val"><p class="vh"><b>${r.name}</b><small>買った額 ${yen(r.cost)}${r.last ? `・${r.last.year}年末の時価 ${yen(r.last.price)}` : ''}</small></p>
        <div class="seg sm" role="group" aria-label="${r.name}の入れ方">${[['', '評価額の合計'], ['1', '1株・1口の値段'], ['10000', '1万口の値段']].map(([v, l]) => h`<button data-a="val-per" data-i="${i}" data-v="${v}" aria-pressed="${String(r.per === v)}">${l}</button>`)}</div>
        ${r.per ? h`${box(r, i, 'unit', r.per === '1' ? '1株・1口の値段' : '1万口の値段（基準価額）')}${box(r, i, 'qty', '持っている数（株・口）')}` : box(r, i, 'price', '評価額の合計')}<div class="vt">${valueText(r)}</div></div>`;
      return shell('年末の時価', h`${field('年', h`<select data-f="year" data-redraw>${f.years.map((y) => { const n = S.held(y).filter((i) => asset(i.id)), k = n.filter((i) => S.record(M.valueId(i.id, y)) && !S.record(M.valueId(i.id, y)).deleted).length; return option(String(y), `${y}年末（${k === n.length ? '入力済み' : k ? `${n.length}件のうち${k}件入力済み` : '未入力'}）`, String(f.year)); })}</select>`)}
        <p class="sub" style="margin:10px 0">${f.year}年12月31日に持っていたものです。証券会社の書類を見て入れます。一部だけ入れて保存し、残りはあとから続けられます。空にすると、その年の時価を取り消します。</p>
        ${Object.entries(ACCT).map(([k, l]) => { const list = f.rows.map((r, i) => [r, i]).filter(([r]) => r.acct === k); return list.length ? h`<h2 class="vacct">${l}</h2><div class="vals">${list.map(([r, i]) => row(r, i))}</div>` : ''; })}${out(f)}${note('別の銘柄の損失と相殺して税金が減る分は計算に入れないので、見込みの税金は多めに出ることがあります。')}`, h`<div class="sh-foot"><button class="btn pri" data-a="submit">保存</button></div>`, '');
    },
    rate(f) { return shell('見込みの税率', h`${money(f, 'rate', '税率（%）')}${note('上場株式や投資信託の利益と配当にかかる税率です。2027年の時点では、所得税など15.315%と住民税5%の、合計20.315%です。変えると、これから入れる時価や配当の計算に使います。')}`, h`<div class="sh-foot"><button class="btn" data-a="rate-reset">20.315%に戻す</button><button class="btn pri" data-a="submit">保存</button></div>`, ''); },
    // 支出に入っている奨学金の返済を選んで、借金の返済に移す画面
    'loan-pays'(f) {
      const debts = S.assets().filter((a) => a.type === 'debt' && a.loan), p = loanMoves(f), total = sum(p.list.map((t) => t.amount)), bad = new Set(p.over.map((r) => r.id)), years = L.groupSum(p.list, (t) => t.date.slice(0, 4)).sort((a, b) => (a.key < b.key ? -1 : 1));
      return shell('奨学金の返済を選ぶ', h`<p class="sub" style="margin:4px 0 12px">支出から、借金の返済に移します。確かに返済と分かるものには、はじめからチェックを付けています。</p>
        ${debts.length > 1 ? field('どの奨学金', h`<select data-f="to" data-redraw>${debts.map((a) => option(a.id, label(a), f.to))}</select>`) : line('どの奨学金', label(debts[0]))}
        <div class="rows">${f.list.map((t) => h`<label class="row"><input type="checkbox" data-loan="${t.id}" ${f.sel.has(t.id) && 'checked'}><span class="mid"><span class="t wrap">${[t.place, t.item].filter(Boolean).join('・') || S.node(t.subId || t.genreId || t.categoryId)?.name || '支出'}</span><span class="s wrap">${ymd(t.date)}・${[t.categoryId, t.genreId, t.subId].map((id) => id && S.node(id)?.name).filter(Boolean).join(' › ')}${t.memo ? `・${t.memo}` : ''}</span>${t.same ? h`<span class="s wrap late">同じ月に、同じ額の返済がもうあります</span>` : ''}${bad.has(`repay-${t.id}`) ? h`<span class="s wrap late">借りた日より前か、借金の残りより多いので、移せません</span>` : ''}</span><span class="amt num">${yen(t.amount)}</span></label>`)}</div>
        <h2 style="margin:18px 0 6px">移したあと</h2><div class="rows">${line('過去の実支出', signed(-total), years.length ? years.map((y) => `${y.key}年 ${signed(-y.sum)}`).join('、') : '変わりません')}${line('借金の残り（今日）', yen(p.left), `今は ${yen(item(f.to)?.left || 0)}`)}${line('預金・現金', '変わりません')}</div>`,
      h`<div class="sh-foot"><button class="btn" data-a="loan-keep">すべて支出のまま</button><button class="btn pri" data-a="submit" ${(!p.list.length || p.over.length) && 'disabled'}>${p.list.length}件を返済に移す</button></div>`, '');
    },
    // 資産の内訳を見る画面
    detail(f) { return shell(...details[f.of](f), '', ''); },
  };
  // 銘柄の画面から、年末の時価へ進むボタン
  const toValues = (id) => { const y = valueYears().find((n) => S.held(n).some((i) => i.id === id)); return y ? h`<button class="btn" style="margin-top:14px" data-a="values" data-y="${y}">年末の時価を入れる・直す</button>` : ''; };
  const bigNum = (l, v) => h`<p class="sub" style="margin-top:10px">${l}</p><p class="num" style="font-size:1.9rem;font-weight:700">${yen(v)}</p>`;
  const btns = (...b) => h`<div class="btns" style="margin-top:18px">${b}</div>`;
  const MOVED = { income: '収入', tx: '支出', debt: '借入', deposit: '定期預金などの預け入れ', more: '追加の借入', repay: '返済', pay: L.PAID.pay, back: '定期預金などの引き出し', buy: '株を買った', sell: '株を売った', set: '実際の額に合わせた分' };
  const details = {
    cash() {
      const st = S.start(), first = `${today().slice(0, 7)}-01`, prev = S.money(L.addDays(first, -1)), s = now(), by = new Map();
      for (const e of s.log) if (e.date >= first && e.cash) { const k = e.kind === 'open' ? e.r.type : e.kind; by.set(k, (by.get(k) || 0) + e.cash); }
      return ['預金・現金', h`${bigNum('今の額', s.cash)}<h2 style="margin:18px 0 6px">${Number(first.slice(5, 7))}月の動き</h2><div class="rows">${line(prev.started ? `${Number(L.addDays(first, -1).slice(5, 7))}月末` : `${ymd(st.date)}の始まり`, yen(prev.started ? prev.cash : st.cash))}${Object.keys(MOVED).filter((k) => by.has(k)).map((k) => line(MOVED[k], signed(by.get(k)), k === 'tx' ? (lentIn() ? '立替払いも含む' : '立替払いは除く') : ''))}</div>${note(`${ymd(st.date)}の0円から、すべての記録で計算しています。カードで払った分は、使った日に引いています。そのため、まだ引き落とされていない分だけ、通帳の残高より少なく見えます。`)}${folded('以前の画面で入れた記録', entries().filter((e) => ['set', 'refund'].includes(e.type)).map((e) => entryRow(e, true)))}`];
    },
    deposits() { const list = open('deposit'); return ['定期預金・債権', h`${bigNum('合計（預けた額の残り）', now().deposit)}<div class="rows" style="margin-top:8px">${list.map((a) => h`<button class="row" data-a="asset-edit" data-id="${a.id}"><span class="mid"><span class="t">${a.name}</span><span class="s wrap">${a.form}${a.due ? `・戻る予定 ${ymd(a.due)}` : ''}</span></span><span class="amt num">${yen(item(a.id).left)}</span></button>`)}</div>${folded('全部戻ったもの', S.assets().filter((a) => a.type === 'deposit' && a.date <= today() && !(item(a.id)?.left > 0)).map((a) => doneRow(a, 'asset-edit', `${a.form}・${ymd(a.date)}に${yen(a.amount)}`)))}${note('預け入れと引き出しは、「入力」の「区分」から記録します。')}`]; },
    stocks() {
      const list = open('stock');
      return ['株式・投資信託', h`${bigNum('資産に載せている額', now().stock)}<div class="rows" style="margin-top:8px">${list.map((a) => { const i = item(a.id); return h`<button class="row stock" data-a="asset-edit" data-id="${a.id}"><span class="top"><b>${a.name}</b><span class="tagx">${ACCT[a.acct]}</span></span><span class="s">買った額 ${yen(i.cost)}</span>${i.price ? tri([[`${i.valued.endsWith('-12-31') ? `${i.valued.slice(0, 4)}年末` : ymd(i.valued)}の時価`, yen(i.price)], ['見込みの税金', yen(i.tax ? -i.tax : 0)], [i.book === i.price - i.tax ? '差し引いた額' : '差し引いた額（その後の買い足しも含む）', yen(i.book)]]) : tri([['いま載せている額', yen(i.book)]])}</button>`; })}</div>${folded('全部売ったもの', S.assets().filter((a) => a.type === 'stock' && !list.includes(a)).map((a) => doneRow(a, 'asset-edit', '')))}<div class="sumline" style="margin-top:14px"><span>見込みの税率</span><b class="num">${rate()}%</b><button class="btn sm" data-a="rate">変える</button></div>${note('銘柄を押すと、これまでの記録と年末の時価を直せます。購入、売却、年末の時価は「入力」から記録します。')}${note('買った年の年末までは、買った額のままです。年末の時価は翌年の2月から入れられます。12月31日にさかのぼって時価へ直し、差をその年の損益に入れます。')}`];
    },
    due(f) {
      const a = asset(f.id), left = item(f.id)?.left || 0, list = duePays(f.id).sort((q, r) => (q.date < r.date ? 1 : -1));
      return [a.name, h`${bigNum('まだ払っていない額', left)}<div class="rows" style="margin-top:8px">${line('元の支出', yen(a.amount), ymd(a.date))}</div>${btns(left ? h`<button class="btn" data-a="mv" data-v="waive" data-id="${a.id}">払わないことにした</button>` : '', h`<button class="btn" data-a="due-edit" data-id="${a.id}">元の支出を直す</button>`)}${left ? note(`払ったときは、「入力」の支払い状況「${L.PAID.pay}」で記録します。`) : ''}${list.length ? h`<h2 style="margin:20px 0 6px">これまでの記録</h2><div class="rows">${list.map((m) => h`<button class="row" data-a="move-edit" data-id="${m.id}"><span class="mid"><span class="t">${ymd(m.date)}</span><span class="s">${m.type === 'waive' ? '払わないことにした' : '払った（手数料を除く）'}</span></span><span class="amt num">${yen(m.amount)}</span></button>`)}</div>` : ''}`];
    },
    debt(f) {
      const a = asset(f.id), left = item(f.id)?.left || 0, p = M.nextPayment(a, left, today()), list = S.moves().filter((m) => m.assetId === a.id).sort((q, r) => (q.date < r.date ? 1 : -1)).slice(0, 12), more = S.moves().filter((m) => m.assetId === a.id && m.type === 'more'), all = a.amount + sum(more.map((m) => m.amount)), done = all ? Math.min(1, Math.max(0, 1 - left / all)) : 1;
      return [a.name, h`${bigNum('残り（これから払う合計）', left)}<i class="prog" style="--p:${done * 100}%"></i><p class="sub">${p ? `このまま返すと、あと${p.times}回、${mlabel(p.last)}に終わる見込みです。` : left ? '毎月の返済額が入っていないので、返したときに記録します。' : '返し終わりました。'}</p><div class="rows" style="margin-top:8px">${a.lender ? line('借入元', a.lender) : ''}${line(a.opening ? '登録したときの残り' : '借りた額', yen(all - (a.got !== undefined ? a.amount - a.got : 0)), more.length ? `${ymd(a.date)}から${more.length + 1}回` : ymd(a.date))}${a.got !== undefined && a.amount > a.got ? line('利息の合計', yen(a.amount - a.got)) : ''}${a.monthly ? line('毎月の返済', yen(a.monthly), `毎月${dayName(a.day)}`) : ''}</div>${btns(h`<button class="btn" data-a="asset-edit" data-id="${a.id}">内容を直す</button>`)}${list.length ? h`<h2 style="margin:20px 0 6px">最近の記録</h2><div class="rows">${list.map((m) => h`<button class="row" data-a="move-edit" data-id="${m.id}"><span class="mid"><span class="t">${ymd(m.date)}</span><span class="s">${m.type === 'more' ? '追加で借りた' : m.auto ? '返済（自動で記録）' : '返済'}</span></span><span class="amt num">${yen(m.amount)}</span></button>`)}</div>` : ''}`];
    },
  };

  // ---------- 保存 ----------
  const put = (list) => S.put(list);
  const stop = (t) => { toast(t); return false; };
  const okDate = (d, a) => { const st = S.start(); if (!L.isDate(d)) return stop('日付を入力してください'); if (d < st.date) return stop(`${ymd(st.date)}より前の日付は入れられません`); if (a && d < a.date) return stop(`登録した${ymd(a.date)}より前の日付です`); return true; };
  const okMoney = (v, name = '金額', zero) => { const n = num(v); if (n === null) return stop(v ? `${name}を読み取れません` : `${name}を入力してください`); if (n < 0 || (!n && !zero)) return stop(`${name}を確かめてください`); return true; };
  const dedId = (id, k) => `ded-${id}-${k}`;

  async function saveMv(f) {
    if (f.expr !== undefined) f.amount = f.expr;
    if (f.mt === 'waive' && !f.id) f.amount = String(before(f)?.left || 0);
    const swap = swapOf(f), orig = swap && S.record(swap).data, made = [];
    let id = f.id || (swap ? `${f.mt === 'repay' ? 'repay' : `swap-${f.mt}`}-${swap}` : S.uid());
    // 支出を置き換えるときは、元の支出の内容を was に残し、元の支出の削除と一緒に保存する
    const put = async (rows) => {
      if (!swap) return S.put(rows);
      const memo = [orig.place, orig.item, f.memo ?? orig.memo].filter(Boolean).join('・'), list = [...made, ...rows.map((r) => (r.id === id ? { ...r, data: { ...r.data, was: orig, ...(memo && { memo }) } } : r)), { id: swap, kind: 'tx', data: orig, deleted: true }];
      const olds = list.filter((r) => S.live(r.id)).map((r) => ({ id: r.id, kind: S.record(r.id).kind, data: S.record(r.id).data })), news = list.filter((r) => !olds.some((o) => o.id === r.id)).map((r) => r.id);
      await S.put(list); f.undo = () => S.put([...olds, ...news.map((n) => ({ ...S.record(n), updatedAt: undefined, deleted: true }))]);
    };
    const createdAt = f.createdAt || orig?.createdAt || Date.now(), old = f.id && asset(f.id), name = (f.name || '').trim() || (f.mt === 'borrow' ? (f.lender || '').trim() : ''), op = !!f.opening;
    if (!okMoney(f.amount)) return false;
    if (f.mt === 'borrow' && f.to) { const to = asset(f.to); if (!okDate(f.date, to.loan ? null : to)) return false; await put([{ id, kind: 'move', data: { type: 'more', assetId: to.id, amount: num(f.amount), date: f.date, createdAt } }]); toast('保存しました'); return true; }
    const amount = num(f.amount), a = f.mt === 'pay' ? null : asset(f.assetId);
    if (f.mt === 'pay') {
      const old = f.id ? paysOf(S.moves().find((m) => m.id === f.id)) : [], was = old.map((m) => m.was).find(Boolean), memo = old.map((m) => m.memo).find(Boolean), base = dueBase(f), key = old.length ? (S.live(payKey(old[0])) && !old.some((m) => m.id === payKey(old[0])) ? old[0].id : payKey(old[0])) : id;
      if (!f.sel.size && !f.news.length) return stop('どの未払いの分かを選んでください');
      for (const k of f.news) { if (!okMoney(f[`amt:${k}`], 'ここで作る未払いの、元の額')) return false; if (!L.isDate(f[`day:${k}`])) return stop('未払いになった日を入力してください'); if (!okDate(f[`day:${k}`])) return false; }
      if (f.manual) { if (f.fee && !okMoney(f.fee, '手数料・加算額', true)) return false; for (const x of payPlan(f).rows) if (f[`to:${x.id}`] && !okMoney(f[`to:${x.id}`], `「${x.name}」に充てる額`, true)) return false; }
      const p = payPlan(f), bad = payError(p); if (bad) return stop(bad);
      for (const x of p.rows) if ((x.off || x.fresh) && !okDate(f.date, x)) return false;
      if (!p.rows.some((x) => x.off)) return stop('まだ払っていない額に充てる分がありません。手数料だけなら、ふつうの支出に記録してください');
      // 記録がない分は、もとにする支出の内容で、未払いとして作る
      const root = `due-${(swap || (was && key.replace(/^swap-pay-/, '')) || key)}`; let n = 1;
      for (const x of p.rows.filter((r) => r.fresh)) {
        while (S.live(n > 1 ? `${root}-${n}` : root)) n++; x.id = n > 1 ? `${root}-${n}` : root; n++;
        const { place = '', item: what = '', memo: text0 = '', tags, type = 'payment' } = base; made.push({ id: x.id, kind: 'tx', data: { type, place, item: what, memo: swap ? text0 : '', tags, amount: x.left, date: x.date, due: true, excluded: false, createdAt } });
      }
      const list = p.rows.filter((x) => x.off), kept = new Map(old.map((m) => [m.assetId, m.id])), free = !old.some((m) => m.id === key && list.some((x) => x.id === m.assetId));
      const rows = list.map((x, i) => ({ id: kept.get(x.id) || (free && !i ? key : `${key}-${x.id}`), kind: 'move', data: { type: 'pay', assetId: x.id, amount: x.off, date: f.date, createdAt, ...(x.off < x.left && { part: true }) } }));
      const head = rows.find((r) => r.id === key) || rows[0]; Object.assign(head.data, was && { was }, memo && { memo }); if (rows.length > 1 || head.id !== key) rows.forEach((r) => { r.data.group = key; });
      const fee = p.old, names = payNames(p.rows.filter((x) => x.off).map((x) => ({ ...x, name: x.fresh ? `${x.base || '支出'}（${mlabel(x.date.slice(0, 7))}）` : x.name, base: x.base || '支出' }))), auto = fee && fee.memo === payNames(old.map((m) => asset(m.assetId))), { id: _, ...feeData } = fee || {};
      const fees = p.fee || fee ? [{ id: `fee-${key}`, kind: 'tx', data: { ...(fee ? feeData : { type: 'payment', place: '', item: '手数料・加算額', excluded: false, createdAt }), memo: fee && !auto ? fee.memo : names, tags: p.tags, amount: p.fee || fee.amount, date: f.date }, deleted: !p.fee }] : [];
      const gone = old.filter((m) => !rows.some((r) => r.id === m.id)).map((m) => ({ ...S.record(m.id), updatedAt: undefined, deleted: true }));
      await put([...(swap ? [] : made), ...rows, ...fees, ...gone]); toast('保存しました'); return true;
    }
    if (f.mt === 'borrow' || f.mt === 'lend') {
      if (!name) return stop(f.mt === 'borrow' ? '借入元を入力してください' : '名前を入力してください');
      if (!okDate(f.date)) return false;
      const base = { name, amount, date: f.date, createdAt, ...(op && { opening: true }) };
      if (f.mt === 'lend') { if (f.due && !L.isDate(f.due)) return stop('戻る予定日を確かめてください'); await put([{ id, kind: 'asset', data: { type: 'deposit', ...base, ...(old?.memo && { memo: old.memo }), ...(old?.was && { was: old.was }), form: f.form, due: f.due || null } }]); }
      else {
        if (f.monthly && !okMoney(f.monthly, '毎月の返済額', true)) return false;
        if (f.got !== undefined && f.interest && !okMoney(f.interest, '利息の合計', true)) return false;
        if (f.start && (!L.isDate(f.start) || f.start < f.date)) return stop('返済の記録を始める日は、借りた日より後にしてください');
        const monthly = n0(f.monthly), day = Number(f.day), plan = old && (old.monthly !== monthly || old.day !== day);
        // 返済の予定を変えたときは、過ぎた分をさかのぼって作らない。はじめて予定を入れるときだけ、始める日を選べる
        const more = f.got !== undefined, interest = more ? n0(f.interest) : 0, iid = `int-${id}`, was = S.record(iid), has = was && !was.deleted;
        await put([{ id, kind: 'asset', data: { type: 'debt', loan: !!f.loan, ...base, ...(old?.memo && { memo: old.memo }), amount: amount + interest, ...(more && { got: amount }), lender: (f.lender || '').trim(), monthly, day, payFrom: old && !old.monthly && f.start ? f.start : plan ? L.addDays(today(), 1) : old?.payFrom || f.date } },
          (interest || has) && { id: iid, kind: 'tx', data: { ...(has ? was.data : { type: 'payment', tags: S.pathOf('k19-1'), place: (f.lender || '').trim(), item: '借入の利息', memo: '', excluded: false, createdAt }), amount: interest || was.data.amount, date: f.date }, deleted: !interest }].filter(Boolean));
        await S.runRecurring();
      }
    } else if (f.mt === 'buy') {
      if (op && !L.isDate(f.date)) return stop('日付を確かめてください');
      if (f.id && !op) { if (!okDate(f.date)) return false; const { memo, was } = S.record(f.id).data; await put([{ id, kind: 'move', data: { type: 'buy', assetId: f.assetId, amount, date: f.date, createdAt, ...(memo && { memo }), ...(was && { was }) } }]); toast('保存しました'); return true; }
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
      if (swap && f.mt === 'repay' && amount > (before(f)?.left || 0)) return stop(`借金の残り（${yen(before(f)?.left || 0)}）より多い額です。利息の分は、別の支出に分けて記録してください`);
      if (!okDate(f.date, (a.type === 'stock' && !a.opening) || (f.mt === 'more' && a.loan) ? null : a)) return false;
      if (f.mt === 'repay' && a.monthly && !f.id && !f.part) {
        const m = monthly(f); if (m && !m.auto) return stop(`${Number(f.date.slice(5, 7))}月の返済は、もう記録しています。直すときは履歴から開き、追加で返した分は「繰り上げ返済」を選んでください`);
        id = M.payId(a, f.date.slice(0, 7)) || id;
      }
      const was = f.id && S.record(f.id)?.data, data = { type: f.mt, assetId: a.id, amount, date: f.date, createdAt, ...(was?.memo && { memo: was.memo }), ...(was?.was && { was: was.was }), ...(was?.rate !== undefined && { rate: was.rate }) };
      if (f.mt === 'repay') { const own = f.id || !a.monthly || f.part; if (own && f.left && !okMoney(f.left, '返したあとの残り', true)) return false; if (own && num(f.left) !== null) data.left = num(f.left); if (f.auto) data.auto = true; }
      if (f.mt === 'back' && f.part) data.part = true;
      if (f.mt === 'sell') {
        if (f.tax && !okMoney(f.tax, '引かれた税金', true)) return false;
        data.tax = n0(f.tax);
        if (f.part) { if (!okMoney(f.held, '持っていた数') || !okMoney(f.sold, '売った数')) return false; if (num(f.sold) > num(f.held)) return stop('売った数が、持っていた数より多くなっています'); Object.assign(data, { held: num(f.held), sold: num(f.sold) }); }
      }
      await put([{ id, kind: 'move', data }]);
    }
    toast('保存しました'); return true;
  }
  const submits = {
    async income(f) {
      if (!okMoney(f.expr)) return false;
      if (!L.isDate(f.date)) return stop('日付を入力してください');
      const id = f.id || S.uid(), amount = num(f.expr), payer = (f.payer || '').trim(), about = (f.about || '').trim(), was = f.id && S.record(f.id).data;
      if (!f.categoryId) return stop('カテゴリを選んでください');
      if (!f.genreId && S.loanNode()?.path[0] === f.categoryId) return stop('給付型か貸与型かを選んでください');
      const { payer: _, about: ___, flow: __, est, given, ...rest } = was || {}, list = [{ id, kind: 'income', data: { ...rest, tags: [f.categoryId, f.genreId, f.subId, ...(f.own || [])].filter(Boolean), amount, date: f.date, memo: (f.memo || '').trim(), createdAt: was?.createdAt || Date.now(), ...(payer && { payer }), ...(about && { about }), ...(est && was.amount === amount && { est }), ...(given && was.amount === amount && { given }), ...(f.flow && { flow: true }) } }];
      // 以前の画面で一緒に記録した税金などは、そのまま残す。日付だけは収入に合わせる
      if (was && was.date !== f.date) for (const t of S.deductions(id)) if (t.date === was.date) list.push({ id: t.id, kind: 'tx', data: { ...S.record(t.id).data, date: f.date } });
      await put(list); if (!f.id) ui.period = L.periodOf(f.date);
      toast(`収入 ${yen(amount)}を${f.id ? '更新' : '記録'}しました`); return true;
    },
    async mv(f) {
      const done = await saveMv(f); if (done && f.undo) toast(`「${splitName(f.mt)}」に変えました`, { label: '元に戻す', fn: async () => { await f.undo(); render(true); } });
      return done;
    },
    async values(f) {
      const list = edited(f); if (!list.length) return stop('変わったところがありません');
      for (const r of Object.values(f.all).flat()) { if (r.per ? r.unit !== '' && priceOf(r) === null : r.price !== '' && !okMoney(r.price, `${r.name}の時価`, true)) return r.per ? stop(`${r.name}（${r.year}年）の値段と数を、両方とも入力してください`) : false; }
      const gone = list.filter((r) => priceOf(r) === null).map((r) => M.valueId(r.id, r.year)), ids = [...gone];
      await S.put([...list.filter((r) => priceOf(r) !== null).map((r) => ({ id: M.valueId(r.id, r.year), kind: 'move', data: valueData(r) })), ...ids.filter((id) => S.record(id)).map((id) => ({ ...S.record(id), updatedAt: undefined, deleted: true }))]);
      const rest = f.rows.filter((r) => priceOf(r) === null).length; toast(rest ? `保存しました。${f.year}年末の残り${rest}件は、あとから続けられます` : '年末の時価を保存しました'); return true;
    },
    async 'loan-pays'(f) {
      const { rows, list, over } = loanMoves(f), ids = list.map((t) => t.id); if (!rows.length || over.length) return false;
      await put([...rows, ...ids.map((id) => ({ id, kind: 'tx', data: S.record(id).data, deleted: true }))]);
      toast(`${rows.length}件を返済に移しました`, { label: '元に戻す', fn: async () => { await S.remove(rows.map((r) => r.id)); await S.restoreDeleted(ids); render(true); } }); return true;
    },
    async rate(f) { const v = Number(String(f.rate).normalize('NFKC').replace('%', '')); if (!(v >= 0 && v < 100) || f.rate === '') return stop('税率を確かめてください'); await S.setSetting('rate', v); toast('保存しました'); return true; },
  };

  // ---------- 操作 ----------
  const text = (v) => (v === null || v === undefined ? '' : typeof v === 'number' ? v.toLocaleString('ja-JP') : String(v));
  // 借りた・返したは、支出や収入と同じ金額の欄（expr）を使う
  const blank = (mt, o = {}) => (mt === 'pay' ? payInit : (f) => f)({ kind: 'mv', mt, amount: '', date: inputDate(), name: '', day: today().slice(8).replace(/^0/, ''), form: FORMS[0], part: '', opening: '', acct: '', assetId: FROM[mt] && mt !== 'pay' && !o.assetId ? open(FROM[mt])[0]?.id : undefined, ...(BIG.includes(mt) && { expr: String(num(o.amount) ?? ''), pad: touch && !o.id && !o.expr && num(o.amount) === null }), ...o });
  const detail = (of) => (d) => openSheet({ kind: 'detail', of, id: d.id });
  // その年末に持っていた銘柄と、入力済みの時価。数は、前に入れたものがあれば先に入れておく
  function valueRows(year, moves = S.moves()) {
    return M.heldAt({ ...stocksOnly(moves), txs: [], incomes: [] }, year).filter((i) => asset(i.id)).map((i) => {
      const v = S.record(M.valueId(i.id, year)), d = v && !v.deleted ? v.data : null, olds = moves.filter((m) => m.type === 'value' && yearEnd(m) && m.assetId === i.id && m.date < `${year}-12-31`).sort((a, b) => (a.date < b.date ? 1 : -1)), old = olds[0], from = d || old;
      const r = { ...asset(i.id), cost: i.cost, book: i.book, year, last: old && { year: old.date.slice(0, 4), price: old.amount }, per: from?.per || '', price: d && !d.per ? text(d.amount) : '', unit: d?.per ? text(d.unit) : '', qty: from?.per ? text(from.qty) : '', ...(d && { rate: d.rate }) };
      return { ...r, sig: valueSig(r) };
    });
  }
  // 年を変えても、入力中の額は残す。前の年を直していれば、その結果から計算する
  function openYear(f, year) {
    f.year = year; const now = valueRows(year, drafted(f)), old = f.all[year];
    f.rows = f.all[year] = old ? old.map((r) => { const n = now.find((i) => i.id === r.id); return n ? { ...r, cost: n.cost, book: n.book, last: n.last } : r; }) : now;
  }
  // 年末に株を持っていて、時価を入れられる年（新しい順）
  function valueYears() {
    const last = Number(today().slice(0, 4)) - (today().slice(5) >= '02-01' ? 1 : 2), out = [];
    for (let y = last; y >= Number(S.start().date.slice(0, 4)); y--) if (S.held(y).length) out.push(y);
    return out;
  }
  const incomeForm = (o = {}) => ({ kind: 'income', ...(S.node('n01-1') ? { categoryId: S.node('n01-1').path[0], genreId: S.node('n01-1').path[1] || null } : {}), subId: null, expr: '', date: inputDate(), memo: '', pad: touch && !o.expr, ...o });
  // 支出と収入、借入と返済を切り替えても、入れた金額と日付は残す
  const keep = () => { const f = form(); return { date: f?.date && L.isDate(f.date) ? f.date : inputDate(), expr: f?.expr || '', memo: f?.memo || '' }; };
  // 「奨学金 › 貸与型」を選んだら、借入の入力に変える。同じ借入元の奨学金がもうあれば、そこへの追加にする
  function toLoan() {
    const f = form(); if (f.id) return toast('保存した収入は、借入に変えられません。削除して、入力し直してください');
    const { path } = S.loanNode(), lender = (f.payer || '').trim(), olds = open('debt').filter((a) => a.loan), to = lender ? olds.find((a) => L.nameKey(a.lender || a.name) === L.nameKey(lender)) : olds.at(-1);
    openSheet(blank('borrow', { ...keep(), from: { ...f }, loan: '1', lender, to: to?.id || '', categoryId: path[0], genreId: path[1], pad: false }));
  }
  function leaveLoan(categoryId, genreId = null) { const f = form(); openSheet({ ...(f.from || incomeForm()), ...keep(), categoryId, genreId, subId: null, pad: false, payer: f.from?.payer || (f.lender || '').trim() }); }
  const actions = {
    basis: (d) => { ui.basis = d.v; render(true); },
    kind: (d) => { const k = keep(); openSheet(d.v === 'tx' ? x.blankTx({ ...k, pad: touch && !k.expr }) : incomeForm(k)); },
    // 区分を変えても、入れた金額・日付と、元の画面で選んだカテゴリなどは残す
    split: (d) => {
      const f = form(), v = d.v === 'paid' ? 'real' : d.v, side = sideOf(f), from = f.kind === 'mv' ? f.from : f, mark = { refund: v === 'lent' ? 'wait' : '', due: v === 'due', flow: v === 'flow', wasFlow: !!(from?.flow || from?.wasFlow), refundSet: true, refundAuto: false };
      if (d.v === 'real' && side === 'tx' && isReal(splitOf(f))) return;
      if (v === 'borrow' && f.kind === 'income' && S.loanNode()?.path[0] === f.categoryId) return toLoan();
      if (!['real', 'lent', 'due', 'flow'].includes(v)) {
        const t = from?.kind === 'tx' && from.id ? from : null; if (t && duePays(t.id).length) return toast('この未払いには支払いの記録があるので、変えられません');
        const k = keep(), name = t ? t.item || t.place || '' : '';
        if (f.mt !== v) openSheet(blank(v, { ...k, from, ...(t && { pad: false, name, memo: k.memo }), ...(v === 'borrow' && { lender: from?.payer || '' }) })); return;
      }
      if (f.kind !== 'mv') { Object.assign(f, mark, { pad: false }); return drawSheet(); }
      openSheet({ ...(from || (side === 'tx' ? x.blankTx() : incomeForm())), ...keep(), ...(side === 'tx' && mark), pad: touch && !f.expr && !from?.id });
    },
    'income-edit': (d) => { const t = S.incomes().find((i) => i.id === d.id); if (!t) return; const { gift, ...o } = t; if (gift) delete o.flow; openSheet({ kind: 'income', ...o, expr: String(t.amount) }); },
    'inc-del': () => {
      const f = form(), cuts = S.deductions(f.id), ids = [f.id, ...cuts.map((t) => t.id)];
      const go = async () => { closeSheet(); await S.remove(ids); render(true); toast('削除しました', { label: '元に戻す', fn: async () => { await S.restoreDeleted(ids); render(true); } }); };
      if (cuts.length) confirmSheet('この収入を削除しますか？', `一緒に記録した税金や社会保険料の支出${cuts.length}件（${yen(sum(cuts.map((t) => t.amount)))}）も消えます。`, '削除する', go); else return go();
    },
    mv: (d) => openSheet(blank(d.v, { ...(d.id && { assetId: d.id }), ...(d.p && { part: d.p }) })),
    'loan-seen': async () => { await S.setSetting('loanSeen', true); render(true); },
    'loan-keep': async () => { await S.setSetting('loanKeep', true); closeSheet(); render(true); toast('支出のまま残しました'); },
    'loan-pays': () => { const list = loanPays(); if (!list.length) return; const f = { kind: 'loan-pays', list, to: S.assets().find((a) => a.type === 'debt' && a.loan).id, sel: new Set(list.filter((t) => t.sure).map((t) => t.id)) }; loanMoves(f).over.forEach((r) => f.sel.delete(r.id.slice(6))); openSheet(f); },
    'due-all': (d) => { const f = form(), ids = d.ids.split(' '), on = !ids.every((i) => f.sel.has(i)); ids.forEach((i) => f.sel[on ? 'add' : 'delete'](i)); drawSheet(); },
    'due-fit': () => { const f = form(); if (!num(f.expr)) return toast('先に、払った額を入れてください'); fitDues(f, duesOf(f).filter((a) => a.date <= f.date)); drawSheet(); if (!f.sel.size) toast('いちばん古い未払いの残りより、払った額が少なくなっています。払った分を選んでください'); },
    // 毎月の分を続けて作れるように、2件目からは同じ額と翌月の日付を入れておく
    'due-new': () => {
      const f = form(), last = f.news.at(-1), k = String(Number(last || 0) + 1), day = last && f[`day:${last}`], next = L.isDate(day) ? L.addMonths(day.slice(0, 7), 1) : '', end = next && L.periodRange(next).end; f.news.push(k); f[`amt:${k}`] = last ? f[`amt:${last}`] : '';
      f[`day:${k}`] = next ? (day === L.periodRange(day.slice(0, 7)).end || `${next}-${day.slice(8)}` > end ? end : `${next}-${day.slice(8)}`) : ''; drawSheet();
    },
    'due-cut': (d) => { const f = form(); f.news = f.news.filter((k) => k !== d.k); drawSheet(); },
    'mv-set': (d) => { const f = form(); f[d.k] = d.v; autoTax(f); drawSheet(); },
    // 支出から置き換えた記録を、元の支出に戻す。金額や日付を直していれば、その内容で戻す
    'mv-back': async () => {
      const f = form(), r = S.record(f.id), was = r?.data.was, d = r?.data; if (!was) return;
      const pays = d.type === 'pay' ? paysOf({ id: f.id, ...d }) : [{ id: f.id, ...d }], fee = d.type === 'pay' && payFee(pays), more = fee ? fee.amount : 0, key = d.type === 'pay' ? payKey(pays[0]) : f.id, txId = key.replace(/^(repay|swap-[a-z]+)-/, ''), id = txId === key ? S.uid() : txId, mine = new Set(pays.map((m) => m.id));
      if (r.kind === 'asset' && S.moves().some((m) => m.assetId === f.id)) return toast('引き出しの記録があるので、戻せません。先にそちらを削除してください');
      const extra = pays.map((m) => m.assetId).filter((a) => a && (d.type === 'buy' || a === `due-${id}` || a.startsWith(`due-${id}-`)) && !S.moves().some((m) => m.assetId === a && !mine.has(m.id)));
      const gone = [...mine, fee && fee.id, ...extra].filter(Boolean), olds = [...gone, id].filter(S.live).map((i) => ({ id: i, kind: S.record(i).kind, data: S.record(i).data }));
      closeSheet(); await S.put([{ id, kind: 'tx', data: { ...was, amount: sum(pays.map((m) => m.amount)) + more, date: d.date } }, ...gone.map((i) => ({ ...S.record(i), updatedAt: undefined, deleted: true }))]); render(true);
      toast('ふつうの支出に戻しました', { label: '元に戻す', fn: async () => { await S.put([...olds, { ...S.record(id), updatedAt: undefined, deleted: true }]); render(true); } });
    },
    'mv-del': () => {
      const f = form(), a = asset(f.id), pays = f.mt === 'pay' ? paysOf(S.moves().find((m) => m.id === f.id)) : [], fee = pays.length && payFee(pays), ids = a ? [a.id, ...S.moves().filter((m) => m.assetId === a.id).map((m) => m.id), ...[`int-${a.id}`].filter((i) => S.record(i) && !S.record(i).deleted)] : pays.length ? [...pays.map((m) => m.id), ...(fee ? [fee.id] : [])] : [f.id];
      const go = async () => { closeSheet(); await S.remove(ids); render(true); toast('削除しました', { label: '元に戻す', fn: async () => { await S.restoreDeleted(ids); render(true); } }); };
      if (a && ids.length > 1) confirmSheet(`「${label(a)}」を削除しますか？`, `これまでの返済や借り足し、売買などの記録${ids.length - 1}件も消え、預金・現金の計算からも外れます。返し終わったときや売ったときは、削除せずに「返した」「売った」を記録してください。`, '削除する', go); else return go();
    },
    'asset-edit': (d) => { const a = asset(d.id); if (!a) return;
      if (a.type === 'stock') { if (a.opening) openSheet(blank('buy', { ...a, opening: '1', amount: text(a.opening.cost), price: text(a.opening.price) })); else openSheet({ kind: 'stockname', id: a.id, name: a.name, acct: a.acct }); }
      else openSheet(blank(a.type === 'debt' ? 'borrow' : 'lend', { ...a, loan: a.loan ? '1' : '', amount: text(a.got ?? a.amount), planned: !!a.monthly, interest: text(a.got !== undefined && a.amount > a.got ? a.amount - a.got : ''), monthly: text(a.monthly || ''), day: text(a.day || 1), opening: a.opening ? '1' : '' })); },
    'move-edit': (d) => { const m = S.moves().find((i) => i.id === d.id); if (!m) return; if (m.type === 'set') return confirmSheet('実際の額に合わせた記録', `${ymd(m.date)}に、預金・現金を${yen(m.amount)}に合わせました。取り消すと、合わせる前の計算に戻ります。`, '取り消す', async () => { await S.remove([m.id]); render(true); }); const one = m.type === 'pay' ? paysOf(m).find((o) => o.was) || paysOf(m)[0] : m; openSheet(blank(m.type, { ...one, amount: text(m.amount), left: text(m.left), tax: text(m.tax), taxSet: true, held: text(m.held), sold: text(m.sold), part: m.part || m.held ? 'some' : '' })); },
    // まだの年があればその年、なければいちばん新しい年を開く
    values: (d) => {
      const years = valueYears(), year = Number(d.y || S.valuesDue()?.year || years[0]); if (!years.length) return toast('年末の時価は、翌年の2月から入れられます');
      const f = { kind: 'values', all: {}, years }; openYear(f, years.includes(year) ? year : years[0]); openSheet(f);
    },
    'val-per': (d) => { const r = form().rows[d.i], v = priceOf(r); r.per = d.v; if (!d.v && v !== null) r.price = text(v); drawSheet(); },
    rate: () => openSheet({ kind: 'rate', rate: text(rate()) }), 'rate-reset': () => { form().rate = text(M.RATE); drawSheet(); },
    'back-drop': () => { const list = S.moves().filter((m) => m.type === 'refund'); confirmSheet(`以前の「立替の戻り」${list.length}件を削除しますか？`, `合計 ${yen(sum(list.map((m) => m.amount)))}です。収支や預金・現金の額は変わりません。もう一方の端末からも、受け渡しで消えます。`, '削除する', async () => { const ids = list.map((m) => m.id), olds = list.map((m) => ({ id: m.id, kind: 'move', data: S.record(m.id).data })); await S.remove(ids); render(true); toast(`${ids.length}件を削除しました`, { label: '元に戻す', fn: async () => { await S.put(olds); render(true); } }); }); },
    'slip-keep': async () => { await S.setSetting('slipKeep', true); render(true); },
    'slip-drop': () => {
      const list = slipPays(), ids = list.flatMap((t) => [t.id, ...S.deductions(t.id).map((d) => d.id)]), cuts = ids.length - list.length;
      confirmSheet(`源泉徴収票との差として足した給与${list.length}件を削除しますか？`, `合計 ${yen(sum(list.map((t) => t.amount)))}です。${cuts ? `一緒に足した所得税・社会保険料の支出${cuts}件も削除します。` : ''}もう一方の端末からも、受け渡しで消えます。`, '削除する', async () => {
        const olds = ids.map((id) => ({ id, kind: S.record(id).kind, data: S.record(id).data })); await S.remove(ids); render(true);
        toast(`${ids.length}件を削除しました`, { label: '元に戻す', fn: async () => { await S.put(olds); render(true); } });
      });
    },
    'back-keep': async () => { await S.setSetting('backKeep', true); render(true); },
    cash: detail('cash'), deposits: detail('deposits'), stocks: detail('stocks'), debt: detail('debt'), due: detail('due'),
    'due-edit': (d) => { const t = S.txs().find((i) => i.id === d.id); if (t) x.editTx(t.id); },
  };
  // 買った記録から作った株の、名前と口座の種類を直す
  sheets.stockname = (f) => shell('銘柄を編集', h`${field('銘柄', h`<input data-f="name" value="${f.name}" autocomplete="off">`)}<p class="sub" style="margin-top:12px">口座の種類</p>${pick(f, 'acct', Object.entries(ACCT))}${toValues(f.id)}${past(f)}`, foot(f), '');
  submits.stockname = async (f) => { const { id, ...data } = asset(f.id), name = f.name.trim(); if (!name) return stop('銘柄を入力してください'); if (S.assets().some((s) => s.type === 'stock' && s.id !== id && s.acct === f.acct && L.nameKey(s.name) === L.nameKey(name))) return stop('同じ銘柄と口座が、もう登録されています'); await put([{ id, kind: 'asset', data: { ...data, name, acct: f.acct } }]); toast('保存しました'); return true; };

  // 入力のたびに、計算の結果だけを書き換える
  function input(el) {
    const f = form(); if (!f) return;
    if (el.dataset.due) { el.checked ? f.sel.add(el.dataset.due) : f.sel.delete(el.dataset.due); return drawSheet(); }
    if (el.dataset.loan) { el.checked ? f.sel.add(el.dataset.loan) : f.sel.delete(el.dataset.loan); return drawSheet(); }
    if (f.kind === 'values' && el.dataset.f === 'year') { openYear(f, Number(el.value)); return; }
    if (f.kind === 'values' && el.dataset.v) { const r = f.rows[el.dataset.v]; r[el.dataset.p] = el.value; el.closest('.val').querySelector('.vt').innerHTML = valueText(r).toString(); }
    else if (el.dataset.f === 'assetId') f.taxSet = false; // 銘柄を選び直したら、税金も計算し直す
    else if (!('live' in el.dataset) && el.dataset.f !== 'expr') return;
    if (el.dataset.f === 'tax') f.taxSet = el.value !== ''; else autoTax(f);
    const o = document.querySelector('#out'); if (o) o.innerHTML = h`${live(f)}`.toString();
  }

  // 入力し終えた金額に、3桁ごとの区切りを付ける
  function tidyNumber(el) { const f = form(), k = el.dataset.f; if (!f || f.kind === 'rate' || el.type === 'date' || !(k || el.dataset.v) || !el.closest('.money')) return; if (el.dataset.v && el.dataset.p !== 'price') { const d = dec(el.value); if (d !== null) f.rows[el.dataset.v][el.dataset.p] = el.value = d.toLocaleString('ja-JP', { maximumFractionDigits: 6 }); return; } const v = num(el.value); if (v === null) return; el.value = v.toLocaleString('ja-JP'); if (el.dataset.v) f.rows[el.dataset.v].price = el.value; else f[k] = el.value; }

  // ---------- 保存していない変更の一覧に出す文字 ----------
  const facts = {
    income: (d) => [['カテゴリ', incOf(S.describe(d)).name], ['支払元', d.payer], ['名目', d.about], ['総額の決め方', d.est ? '手取りから逆算' : d.given ? '総額を入力' : ''], ['金額', yen(d.amount)], ['日付', d.date?.replace(/-/g, '/')], ['区分', d.flow ? '実収入に入れない' : '実収入'], ['メモ', d.memo]],
    asset: (d) => [['名前', d.name], ['カテゴリ', d.type === 'debt' ? (d.loan ? loanName() : 'ほかの借入') : ''], ['金額', d.type === 'stock' ? (d.opening ? yen(d.opening.book) : '') : yen(d.amount)], ['日付', d.date?.replace(/-/g, '/')], ['口座', ACCT[d.acct]], ['借入元', d.lender], ['毎月の返済', d.monthly ? `${dayName(d.day)}に${yen(d.monthly)}` : ''], ['戻る予定', d.due?.replace(/-/g, '/')]],
    move: (d) => [['金額', yen(d.amount)], ['日付', d.date?.replace(/-/g, '/')], ['税金', d.tax ? yen(d.tax) : ''], ['残り', d.left !== undefined ? yen(d.left) : '']],
  };
  const changeTitle = (kind, d) => (kind === 'income' ? incOf(S.describe(d)).name : kind === 'asset' ? `${{ debt: '借金', deposit: '預けた・貸した', stock: '株式' }[d.type]}: ${d.name}` : `${{ more: '追加の借入', repay: '返済', pay: L.PAID.pay, waive: '払わないことにした分', back: '戻ってきた', buy: '株を買った', sell: '株を売った', value: '年末の時価', set: '実際の額に合わせた', refund: '立替が戻った' }[d.type]}${asset(d.assetId) ? `: ${asset(d.assetId).name}` : ''}`);
  return { toLoan, leaveLoan, trends, splitPick, entryName, recorded, isPay, dedId, put, stop, num, n0, money, note, line, views, sheets, actions, submits, input, tidyNumber, entries, entryRow, entrySlim, kindSeg, dueText, duePays, dueTrail, giftSum, hero, result, notices, waiting, worthCard, planCard, facts, changeTitle };
}
