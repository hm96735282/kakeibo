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
const { FORMS, OLD_FORM, formOf } = L, ALL_FORMS = [...FORMS, OLD_FORM];
// 金額と日付を、支出・収入の入力と同じ欄で入れるもの
const BIG = ['borrow', 'repay', 'pay', 'lend', 'back', 'buy', 'sell', 'refund'];

export function wealth(x) {
  const { ui, field, option, seg, head, icon, shell, toast, render, openSheet, closeSheet, drawSheet, confirmSheet, spanNav, periodNav, viewSeg, spent, catBar, groupSum, mlabel, fulldate, memoInput, yearName, firstMonth, dateText, inputDate, dateInput, catPicker, markPicker, goods, catIcon, amountBox, padKeys, touch } = x;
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
  // 返済や未払い精算に付く手数料の支出
  const feeOf = (m) => { if (m.type === 'pay') return payFee(paysOf(m)); const t = m.type === 'repay' && S.record(`fee-${m.id}`); return t && !t.deleted ? { id: t.id, ...t.data } : null; };
  // 返済や預け入れなどにも、支出と同じカテゴリ・お店・品目・メモを持たせる。前の版で支出から変えた記録は、元の支出（was）から補う
  const joined = (t) => [t.place, t.item, t.memo].filter(Boolean).join('・');
  const partsOf = (d) => ({ ...(d.place === undefined && d.was && (!d.memo || d.memo === joined(d.was)) ? { place: d.was.place || '', item: d.was.item || '', memo: d.was.memo || '' } : { place: d.place || '', item: d.item || '', memo: d.memo || '' }), tags: d.tags || d.was?.tags || [], off: d.tags ? d.off || [] : d.was?.off || [] });
  const formParts = (d) => { const p = partsOf(d), { categoryId, genreId, subId, own = [], off = [] } = S.describe({ tags: p.tags, off: p.off }); return { place: p.place, item: p.item, memo: p.memo, categoryId, genreId, subId, own, off }; };
  const tagsOf = (f) => (f.categoryId ? [f.categoryId, f.genreId, f.subId, ...(f.own || [])].filter(Boolean) : []);
  const OUTS = ['repay', 'pay', 'lend', 'buy'], isOut = (f) => f.kind === 'mv' && OUTS.includes(f.mt) && !f.opening;
  // 区分を変えるときに、元の記録を支出の形にしたもの（data）と、一緒に消す記録（gone）
  function pieces(id) {
    const r = S.record(id), d = r.data, list = d.type === 'pay' ? paysOf({ id, ...d }) : [{ id, ...d }], key = d.type === 'pay' ? payKey(list[0]) : id, fee = r.kind === 'move' && feeOf({ id, ...d }), mine = new Set(list.map((m) => m.id)), base = list.find((m) => m.was) || list[0];
    const cut = key.replace(/^(repay|swap-[a-z]+)-/, ''), txId = cut !== key && !S.live(cut) ? cut : S.live(`tx-${key}`) ? S.uid() : `tx-${key}`, p = partsOf(base), old = base.was || {};
    const extra = r.kind === 'move' ? list.map((m) => m.assetId).filter((a) => a && (d.type === 'buy' || a === `due-${txId}` || a.startsWith(`due-${txId}-`)) && !S.moves().some((m) => m.assetId === a && !mine.has(m.id))) : [];
    const { refund, due, flow, ...rest } = old;
    return { txId, gone: [...mine, fee && fee.id, ...extra].filter(Boolean), data: { type: 'payment', excluded: false, ...rest, place: p.place, item: p.item, memo: p.memo, tags: p.tags.length ? p.tags : d.type === 'pay' ? asset(list[0].assetId)?.tags || [] : [], ...(p.off.length && { off: p.off }), amount: sum(list.map((m) => m.amount)) + (fee ? fee.amount : 0), date: d.date, createdAt: old.createdAt || d.createdAt } };
  }
  // まとめて保存し、元に戻すための関数を返す
  async function swapPut(list) {
    const olds = list.filter((r) => S.live(r.id)).map((r) => ({ id: r.id, kind: S.record(r.id).kind, data: S.record(r.id).data })), news = list.filter((r) => !olds.some((o) => o.id === r.id)).map((r) => r.id);
    await S.put(list); return () => S.put([...olds, ...news.map((n) => ({ ...S.record(n), updatedAt: undefined, deleted: true }))]);
  }
  const dropped = (id) => ({ ...S.record(id), updatedAt: undefined, deleted: true });
  // 返済や預け入れなどを開いて、区分を実支出などに変えたときの保存
  const toTx = (over, data) => { const p = pieces(over); return swapPut([{ id: p.txId, kind: 'tx', data }, ...p.gone.map(dropped)]); };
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
  const OTHERS = { ...Object.fromEntries(ALL_FORMS.flatMap((f) => [[f.out, [f.icon, f.outName]], [f.back, [f.icon, f.backName]]])), buy: ['📈', '株式購入'], sell: ['📈', '株式売却'], lent: ['🏢', '立替払い'], set: ['👛', '実際の額に合わせた分'] };
  const result = (r, basis = ui.basis || 'cash') => {
    const s = M.statement(S.money(FAR).log, r.start, r.end), of = (l) => sum(l.map((t) => t.amount)), cash = basis === 'cash', keep = (l) => l.filter((t) => !t.flow && !(cash && t.due)), real = s.real + (cash ? s.unpaid : 0);
    const incomes = keep(s.incomes).map((t) => (t.id ? t : { ...t, ...S.interestIn() })), expenses = keep(s.expenses), repaid = cash ? s.repaid : [], paid = cash ? s.paid : [];
    // 実収入・実支出のほかに、預金・現金が動いたもの。まとめた名前は付けず、それぞれの名前で並べる
    const names = (l) => [...new Set(l.map((t) => asset(t.assetId || t.id)?.name).filter(Boolean))].slice(0, 4).join('、'), ex = (ic, name, v, sub = '') => ({ ic, name, v, sub }), marks = (l) => of(l.filter((t) => t.flow && !t.gift)), gift = of(s.incomes.filter((t) => t.gift)), other = (k) => ex(...OTHERS[k], s.others.get(k) || 0), neg = (k) => ex(...OTHERS[k], -(s.others.get(k) || 0));
    const pack = (l) => (cash ? l.filter((e) => e.v) : []), ins = pack([ex('💳', '借入', of(s.loans), names(s.loans)), ...ALL_FORMS.map((f) => other(f.back)), ex('🔁', '実収入に入れない記録', marks(s.incomes))]);
    const outs = pack([ex('💳', '借金返済', of(repaid), names(repaid)), ...ALL_FORMS.map((f) => neg(f.out)), neg('lent'), ex('⏳', L.PAY, of(paid), names(paid)), ex('🔁', '実支出に入れない記録', marks(s.expenses))]);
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
  const netRows = (p) => h`${line('実収入 − 実支出', signed(p.real))}${p.gain ? line('値動きなど', signed(p.gain), '株式の値動きや、払わないことにした分など') : ''}${p.marked ? line('実収支に入れない記録', signed(p.marked), '相手の資産や借金を登録していないので、純資産も増減します') : ''}${p.adj ? line('実際の額に合わせた分', signed(p.adj), '記録し忘れなど') : ''}${p.open ? line('前からある資産と借金の登録', signed(p.open)) : ''}`;
  const cashRows = (p) => h`${line('実収入 − 実支出', signed(p.real))}${p.ins.map((e) => line(e.name, signed(e.v)))}${p.outs.map((e) => line(e.name, signed(-e.v)))}${p.rest.map((e) => line(e.name, signed(e.v)))}`;
  const BASIS = { get cash() { return lentIn() ? '借入、借金返済、定期預金の出し入れ、立替払いなども数えます。未払いは、払うまで数えません。' : '借入、借金返済、定期預金の出し入れなども数えます。未払いは、払うまで数えません。立替払いも数えません（設定で変えられます）。'; }, net: '実収入と実支出に、株式の値動きなどを足したものです。未払いも数え、立替払いや借入、返済などは数えません。' };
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
  const gainWhy = (e) => (e.kind === 'value' ? `${yearEnd(e) ? '年末' : md(e.date)}の${priced(asset(e.r.assetId)) ? '時価' : '額'}に直した分　${yen(e.was)} → ${yen(e.book)}` : e.kind === 'sell' ? `${md(e.date)}に売った分` : e.kind === 'waive' ? `${md(e.date)}に、払わないことにした分` : e.kind === 'pay' ? `${md(e.date)}に、元の額より多く払った分` : e.kind === 'back' ? `${md(e.date)}に、元の額より少なく戻った分` : `${md(e.date)}の返済で減った、これから払う利息など`);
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
        ${basis === 'cash' || !p.gains.length ? '' : h`<section class="card"><header><h2>値動きなど</h2><b class="num">${signed(p.gain)}</b></header><div class="rows">${p.gains.map((e) => line(gainName(e), signed(e.gain), gainWhy(e)))}</div>${p.gains.some((e) => e.kind === 'value' && asset(e.r.assetId)?.type === 'stock') ? h`<p class="sub" style="margin-top:10px">時価は、見込みの税金を引いた額で計算しています。</p>` : ''}</section>`}</div>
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
        <div>${isCash ? h`<p class="sub" style="margin:4px 4px 10px">次は、預金・現金には入らないものです。合わせた額は「実収支」で見られます。</p>` : ''}<section class="card"><header><h2 class="asset"><span class="k">${isCash ? '預金・現金のほかの資産' : '資産（持っているもの）'}</span></h2><b class="num">${yen(s.assets - (isCash ? s.cash : 0))}</b></header><div class="rows">${isCash ? '' : cashRow}${ALL_FORMS.filter((f) => f === FORMS[0] || hasForm(f)).map((f) => { const l = n('deposit').filter((i) => formOf(asset(i.id)?.form) === f); return row(h`deposits" data-v="${f.out}`, f.name, byForm(s, f), l.length ? `${l.length}件` : 'なし', diff(byForm(s, f), byForm(prev, f))); })}${row('stocks', '株式・投資信託', s.stock, !stocks.length ? 'NISAと特定口座' : priced && sum(stocks.map((i) => i.tax)) ? `時価 ${yen(sum(stocks.map((i) => i.price)))} − 見込みの税金 ${yen(sum(stocks.map((i) => i.tax)))}` : `${stocks.length}件。時価か、買った額`, diff(s.stock, prev.stock))}${lentRow}</div></section>
        <section class="card"><header><h2 class="debt"><span class="k">負債（これから払うもの）</span></h2><b class="num">${yen(s.debt)}</b></header>${debts.length ? h`<div class="rows">${debts.map((i) => { const a = asset(i.id); return h`<button class="row" data-a="debt" data-id="${a.id}"><span class="mid"><span class="t">${a.name}</span><span class="s wrap">${a.monthly ? `毎月${dayName(a.day)}に${yen(a.monthly)}ずつ、自動で減ります` : a.lender || '返したときに記録します'}</span></span><span class="amt num">${yen(i.left)}${prev.items.has(a.id) ? diff(i.left, prev.items.get(a.id).left) : ''}</span></button>`; })}</div>` : dues.length ? '' : h`<p class="sub">登録した借金はありません。</p>`}${dues.length ? h`<div class="rows">${dues.map((i) => { const a = asset(i.id); return h`<button class="row" data-a="due" data-id="${a.id}"><span class="mid"><span class="t">${a.name}</span><span class="s">未払い</span></span><span class="amt num">${yen(i.left)}</span></button>`; })}</div>` : ''}${doneDebts(end)}${doneDues(end)}</section></div></div>`;
    },
  };
  // 返し終わった借金も、あとから記録を見たり直したりできるようにする
  const doneRow = (a, act, sub) => h`<button class="row" data-a="${act}" data-id="${a.id}"><span class="mid"><span class="t">${label(a)}</span><span class="s">${sub}</span></span></button>`;
  const folded = (name, list) => (list.length ? h`<details class="td-bad"><summary style="color:var(--accent)">${name}（${list.length}件）</summary><div class="rows">${list}</div></details>` : '');
  const doneDebts = (end) => folded('返し終わった借金', S.assets().filter((a) => a.type === 'debt' && a.date <= end && !(item(a.id)?.left > 0)).map((a) => doneRow(a, 'debt', `${ymd(a.date)}に借りた ${yen(a.got ?? a.amount)}`)));
  const doneDues = (end) => folded('済んだ未払い分', S.txs().filter((t) => t.due && t.date <= end && !(item(t.id)?.left > 0)).map((t) => dueOf(t.id)).map((a) => doneRow(a, 'due', `${ymd(a.date)}の支出 ${yen(a.amount)}`)));
  // 分析の画面に出す、収支と資産の推移。月ごとは選んだ月までの12か月、年ごとは全期間
  // 預けた・貸したお金は、種類ごとに分けて見せる。ないものは出さない
  const byForm = (s, f) => sum([...s.items.values()].filter((i) => i.type === 'deposit' && formOf(asset(i.id)?.form) === f).map((i) => i.left)), hasForm = (f) => S.assets().some((a) => a.type === 'deposit' && formOf(a.form) === f), formRows = () => ALL_FORMS.filter(hasForm);
  const KINDS = () => [['', '純資産'], ['cash', '預金・現金'], ...formRows().map((f) => [f.out, f.name]), ['stock', '株式・投資信託'], ['debt', '負債']];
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
      const isCash = (ui.basis || 'cash') === 'cash', one = ALL_FORMS.find((f) => f.out === ui.anAsset), k = isCash ? 'cash' : KINDS().some(([v]) => v === ui.anAsset) ? ui.anAsset : '', name = KINDS().find(([v]) => v === k)[1], list = spans().map((r) => ({ ...r, q: S.money(r.end < today() ? r.end : today()) })), val = (q) => (k && one && !isCash ? byForm(q, one) : k ? q[k] : q.net), color = k === 'debt' ? 'var(--c4)' : 'var(--c1)';
      const tip = (r) => `${r.name}${r.part || '末'}\n${k ? `${name} ${yen(val(r.q))}` : `資産 ${yen(r.q.assets)}\n負債 ${yen(r.q.debt)}\n純資産 ${yen(r.q.net)}`}`;
      const kinds = isCash ? '' : h`<div class="chips" role="group" aria-label="見るもの">${KINDS().map(([v, l]) => h`<button data-a="set" data-k="anAsset" data-v="${v}" aria-pressed="${String(v === k)}">${l}</button>`)}</div>`;
      return h`${trendNav(kinds)}
        <section class="card"><header><h2>${name}の推移</h2></header>${!list.length ? '' : k ? columns(list.map((r) => ({ label: r.label, payment: val(r.q), stack: [{ name, value: val(r.q), color }], tip: tip(r) }))) : h`<div class="legend"><span class="k asset">資産</span><span class="k debt">負債</span><span class="k net-k">純資産（線）</span></div>${worth(list.map((r) => ({ label: r.label, up: r.q.assets, down: r.q.debt, net: r.q.net, tip: tip(r) })))}`}</section>
        <section class="card"><div class="rows">${list.map((r, i) => line(`${r.name}${r.part || '末'}`, h`${yen(val(r.q))}${i ? h`<small>${val(r.q) === val(list[i - 1].q) ? '変わりなし' : `${ui.trend === 'year' ? '前の年末' : '前の月末'}より ${signed(val(r.q) - val(list[i - 1].q))}`}</small>` : ''}`, k ? '' : `資産 ${yen(r.q.assets)}　負債 ${yen(r.q.debt)}`)).reverse()}</div></section>`;
    },
  };
  const dayName = (d) => (Number(d) === 31 ? '末日' : `${d}日`);
  // 左に資産、右に負債と純資産を、金額に合わせた高さで並べる
  function boxes(s) {
    const left = [['預金・現金', s.cash], ...ALL_FORMS.map((f) => [f.name, byForm(s, f)]), ['株式・投資信託', s.stock], ['立替払いの合計', s.lent]].filter(([, v]) => v).map((b) => [...b, 'asset']), right = [['負債', s.debt, 'debt'], ['純資産', s.net, 'own']].filter(([, v]) => v);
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
    return [ids.size && !S.setting('loanSeen') && notice('🎓', `借入${ids.size + n('more')}件と返済${back}件を「奨学金 › 貸与型」に移しました`, '金額・日付・借金の残り・収支は変わっていません。奨学金ではないものは、「資産」でその借金を開き、「内容を直す」で「奨学金以外」に変えられます。', btn('確認した', 'loan-seen')),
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
    return [d && notice('📈', `株式・投資信託の${d.year}年末の時価を入れる`, `${d.year}年12月31日の時価を入れると、${d.year}年の損益にさかのぼって入れます。`, btn('入力', 'values', 'pri', h`data-due="1"`)),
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
  // 返済や預け入れなどを、支出と同じ形の行で出すための部分。カテゴリを選んでいなければ、未払いや奨学金のカテゴリを使う
  function outParts(d, split, who, more = []) {
    const p = partsOf(d), own = p.tags.length ? [p.tags] : [], all = [...own, ...more].filter((t) => t?.length).map((t, i) => S.describe({ tags: t, off: i || !own.length ? [] : p.off })), c = all[0] || {}, { categoryId = null, genreId = null, subId = null } = c;
    return { out: split, who, place: p.place, item: p.item, memo: p.memo, categoryId, genreId, subId, cats: all.flatMap((x) => [x.categoryId, x.genreId, x.subId]).filter(Boolean), marks: [...new Set(all.flatMap((x) => x.marks || []))] };
  }
  // 支出と同じ形で出す行の、見出しと説明。区分は金額の下に添える
  const outRow = (e) => { const path = [e.categoryId, e.genreId, e.subId].map((id) => id && S.node(id)?.name).filter(Boolean); return { c: S.catMap().get(e.categoryId), title: path.join(' › ') || splitName(e.out), low: path.at(-1) || '', text: [e.place, e.item && !e.who.includes(e.item) && e.item, e.who !== e.place && e.who, e.memo].filter(Boolean).join('・') }; };
  const words = (e) => (e.out ? [e.place, e.item, e.who, e.memo, splitName(e.out), ...(e.cats || []).map((id) => S.node(id)?.name), ...e.marks.map((id) => `#${S.groups().find((g) => g.id === id)?.name || ''}`)] : [e.title, e.sub]).filter(Boolean);
  function entries() {
    const log = new Map(S.money(FAR).log.map((e) => [e.r.id, e])), out = [], g = (v, name = '損益') => (v ? `${name} ${signed(v)}` : '');
    for (const t of S.incomes()) { const c = incOf(t), a = t.stockId && asset(t.stockId); out.push({ ...t, entry: 'income', icon: c.icon, title: c.name, sub: [t.payer, t.about, a && label(a), t.flow && (t.gift ? '収入に含めない' : '実収入に入れない'), t.est && '手取りから逆算', t.given && '総額を入力', t.memo], value: signed(t.amount), act: 'income-edit' }); }
    for (const a of S.assets()) {
      if (a.type === 'stock' && !a.opening) continue;
      const v = a.type === 'stock' ? a.opening.book : a.amount, name = a.opening ? { debt: '前からの借金', deposit: '前から預けていたお金', stock: '前から持っていた株' }[a.type] : { debt: '借入', deposit: formOf(a.form).outName }[a.type], bor = a.type === 'debt' && !a.opening, dep = a.type === 'deposit' && !a.opening;
      out.push({ ...a, entry: 'move', ...(dep ? outParts(a, formOf(a.form).out, label(a)) : a.loan && loanCat()), ...((bor || dep) && { split: bor ? 'borrow' : formOf(a.form).out, side: bor ? 'income' : 'tx', flow: true, sumName: bor ? '借入' : formOf(a.form).outName }), icon: a.loan ? '🎓' : { debt: '💳', deposit: formOf(a.form).icon, stock: '📈' }[a.type], title: a.loan ? `${loanName()}の${name}` : name, sub: [label(a), a.lender !== a.name && a.lender, a.memo], value: bor ? signed(v) : dep ? signed(-v) : yen(v), act: 'asset-edit' });
    }
    for (const m of S.moves()) {
      const a = asset(m.assetId), e = log.get(m.id); if (!['set', 'refund'].includes(m.type) && !a) continue;
      if (m.type === 'pay') {
        const list = paysOf(m); if (list[0].id !== m.id) continue;
        const v = sum(list.map((o) => log.get(o.id)?.paid ?? o.amount)), fee = payFee(list);
        const dues = list.map((o) => asset(o.assetId)), head = list.find((o) => o.was || o.tags || o.place || o.memo) || m;
        out.push({ ...m, entry: 'move', ...outParts(head, 'pay', [payNames(dues), fee && `ほかに手数料 ${yen(fee.amount)}`].filter(Boolean).join('・'), dues.flatMap((a) => (a ? [a.tags] : []))), split: 'pay', side: 'tx', flow: true, sumName: L.PAY, amount: v, icon: '⏳', title: L.PAY, sub: [], value: signed(-v), note: g(sum(list.map((o) => log.get(o.id)?.gain || 0))), act: 'move-edit' }); continue;
      }
      const [ic, title] = { more: ['💳', '追加の借入'], repay: ['💳', '借金返済'], waive: ['⏳', '払わないことにした分'], back: [formOf(a?.form).icon, formOf(a?.form).backName], buy: ['📈', '株式購入'], sell: ['📈', '株式売却'], value: a?.type === 'deposit' ? [formOf(a.form).icon, priced(a) ? '時価' : '残りの額'] : ['📈', '時価'], set: ['👛', '実際の額に合わせた'], refund: ['🏢', '以前の「立替の戻り」'] }[m.type];
      out.push({ ...m, entry: 'move', split: m.type === 'more' ? 'borrow' : m.type === 'back' ? formOf(a?.form).back : ['repay', 'pay', 'buy', 'sell'].includes(m.type) ? m.type : '', ...(['repay', 'buy'].includes(m.type) ? outParts(m, m.type, [label(a), m.auto && '自動で記録', feeOf(m) && `ほかに利息・手数料 ${yen(feeOf(m).amount)}`].filter(Boolean).join('・'), a?.loan ? [S.pathOf(S.loanNode()?.id)] : []) : a?.loan && loanCat()), ...(m.type === 'repay' && { side: 'tx', flow: true, sumName: '借金返済', amount: e?.paid ?? m.amount }), ...(m.type === 'more' && { side: 'income', flow: true, sumName: '借入' }), ...(m.type === 'back' && { side: 'income', flow: true, sumName: formOf(a?.form).backName, moved: m.amount - (e?.interest || 0) }), icon: a?.loan ? '🎓' : ic, title: a?.loan ? `${loanName()}の${title}` : title, sub: [a && label(a), m.auto && '自動で記録', m.type === 'refund' && '収支に数えない', m.memo], value: ((v) => (['repay', 'pay', 'buy'].includes(m.type) ? signed(-v) : ['more', 'back', 'sell'].includes(m.type) ? signed(v) : yen(v)))(m.type === 'repay' && e?.paid !== undefined ? e.paid : m.amount), note: m.type === 'back' ? (e?.interest ? g(e.interest, '利息') : g(e?.gain)) : m.type === 'set' ? g(e?.adj, '差') : g(e?.gain), act: m.type === 'value' && priced(a) ? 'values' : 'move-edit' });
    }
    return out.map((e) => ({ ...e, excluded: true, marks: e.marks || [], sub: e.sub.filter(Boolean).join('・') })).sort((a, b) => (a.date !== b.date ? (a.date < b.date ? 1 : -1) : (b.createdAt || 0) - (a.createdAt || 0)));
  }
  const outTags = (e) => (e.marks.length ? h`<span class="s tags">${L.markLabels(S.groups())(e.marks).map((x) => `#${x}`).join(' ')}</span>` : '');
  const outAmt = (e, bare) => h`<span class="amt num">${e.value}${bare ? '' : h`<small>${splitName(e.out)}</small>`}${e.note && h`<small>${e.note}</small>`}</span>`;
  const outBig = (e, date) => { const o = outRow(e); return h`<button class="row" data-a="${e.act}" data-id="${e.id}">${o.c ? catIcon(o.c) : h`<span class="ico plain">${e.icon}</span>`}<span class="mid"><span class="t">${o.title}</span><span class="s">${[date && dateText(e.date, date), o.text].filter(Boolean).join('・')}</span>${outTags(e)}</span>${outAmt(e, !o.c)}</button>`; };
  const outSlim = (e) => { const o = outRow(e); return h`<button class="slim" data-a="${e.act}" data-id="${e.id}"><span class="d num">${Number(e.date.slice(8))}日</span>${o.c ? h`<span class="e" style="--c:${x.color(o.c)}">${o.c.icon}</span>` : h`<span class="e plain">${e.icon}</span>`}<span class="x">${o.text || o.title}${o.text && o.low && h`<small>${o.low}</small>`}</span>${outAmt(e, !o.c && !o.text)}</button>`; };
  const entryRow = (e, date) => e.out ? outBig(e, date) : h`<button class="row" data-a="${e.act}" data-id="${e.id}" data-d="${e.date}"><span class="ico plain">${e.icon}</span><span class="mid"><span class="t">${e.title}</span><span class="s">${[date && dateText(e.date, date), e.sub].filter(Boolean).join('・')}</span></span><span class="amt num ${e.entry === 'income' ? 'plus' : 'moved'}">${e.value}${e.note && h`<small>${e.note}</small>`}</span></button>`;
  // 借金や預け先の名前
  const entryName = (e) => { const a = asset(e.assetId || e.id); return a ? label(a) : e.title; };
  const entrySlim = (e) => e.out ? outSlim(e) : h`<button class="slim" data-a="${e.act}" data-id="${e.id}" data-d="${e.date}"><span class="d num">${Number(e.date.slice(8))}日</span><span class="e plain">${e.icon}</span><span class="x">${e.sub || e.title}${e.sub && h`<small>${e.title}</small>`}</span><span class="amt num ${e.entry === 'income' ? 'plus' : 'moved'}">${e.value}${e.note && h`<small>${e.note}</small>`}</span></button>`;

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
  // from.over は、返済などの記録を開いて、別の区分に変えているとき
  const originOf = (f) => { const t = f.kind === 'mv' && !f.id && f.from?.kind === 'tx' && f.from; return !t ? null : t.id ? { id: t.id, data: S.record(t.id).data, gone: [t.id] } : t.over ? ((p) => ({ id: p.txId, data: p.data, gone: p.gone }))(pieces(t.over)) : null; };
  const swapOf = (f) => originOf(f)?.id || '';
  // 選べる未払い（古い順）と、それぞれの残り。直しているときは、その支払いをする前の残りにする
  function duesOf(f) {
    const from = originOf(f), own = new Set(f.id ? paysOf(S.moves().find((m) => m.id === f.id)).map((m) => m.id) : from ? from.gone : []);
    const at = M.run({ start: S.start(), assets: S.assets(), moves: S.moves().filter((m) => !own.has(m.id)), txs: S.txs().filter((t) => t.due), incomes: [] }, FAR).items;
    return S.txs().filter((t) => t.due && !own.has(t.id) && at.get(t.id)?.left > 0).map((t) => ({ ...dueOf(t.id), left: at.get(t.id).left })).sort((a, b) => (a.date === b.date ? 0 : a.date < b.date ? -1 : 1));
  }
  const leafOf = (tags) => { const c = S.describe({ tags }); return c.subId || c.genreId || c.categoryId; }, catName = (tags) => incOf(S.describe({ tags })).name;
  // 「ここで作る」未払いのもとにする支出。開いた支出か、選んだ未払いか、直しているときは元の支出
  const dueBase = (f) => { const from = originOf(f), pick = !from && [...f.sel].find((id) => S.live(id)), tags = tagsOf(f), own = tags.length && { tags, off: f.off, place: f.place, item: f.item }; return from ? { ...from.data, ...own } : own || (f.id && S.moves().find((m) => m.id === f.id)?.was) || (pick && S.record(pick).data) || null; };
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
    const from = originOf(f), mine = leafOf(tagsOf(f).length ? tagsOf(f) : from?.data.tags || []), v = num(f.expr) || 0;
    if (f.id) {
      const list = paysOf(S.moves().find((m) => m.id === f.id)), fee = payFee(list); list.forEach((m) => f.sel.add(m.assetId)); f.expr = String(sum(list.map((m) => m.amount)) + (fee?.amount || 0));
      const p = payPlan(f); if (p.fee !== (fee?.amount || 0) || p.rows.some((x) => x.off !== list.find((m) => m.assetId === x.id).amount)) { f.manual = '1'; f.fee = text(fee?.amount || 0); list.forEach((m) => { f[`to:${m.assetId}`] = text(m.amount); }); }
    } else if (f.assetId) f.sel.add(f.assetId);
    else if (from || (mine && v)) {
      const list = duesOf(f).filter((a) => a.date <= f.date && leafOf(a.tags) === mine), near = [...list].sort((a, b) => Math.abs(v - a.left) - Math.abs(v - b.left))[0];
      if (near && (Math.abs(v - near.left) <= near.left / 10 || v < near.left)) f.sel.add(near.id); else fitDues(f, list);
      if (!f.sel.size && from) { f.news = ['1']; f['amt:1'] = text(v || ''); f['day:1'] = ''; }
    }
    if (!f.id && !from && !f.sel.size) { const list = duesOf(f); if (list.length === 1) f.sel.add(list[0].id); }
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
  const foot = (f, del = 'mv-del') => h`<div class="sh-foot">${f.id ? h`<button class="btn danger" data-a="${del}">削除</button>` : isOut(f) && !swapOf(f) ? h`<button class="btn" data-a="submit" data-next="1">保存して続ける</button>` : ''}<button class="btn pri" data-a="submit">保存</button></div>`;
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
      if (!f.rows.length) return ''; const n = f.rows.filter((r) => valueOf(r)).length, a = stockGains(S.moves()), b = stockGains(drafted(f)), ys = [...new Set([...a.keys(), ...b.keys()])].filter((y) => (a.get(y) || 0) !== (b.get(y) || 0)).sort();
      return h`${total(`${dayLabel(f.day)}の時価による損益`, signed(sum(f.rows.map((r) => valueOf(r)?.gain || 0))), `${f.rows.length}件のうち${n}件を入力`)}${ys.length ? h`<h2 style="margin:14px 0 4px">保存すると変わる、年ごとの損益</h2><div class="rows" id="changes">${ys.map((y) => line(`${y}年`, signed(b.get(y) || 0), `今は ${signed(a.get(y) || 0)}`))}</div>` : ''}`;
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
    if (f.mt === 'repay') { const left = before(f)?.left || 0, v = num(f.amount), over = repayFee(f, left); if (v === null) return asset(f.assetId) ? total('返す前の残り', yen(left)) : ''; if (over) return h`${total('利息・手数料', yen(over), `借金の残り ${yen(left)}を超えた額です。払った日の実支出${interestTags(f).length ? `（${catName(interestTags(f))}）` : ''}になります`)}${total('返したあとの残り', yen(0))}`; const rest = num(f.left) ?? Math.max(0, left - v), d = left - v - rest; return h`${total('返したあとの残り', yen(rest))}${d > 0 ? h`<p class="sub" style="text-align:right">減った利息など ${signed(d)}</p>` : ''}`; }
    if (f.mt === 'buy' && f.opening) { const c = num(f.amount), p = num(f.price); if (c === null || !f.acct || p === null) return ''; const tax = M.taxOn(f.acct, p - c, rate()); return total('資産に載せる額', yen(p - tax), `見込みの税金 ${yen(tax)}を引いた額`); }
    return '';
  }
  // 借金の残りより多く払った分は、利息・手数料として実支出に分ける（返したあとの残りを自分で入れたときは分けない）
  const repayFee = (f, left) => (left > 0 && num(f.left) === null ? Math.max(0, n0(f.amount) - left) : 0);
  const interestTags = (f) => { const old = f.id && feeOf({ id: f.id, type: 'repay' }); return old ? old.tags : S.node('k19-1') ? S.pathOf('k19-1') : tagsOf(f); };
  // 1株（1口、1万口）の値段で入れたときは、数を掛けて評価額にする。小数も使える
  const dec = (v) => { const t = String(v ?? '').normalize('NFKC').replace(/[,\s¥円]/g, ''); return /^\d+(\.\d+)?$/.test(t) ? Number(t) : null; };
  const priceOf = (r) => { if (!r.per) return num(r.price); const u = dec(r.unit), n = dec(r.qty); return u === null || n === null ? null : Math.round((u * n) / Number(r.per)); };
  const valueSig = (r) => JSON.stringify([priceOf(r), r.per, r.per ? [dec(r.unit), dec(r.qty)] : 0]);
  // 時価を入れられるもの。株式と債券（定期預金と貸付金は、額が決まっているので対象にしない）
  const priced = (a) => a?.type === 'stock' || (a?.type === 'deposit' && [FORMS[1], OLD_FORM].includes(formOf(a.form)));
  const dayLabel = (d) => (d.endsWith('-12-31') ? `${d.slice(0, 4)}年末` : ymd(d));
  // その日の時価の記録。CSVで入れたものは、別の形のIDのことがある
  const valueOn = (id, day) => S.moves().find((m) => m.type === 'value' && m.assetId === id && m.date === day), valueKey = (r) => valueOn(r.id, r.day)?.id || M.valueId(r.id, r.day.endsWith('-12-31') ? r.day.slice(0, 4) : r.day);
  // 同じ日の、ほかの記録より後に計算する
  const valueData = (r) => ({ type: 'value', assetId: r.id, amount: priceOf(r), ...(r.type === 'stock' && { rate: r.rate ?? rate() }), date: r.day, createdAt: Math.max(Date.parse(`${r.day}T00:00:00Z`) + 2 * 864e5, ...[...S.assets(), ...S.moves()].filter((m) => m.date === r.day && m.type !== 'value' && (m.id === r.id || m.assetId === r.id)).map((m) => (m.createdAt || 0) + 1)), ...(r.per && { per: r.per, unit: dec(r.unit), qty: dec(r.qty) }) });
  const edited = (f) => Object.values(f.all).flat().filter((r) => valueSig(r) !== r.sig);
  // 入力中の時価も入れた、動きの一覧
  const drafted = (f) => { const list = edited(f), ids = new Set(list.map(valueKey)); return [...S.moves().filter((m) => !ids.has(m.id)), ...list.filter((r) => priceOf(r) !== null).map((r) => ({ id: valueKey(r), ...valueData(r) }))]; };
  const stocksOnly = (moves) => { const own = S.assets().filter(priced), ids = new Set(own.map((a) => a.id)); return { start: S.start(), assets: own, moves: moves.filter((m) => ids.has(m.assetId)) }; };
  // 年ごとの、株式と債券の損益（時価への修正と、売った分）
  const stockGains = (moves) => { const by = new Map(); for (const e of M.run(stocksOnly(moves), FAR).log) if (e.gain) { const y = e.date.slice(0, 4); by.set(y, (by.get(y) || 0) + e.gain); } return by; };
  const valueOf = (r) => { const v = priceOf(r); if (v === null) return null; const tax = r.type === 'stock' ? M.taxOn(r.acct, v - r.cost, r.rate ?? rate()) : 0; return { tax, book: v - tax, gain: v - tax - r.book }; };
  const valueText = (r) => { const v = valueOf(r); return v ? h`${tri([...(r.per ? [['評価額の合計', yen(priceOf(r))]] : []), ...(r.type === 'stock' ? [['見込みの税金', yen(v.tax ? -v.tax : 0)], ['資産に載せる額', yen(v.book)]] : []), [`${r.day.slice(0, 4)}年の損益（${yen(r.book)}から）`, signed(v.gain)]])}` : ''; };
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
  // 支出と同じ、カテゴリ・お店・品目・メモの欄。返済などは合計に数えないので、カテゴリは任意にして畳んでおく
  const WHERE = { repay: '返済先', pay: '支払先', lend: '預け先', buy: '購入先' };
  const shared = (f) => (isOut(f) ? h`<button class="field fold" data-a="mv-set" data-k="catOpen" data-v="${f.catOpen ? '' : '1'}" aria-expanded="${String(!!f.catOpen)}"><span>カテゴリ</span><span>${f.categoryId ? catName(tagsOf(f)) : f.mt === 'pay' ? '自動（未払いと同じ）' : '任意（探すときに使います）'}<i>${f.catOpen ? '閉じる' : '選ぶ'}</i></span></button>${f.catOpen ? h`${catPicker(f)}${markPicker(f)}` : ''}${goods(f, WHERE[f.mt])}${field('メモ', memoInput(f.memo || ''))}` : '');
  const openForm = (f) => open('deposit').filter((a) => formOf(a.form) === formOf(f.form));
  const debtRow = (f) => (a) => h`<label class="row"><input type="radio" name="debt" data-debt="${a.id}" ${f.assetId === a.id && 'checked'}><span class="mid"><span class="t wrap">${label(a)}</span><span class="s wrap">${ymd(a.date)}${a.lender && a.lender !== a.name ? `・${a.lender}` : ''}${a.monthly ? `・毎月 ${yen(a.monthly)}` : ''}</span></span><span class="amt num">${yen(S.money(FAR).items.get(a.id)?.left || 0)}</span></label>`;
  const mv = {
    value: (f) => h`${field('どれ', h`<span>${label(asset(f.assetId))}</span>`)}${money(f, 'amount', `${ymd(f.date)}の額`)}${note('その日の額です。前の額との差を、利息や値動きとして損益に入れます。預金・現金は動きません。')}`,
    refund: (f) => h`${field('メモ', memoInput(f.memo || ''))}${note('以前の画面で入れた記録です。今は、立替払いも戻った分も、収支や預金・現金に数えません。いらなければ削除してください。')}`,
    borrow: (f) => h`${!f.id && f.loan ? catPicker({ ...f, kind: 'income' }) : f.id ? h`<div class="field marks"><span>カテゴリ</span><div class="chips" role="group" aria-label="借入のカテゴリ">${[['1', loanName()], ['', '奨学金以外']].map(([v, l]) => h`<button data-a="mv-set" data-k="loan" data-v="${v}" aria-pressed="${String((f.loan || '') === v)}">${l}</button>`)}</div></div>` : ''}${borrowForm(f)}${!f.id && f.loan ? note('貸与型は、あとで返すお金です。実収入には数えず、借金として「資産」に残します。返したときは、「支出」の区分「借金返済」で記録します。') : ''}`,
    more: (f) => h`${field('どの借金', h`<span>${label(asset(f.assetId))}</span>`)}${money(f, 'amount', '追加で借りた額')}${dateField(f)}${note('同じ借金の残りと、預金・現金が増えます。奨学金のように、何回かに分けて受け取る借入に使います。')}`,
    repay(f) {
      if (!open('debt').length && !f.id) return none('登録した借金がありません。借りたときに「収入」の「借入」で記録すると、ここで返済を選べます。', 'borrow', '借入を入力');
      const a = asset(f.assetId), auto = !!a?.monthly && !f.id, was = auto && !f.part && monthly(f);
      const list = open('debt'), all = a && !list.some((o) => o.id === a.id) ? [a, ...list] : list;
      return h`<h2 class="dues-h">どの借金</h2><div class="rows">${(f.id && f.id === M.payId(a, f.date.slice(0, 7)) ? [a] : all).map(debtRow(f))}</div>${auto ? pick(f, 'part', [['', '毎月の返済'], ['extra', '繰り上げ返済']]) : ''}${was?.auto ? note(`${md(was.date)}に自動で記録した${yen(was.amount)}を、この金額と日付に置き換えます。`) : auto && !f.part ? note('この月の自動の返済の代わりに記録します。二重にはなりません。') : ''}
        ${shared(f)}${out(f)}${!auto || f.part ? money(f, 'left', '返したあとの残り', '任意。利息が減って、残りの合計が変わったときだけ') : ''}${note('預金・現金と借金の残りが減ります。実支出には数えません。残りより多く払った分だけを、利息・手数料として実支出に分けます。')}`;
    },
    pay(f) {
      const swap = swapOf(f), dues = duesOf(f);
      const p = payPlan(f, dues), base = dueBase(f), kinds = [...new Map(p.rows.map((x) => [leafOf(x.tags), x])).entries()], months = [...new Set(p.rows.filter((x) => L.isDate(x.date)).map((x) => mlabel(x.date.slice(0, 7))))];
      const share = (x) => (f.manual ? money(f, `to:${x.id}`, `「${x.name}」に充てる額`, '', x.set === null ? '古い順' : '') : '');
      const row = (a) => h`<label class="row"><input type="checkbox" data-due="${a.id}" ${f.sel.has(a.id) && 'checked'}><span class="mid"><span class="t wrap">${a.name}</span><span class="s wrap">${ymd(a.date)}・${catName(a.tags)}${a.date > f.date ? h`<br><span class="late">払った日より後の未払いです</span>` : ''}</span></span><span class="amt num">${yen(a.left)}</span></label>`;
      return h`<h2 class="dues-h stay">どの分<small class="num">${p.rows.length ? `${p.rows.length}件を選択中　残りの合計 ${yen(p.left)}` : 'まとめて払ったときは、いくつでも選べます'}</small></h2>
        ${dues.length > 1 ? h`<button class="btn" data-a="due-fit">払った額まで、古い順に選ぶ</button>` : ''}
        ${dueGroups(f, dues).map((g) => h`${g.list.length > 1 ? h`<div class="due-g"><b>${g.name}</b><small>${g.list.length}件 ${yen(sum(g.list.map((a) => a.left)))}</small><button data-a="due-all" data-ids="${g.list.map((a) => a.id).join(' ')}">${g.list.every((a) => f.sel.has(a.id)) ? 'すべて外す' : 'すべて選ぶ'}</button></div>` : ''}<div class="rows">${g.list.map(row)}</div>`)}
        ${f.news.map((k) => h`<div class="due-new"><div class="due-g"><b>ここで作る未払い</b><button data-a="due-cut" data-k="${k}">やめる</button></div>${money(f, `amt:${k}`, '元の額', '手数料や加算額を除いた、本来払う額')}${dateField(f, `day:${k}`, '未払いになった日')}</div>`)}
        ${!dues.length && !f.news.length ? h`<p class="sub">まだ払っていない支出の記録がありません。下のボタンで、元の未払いをここで作れます。</p>` : ''}${h`<button class="btn" style="margin-top:12px" data-a="due-new">＋ 記録がない未払いを${f.news.length ? 'もう1件' : 'ここで'}作る</button>`}${f.news.length ? note(`納付期限など、本来払うはずだった日を入れます。その日の実支出として、カテゴリ「${catName(base?.tags || [])}」で「未払い」を記録し、この支払いと結び付けます。`) : ''}
        ${shared(f)}
        ${months.length ? note(`実支出には、未払いを記録した${months.length > 1 ? 'それぞれの月' : months[0]}に数えています。今回は預金・現金だけが減ります（手数料があれば、その分は今回の実支出になります）。`) : ''}
        ${out(f)}${f.manual ? h`<h2 class="dues-h">内訳<small>空の欄には、残りを古い順に充てます</small></h2>${p.rows.map(share)}${money(f, 'fee', '手数料・加算額', '空なら、余った額を手数料にします')}` : ''}
        ${p.rows.length ? h`<button class="btn" style="margin-top:12px" data-a="mv-set" data-k="manual" data-v="${f.manual ? '' : '1'}">${f.manual ? '内訳を自動に戻す' : '内訳を自分で決める'}</button>` : ''}
        ${kinds.length > 1 ? h`${field('手数料のカテゴリ', h`<select data-f="feeFrom" data-redraw>${option('', p.old ? '今の記録のまま' : '自動（いちばん多く払った分）', f.feeFrom)}${kinds.map(([k, x]) => option(k, catName(x.tags), f.feeFrom))}</select>`)}${note('選んだ分のカテゴリが分かれているので、手数料をどれに入れるかを選べます。')}` : ''}
        ${note('金額には、手数料や加算額も含めて、1回で実際に払った額を入れます。選んだ分の残りを超えた額を、手数料として分けます。')}`;
    },
    waive: (f) => h`${which(f, open('due'), 'どの分')}${line('払わないことにする額', yen(f.id ? num(f.amount) : before(f)?.left || 0), '', 'flat')}${dateField(f)}${note('追納の期限が過ぎたときなどに使います。負債から外し、実収支ではその分を戻します。預金・現金は変わりません。')}`,
    lend: (f) => h`${field('名前', h`<input data-f="name" value="${f.name || ''}" placeholder="例: ${{ bond: 'みほん国債', loan: '友人Aへの貸付' }[formOf(f.form).out] || 'みほん銀行の定期預金'}" autocomplete="off">`)}${dateField(f, 'due', '戻る予定日')}${shared(f)}${note(f.opening ? '登録しても、預金・現金と収支は変わりません。' : `預金・現金から移します。収支では、実支出とは分けて、「${formOf(f.form).outName}」として出します。`)}${note('戻る予定日は任意です。入れると、ホームの「これからの予定」に出します。')}${toValues(f.id)}${past(f)}`,
    back: (f) => (openForm(f).length || f.id ? h`${which(f, openForm(f), 'どれ')}${pick(f, 'part', [['', '全部戻った'], ['some', '一部だけ']])}${line(`${formOf(f.form).name}の残り`, yen(before(f)?.left || 0), '', 'flat')}${out(f)}${note('金額には、税金を引いた後の、受け取った額を入れます。')}${note(f.part ? '一部だけのときは、残りを減らすだけです。利息や損失は、全部戻ったときに計算します。' : `元の額との差は、「利息」として実収入に入れます。元の額より少ないときは損失になります。${formOf(f.form).out === 'bond' ? '満期の前に売ったときも、ここに入れます。' : ''}`)}` : none(`登録した${formOf(f.form).name}がありません。`, formOf(f.form).out, `${formOf(f.form).outName}を入力`)),
    buy: (f) => h`${f.id && !f.opening ? field('銘柄', h`<span>${label(asset(f.assetId))}</span>`) : h`${field('銘柄', h`<input data-f="name" value="${f.name || ''}" list="stocks" placeholder="銘柄や商品の名前" autocomplete="off"><datalist id="stocks">${[...new Set(S.assets().filter((a) => a.type === 'stock').map((a) => a.name))].map((v) => h`<option value="${v}">`)}</datalist>`)}<p class="sub" style="margin-top:12px">口座の種類（必須。税金の見込みに使います）</p>${pick(f, 'acct', Object.entries(ACCT))}`}${shared(f)}${f.opening ? money(f, 'price', '昨年末の時価', '任意。今年買ったものや、分からないときは空のまま') : ''}${out(f)}${f.opening ? '' : note('金額は、手数料も含めて払った額です。')}${note(f.opening ? '時価を入れるまでは、この額を資産に載せます。登録しても、預金・現金と収支は変わりません。' : '同じ銘柄と口座をすでに持っていれば、買い足しになります。収入にも支出にも入りません。')}${f.acct === 'tokutei' ? note(`時価から、利益の${rate()}%を見込みの税金として引きます。`) : f.acct === 'nisa' ? note('NISAは利益に税金がかからないので、見込みの税金は引きません。') : ''}${f.opening ? h`${toValues(f.id)}${past(f)}` : ''}`,
    sell: (f) => (open('stock').length || f.id ? h`${which(f, open('stock'), '銘柄')}${pick(f, 'part', [['', '全部'], ['some', '一部だけ']])}${line('帳簿の額', yen(before(f)?.book || 0), '前の年末に資産へ載せた額か、買った額', 'flat')}${f.part ? h`${money(f, 'held', '持っていた数')}${money(f, 'sold', '売った数')}` : ''}${money(f, 'tax', '引かれた税金', asset(f.assetId)?.acct === 'nisa' ? 'NISAは0円' : '税率から自動で計算。実際の額に直せます')}${out(f)}${note(`金額は、手数料を引いた額です。差額だけを、売った日の利益か損失に入れます。${f.part ? '帳簿の額と買った額は、売った数の割合で分けます。' : ''}`)}` : none('持っている株式や投資信託がありません。', 'buy', '株式購入を入力')),
  };
  const mvTitle = (f) => (swapOf(f) || (f.id && isOut(f)) ? '記録を編集' : f.id ? `${f.opening ? '前からあるもの' : { borrow: '借金', more: '追加の借入', repay: '返済', pay: '支払い', waive: '払わないことにした記録', lend: formOf(f.form).name, back: formOf(f.form).backName, buy: '買った記録', sell: '売った記録', value: 'その日の額', refund: '立替の戻り' }[f.mt]}を編集` : { borrow: '入力', more: '追加の借入を記録', repay: '入力', pay: '入力', waive: '払わないことにする', lend: '入力', back: '入力', buy: '入力', sell: '入力', refund: '入力' }[f.mt]);
  // 区分。はじめは実支出・実収入で、ほかを選ぶと、それに合わせた欄に変わる
  // 立替払いと未払いは支出の印（refund と due）、借入や返済などは資産の動き（mv）として記録する
  const SPLIT = { tx: [['real', '実支出'], ['pay', L.PAY], ['repay', '借金返済'], ['lent', '立替払い'], ...FORMS.map((f) => [f.out, f.outName]), ['buy', '株式購入']], income: [['real', '実収入'], ['borrow', '借入'], ...FORMS.map((f) => [f.back, f.backName]), ['sell', '株式売却']] };
  // 実支出の支払い状況。未払いも実支出に数えるので、区分とは段を分ける。未払い精算は実支出が増えないので、返済と同じ区分にする
  const PAID = Object.entries(L.PAID), OLDS = [[OLD_FORM.out, OLD_FORM.outName], [OLD_FORM.back, OLD_FORM.backName]], splitName = (v) => [...SPLIT.tx, ...SPLIT.income, ...OLDS, ...PAID].find(([k]) => k === v)?.[1] || '', isReal = (v) => ['real', 'due'].includes(v);
  const sideOf = (f) => (f.kind === 'mv' ? (['borrow', 'more', 'back', 'sell'].includes(f.mt) ? 'income' : 'tx') : f.kind), splitOf = (f) => (f.kind === 'mv' ? (f.mt === 'lend' ? formOf(f.form).out : f.mt === 'back' ? formOf(f.form).back : f.mt) : f.refund ? 'lent' : f.flow ? 'flow' : f.due ? 'due' : 'real');
  const SPLIT_NOTE = { lent: '会社などからあとで戻る支出です。実支出の合計には入れず、戻ったときの記録もいりません。現金収支と預金・現金に含めるかは、設定で選べます。', due: `支払いの猶予など、まだ払っていない支出です。預金・現金は減らさず、「資産」の負債に残します。実支出には、この日付の月に数えます。払ったら、区分「${L.PAY}」で記録します。` };
  function splitPick(f) {
    const side = sideOf(f), cur = splitOf(f), saved = f.newId || (f.id && ((f.kind !== 'tx' && !isOut(f)) || f.incomeId)), own = ['real', 'lent', 'due'];
    // 保存済みの支出も、返済や未払い精算などに変えられる（swapOf）。繰り返しやリマインドから開いたもの、給与に結び付いた税金、保存済みの収入は、記録の形が同じものどうしでだけ変えられる。「入れない」は、以前の画面で印を付けた記録にだけ出す
    const list = [...SPLIT[side].filter(([v]) => !saved || own.includes(v)), ...OLDS.filter(([v]) => v === cur), ...(f.flow || f.wasFlow ? [['flow', side === 'income' ? '実収入に入れない' : '実支出に入れない']] : [])];
    return list.length > 1 ? h`<div class="field marks split-pick"><span>区分</span><div class="chips" role="group" aria-label="区分">${list.map(([v, l]) => h`<button data-a="split" data-v="${v}" aria-pressed="${String(v === cur || (v === 'real' && side === 'tx' && isReal(cur)))}">${l}</button>`)}${!saved && !f.id && !f.over && !swapOf(f) && S.assets().some(priced) ? h`<button data-a="values">時価 ›</button>` : ''}</div></div>${side === 'tx' && isReal(cur) ? h`<div class="field marks paid-pick"><span>支払い状況</span><div class="chips" role="group" aria-label="支払い状況">${PAID.map(([v, l]) => h`<button data-a="split" data-v="${v}" aria-pressed="${String(v === cur || (v === 'paid' && cur === 'real'))}">${l}</button>`)}</div></div>` : ''}${f.kind === 'tx' && SPLIT_NOTE[cur] ? note(SPLIT_NOTE[cur]) : ''}` : '';
  }
  const INC_NOTE = { salary: '税金や社会保険料が引かれる前の、総支給額を入れます。引かれた分は「支出」に記録します。', dividend: '税金が引かれる前の額を入れます。引かれた税金は「支出」に記録します。', benefit: '税金の還付は、「支出」の「税金・社会保険料」で「還付」を選んで記録します。', interest: '普通預金の利息などを入れます。定期預金の利息は、「定期預金引き出し」を記録すると自動で分かれます。' };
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
      const from = FROM[f.mt], swap = swapOf(f), can = f.id || !from || f.mt === 'pay' || open(from).length, two = f.expr !== undefined; autoTax(f);
      // 金額、日付、区分の位置は、支出や収入の入力と同じにする
      const top = two && h`${f.id || swap ? '' : kindSeg(sideOf(f))}${amountBox(f)}${dateField(f, 'date', f.opening ? '登録した日' : '日付')}${f.id && !isOut(f) ? '' : splitPick(f)}`;
      return shell(mvTitle(f), h`${top}${swap ? note(`保存すると、開いた記録を「${splitName(splitOf(f))}」に変えます。${/lent|due/.test(splitOf({ ...originOf(f).data, kind: 'tx' })) ? '' : '預金・現金は変わりません。'}`) : ''}${mv[f.mt](f)}`, f.pad ? padKeys() : can ? foot(f) : '', can ? '保存' : '');
    },
    values(f) {
      const filled = f.rows.filter((r) => valueOf(r)).length, box = (r, i, k, l) => h`<label class="field money"><span>${l}</span><input data-v="${i}" data-p="${k}" value="${r[k]}" inputmode="decimal" autocomplete="off" aria-label="${r.name}の${l}"></label>`;
      const row = (r, i) => h`<div class="val"><p class="vh"><b>${r.name}</b><small>買った額 ${yen(r.cost)}${r.last ? `・${dayLabel(r.last.date)}の時価 ${yen(r.last.price)}` : ''}</small></p>
        <div class="seg sm" role="group" aria-label="${r.name}の入れ方">${[['', '評価額の合計'], ['1', '1株・1口の値段'], ['10000', '1万口の値段']].map(([v, l]) => h`<button data-a="val-per" data-i="${i}" data-v="${v}" aria-pressed="${String(r.per === v)}">${l}</button>`)}</div>
        ${r.per ? h`${box(r, i, 'unit', r.per === '1' ? '1株・1口の値段' : '1万口の値段（基準価額）')}${box(r, i, 'qty', '持っている数（株・口）')}` : box(r, i, 'price', '評価額の合計')}<div class="vt">${valueText(r)}</div></div>`;
      const days = valueDays(), head = h`${field('日付', h`<input type="date" data-f="day" data-redraw value="${f.day}" max="${today()}" required>`)}${days.length > 1 || (days.length && days[0][0] !== f.day) ? field('日付を選ぶ', h`<select data-f="jump" data-redraw aria-label="年末か、入力した日から選ぶ">${days.some(([d]) => d === f.day) ? '' : option('', '年末か、入力した日から選ぶ', '')}${days.map(([d, n, k]) => option(d, `${dayLabel(d)}（${k === n ? '入力済み' : k ? `${n}件のうち${k}件入力済み` : '未入力'}）`, f.day))}</select>`) : ''}`;
      if (!f.rows.length) return shell('時価', h`${head}${note(f.day > today() ? '今日より後の日付は入れられません。' : 'この日に持っていた株式や債券はありません。')}`, '', '');
      return shell('時価', h`${head}
        <p class="sub" style="margin:10px 0">${dayLabel(f.day)}に持っていたものです。好きな日付で、何回でも入れられます。前の時価（なければ買った額）との差が、その日の損益になります。一部だけ入れて保存し、残りはあとから続けられます。空にすると、その日の時価を取り消します。</p>
        ${[...Object.entries(ACCT), ['', FORMS[1].name]].map(([k, l]) => { const list = f.rows.map((r, i) => [r, i]).filter(([r]) => (r.acct || '') === k); return list.length ? h`<h2 class="vacct">${l}</h2><div class="vals">${list.map(([r, i]) => row(r, i))}</div>` : ''; })}${out(f)}${note('別の銘柄の損失と相殺して税金が減る分は計算に入れないので、見込みの税金は多めに出ることがあります。')}`, h`<div class="sh-foot"><button class="btn pri" data-a="submit">保存</button></div>`, '');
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
  // 銘柄や債券の画面から、時価へ進むボタン
  const toValues = (id) => (id && priced(asset(id)) ? h`<button class="btn" style="margin-top:14px" data-a="values" data-id="${id}">時価を入れる・直す</button>` : '');
  const bigNum = (l, v) => h`<p class="sub" style="margin-top:10px">${l}</p><p class="num" style="font-size:1.9rem;font-weight:700">${yen(v)}</p>`;
  const btns = (...b) => h`<div class="btns" style="margin-top:18px">${b}</div>`;
  const MOVED = { income: '収入', tx: '支出', debt: '借入', more: '追加の借入', repay: '借金返済', pay: L.PAY, ...Object.fromEntries(ALL_FORMS.flatMap((f) => [[f.out, f.outName], [f.back, f.backName]])), buy: '株式購入', sell: '株式売却', set: '実際の額に合わせた分' };
  const details = {
    cash() {
      const st = S.start(), first = `${today().slice(0, 7)}-01`, prev = S.money(L.addDays(first, -1)), s = now(), by = new Map();
      for (const e of s.log) if (e.date >= first && e.cash) { const k = e.kind === 'open' ? (e.r.type === 'deposit' ? formOf(e.r.form).out : e.r.type) : e.kind === 'back' ? formOf(e.form).back : e.kind; by.set(k, (by.get(k) || 0) + e.cash); }
      return ['預金・現金', h`${bigNum('今の額', s.cash)}<h2 style="margin:18px 0 6px">${Number(first.slice(5, 7))}月の動き</h2><div class="rows">${line(prev.started ? `${Number(L.addDays(first, -1).slice(5, 7))}月末` : `${ymd(st.date)}の始まり`, yen(prev.started ? prev.cash : st.cash))}${Object.keys(MOVED).filter((k) => by.has(k)).map((k) => line(MOVED[k], signed(by.get(k)), k === 'tx' ? (lentIn() ? '立替払いも含む' : '立替払いは除く') : ''))}</div>${note(`${ymd(st.date)}の0円から、すべての記録で計算しています。カードで払った分は、使った日に引いています。そのため、まだ引き落とされていない分だけ、通帳の残高より少なく見えます。`)}${folded('以前の画面で入れた記録', entries().filter((e) => ['set', 'refund'].includes(e.type)).map((e) => entryRow(e, true)))}`];
    },
    deposits(f) { const k = ALL_FORMS.find((o) => o.out === f.v) || FORMS[0], list = open('deposit').filter((a) => formOf(a.form) === k); return [k.name, h`${bigNum('合計（残り）', byForm(now(), k))}<div class="rows" style="margin-top:8px">${list.map((a) => h`<button class="row" data-a="asset-edit" data-id="${a.id}"><span class="mid"><span class="t">${a.name}</span><span class="s wrap">${ymd(a.date)}から${a.due ? `・戻る予定 ${ymd(a.due)}` : ''}</span></span><span class="amt num">${yen(item(a.id).left)}</span></button>`)}</div>${folded('全部戻ったもの', S.assets().filter((a) => a.type === 'deposit' && formOf(a.form) === k && a.date <= today() && !(item(a.id)?.left > 0)).map((a) => doneRow(a, 'asset-edit', `${ymd(a.date)}に${yen(a.amount)}`)))}${note(k.old ? '前の版で「そのほか」を選んだ記録です。種類は、記録を開いて「区分」から選び直せます。' : `「入力」の区分「${k.outName}」と「${k.backName}」で記録します。`)}`]; },
    stocks() {
      const list = open('stock');
      return ['株式・投資信託', h`${bigNum('資産に載せている額', now().stock)}<div class="rows" style="margin-top:8px">${list.map((a) => { const i = item(a.id); return h`<button class="row stock" data-a="asset-edit" data-id="${a.id}"><span class="top"><b>${a.name}</b><span class="tagx">${ACCT[a.acct]}</span></span><span class="s">買った額 ${yen(i.cost)}</span>${i.price ? tri([[`${i.valued.endsWith('-12-31') ? `${i.valued.slice(0, 4)}年末` : ymd(i.valued)}の時価`, yen(i.price)], ['見込みの税金', yen(i.tax ? -i.tax : 0)], [i.book === i.price - i.tax ? '差し引いた額' : '差し引いた額（その後の買い足しも含む）', yen(i.book)]]) : tri([['いま載せている額', yen(i.book)]])}</button>`; })}</div>${folded('全部売ったもの', S.assets().filter((a) => a.type === 'stock' && !list.includes(a)).map((a) => doneRow(a, 'asset-edit', '')))}<div class="sumline" style="margin-top:14px"><span>見込みの税率</span><b class="num">${rate()}%</b><button class="btn sm" data-a="rate">変える</button></div>${note('銘柄を押すと、これまでの記録と年末の時価を直せます。購入、売却、時価は「入力」から記録します。時価は、好きな日付で何回でも入れられます。')}${note('時価を入れるまでは、買った額のままです。時価を入れると、前の時価（なければ買った額）との差を、その日の損益に入れます。')}`];
    },
    due(f) {
      const a = asset(f.id), left = item(f.id)?.left || 0, list = duePays(f.id).sort((q, r) => (q.date < r.date ? 1 : -1));
      return [a.name, h`${bigNum('まだ払っていない額', left)}<div class="rows" style="margin-top:8px">${line('元の支出', yen(a.amount), ymd(a.date))}</div>${btns(left ? h`<button class="btn" data-a="mv" data-v="waive" data-id="${a.id}">払わないことにした</button>` : '', h`<button class="btn" data-a="due-edit" data-id="${a.id}">元の支出を直す</button>`)}${left ? note(`払ったときは、「入力」の区分「${L.PAY}」で記録します。`) : ''}${list.length ? h`<h2 style="margin:20px 0 6px">これまでの記録</h2><div class="rows">${list.map((m) => h`<button class="row" data-a="move-edit" data-id="${m.id}"><span class="mid"><span class="t">${ymd(m.date)}</span><span class="s">${m.type === 'waive' ? '払わないことにした' : '払った（手数料を除く）'}</span></span><span class="amt num">${yen(m.amount)}</span></button>`)}</div>` : ''}`];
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
    const from = originOf(f), swap = from?.id || '', orig = from && from.data, made = [];
    let id = f.id || (swap ? `${f.mt === 'repay' ? 'repay' : `swap-${f.mt}`}-${swap}` : S.uid());
    // 支出を置き換えるときは、元の支出の内容を was に残し、元の支出の削除と一緒に保存する
    // カテゴリ・お店・品目・メモは、支出と同じ名前で持つ
    const put = async (rows) => {
      if (isOut(f)) rows = rows.map((r) => {
        if (r.id !== id) return r; const { memo: _, ...d } = r.data, was = orig || d.was, tags = tagsOf(f), t = { place: (f.place || '').trim(), item: (f.item || '').trim(), memo: (f.memo || '').trim() };
        return { ...r, data: { ...d, ...(was && { was }), ...(was || Object.values(t).some(Boolean) ? t : {}), ...(tags.length && { tags, ...(f.off?.length && { off: f.off }) }) } };
      });
      if (!from) return S.put(rows);
      const list = [...made, ...rows], ids = new Set(list.map((r) => r.id)); f.undo = await swapPut([...list, ...from.gone.filter((g) => !ids.has(g)).map(dropped)]);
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
      if (p.rows.some((x) => x.fresh && !x.tags.length)) return stop('ここで作る未払いのカテゴリを選んでください');
      id = head.id; const gone = old.filter((m) => !rows.some((r) => r.id === m.id)).map((m) => ({ ...S.record(m.id), updatedAt: undefined, deleted: true }));
      await put([...(from ? [] : made), ...rows, ...fees, ...gone]); toast('保存しました'); return true;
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
      const rows = [{ id, kind: 'move', data }];
      if (f.mt === 'repay') {
        const left = before(f)?.left || 0, over = repayFee(f, left), old = feeOf({ id, type: 'repay' }), { id: _, ...fee } = old || {}; if (!left && !f.id) return stop('この借金の残りはもうありません。利息や手数料だけなら、実支出に記録してください');
        if (over) data.amount = left; if (over || old) rows.push({ id: `fee-${id}`, kind: 'tx', data: { ...(old ? fee : { type: 'payment', place: (f.place || '').trim(), item: '利息・手数料', memo: label(a), excluded: false, createdAt }), tags: interestTags(f), amount: over || fee.amount, date: f.date }, deleted: !over });
      }
      await put(rows);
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
      const done = await saveMv(f); if (done && f.undo) toast(`「${splitName(splitOf(f))}」に変えました`, { label: '元に戻す', fn: async () => { await f.undo(); render(true); } });
      return done;
    },
    async values(f) {
      const list = edited(f); if (!list.length) return stop('変わったところがありません');
      for (const r of Object.values(f.all).flat()) { if (r.per ? r.unit !== '' && priceOf(r) === null : r.price !== '' && !okMoney(r.price, `${r.name}の時価`, true)) return r.per ? stop(`${r.name}（${dayLabel(r.day)}）の値段と数を、両方とも入力してください`) : false; }
      const ids = list.filter((r) => priceOf(r) === null).map(valueKey);
      await S.put([...list.filter((r) => priceOf(r) !== null).map((r) => ({ id: valueKey(r), kind: 'move', data: valueData(r) })), ...ids.filter((id) => S.record(id)).map((id) => ({ ...S.record(id), updatedAt: undefined, deleted: true }))]);
      const rest = f.rows.filter((r) => priceOf(r) === null).length; toast(rest ? `保存しました。${dayLabel(f.day)}の残り${rest}件は、あとから続けられます` : '時価を保存しました'); return true;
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
  // 引き出しは、どの預け先かが決まっていれば、その種類にする
  const blank = (mt, o = {}) => (mt === 'back' && (o.assetId || o.form) ? blankOf(mt, { ...o, form: asset(o.assetId)?.form || o.form, assetId: o.assetId || openForm(o)[0]?.id }) : blankOf(mt, o));
  const blankOf = (mt, o) => (mt === 'pay' ? payInit : (f) => f)({ kind: 'mv', mt, amount: '', date: inputDate(), name: '', day: today().slice(8).replace(/^0/, ''), form: FORMS[0].form, part: '', opening: '', acct: '', assetId: FROM[mt] && mt !== 'pay' && !o.assetId ? open(FROM[mt])[0]?.id : undefined, ...(BIG.includes(mt) && { expr: String(num(o.amount) ?? ''), pad: touch && !o.id && !o.expr && num(o.amount) === null }), ...o });
  const detail = (of) => (d) => openSheet({ kind: 'detail', of, id: d.id, v: d.v });
  // その日に持っていたものと、入力済みの時価。数は、前に入れたものがあれば先に入れておく
  function valueRows(day, moves = S.moves()) {
    return M.holdAt({ ...stocksOnly(moves), txs: [], incomes: [] }, day).filter((i) => asset(i.id)).map((i) => {
      const a = asset(i.id), d = valueOn(i.id, day), old = moves.filter((m) => m.type === 'value' && m.assetId === i.id && m.date < day).sort((p, q) => (p.date < q.date ? 1 : -1))[0], from = d || old;
      const r = { ...a, cost: i.cost ?? a.amount, book: i.type === 'stock' ? i.book : i.left, day, last: old && { date: old.date, price: old.amount }, per: from?.per || '', price: d && !d.per ? text(d.amount) : '', unit: d?.per ? text(d.unit) : '', qty: from?.per ? text(from.qty) : '', ...(d && { rate: d.rate }) };
      return { ...r, sig: valueSig(r) };
    });
  }
  // 日付を変えても、入力中の額は残す。前の日の時価を直していれば、その結果から計算する
  function openDay(f, day) {
    f.day = day; const now = L.isDate(day) && day <= today() ? valueRows(day, drafted(f)) : [], old = f.all[day];
    f.rows = old ? now.map((n) => { const r = old.find((i) => i.id === n.id); return r ? { ...r, cost: n.cost, book: n.book, last: n.last } : n; }) : now; if (f.rows.length) f.all[day] = f.rows;
  }
  // すぐ選べる日付。持っていた年の年末（書類が届く翌年の2月から）と、時価を入れた日。[日付, 持っていた数, 入力済みの数] で、新しい順
  function valueDays() {
    const last = Number(today().slice(0, 4)) - (today().slice(5) >= '02-01' ? 1 : 2), first = Number(S.start().date.slice(0, 4)), l = { ...stocksOnly(S.moves()), txs: [], incomes: [] }, vals = l.moves.filter((m) => m.type === 'value');
    const days = new Set([...Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => `${last - i}-12-31`), ...vals.map((m) => m.date)]);
    return [...days].sort().reverse().map((d) => { const own = M.holdAt(l, d); return [d, own.length, own.filter((i) => vals.some((m) => m.assetId === i.id && m.date === d)).length]; }).filter(([, n]) => n);
  }
  const incomeForm = (o = {}) => ({ kind: 'income', ...(S.node('n01-1') ? { categoryId: S.node('n01-1').path[0], genreId: S.node('n01-1').path[1] || null } : {}), subId: null, expr: '', date: inputDate(), memo: '', pad: touch && !o.expr, ...o });
  // 支出と収入、借入と返済を切り替えても、入れた金額と日付は残す
  const keep = () => { const f = form(); return { date: f?.date && L.isDate(f.date) ? f.date : inputDate(), expr: f?.expr || '', memo: f?.memo || '' }; };
  const keepTx = () => { const { place = '', item = '', categoryId = null, genreId = null, subId = null, own = [], off = [] } = form(); return { ...keep(), place, item, categoryId, genreId, subId, own, off }; };
  // 保存してある返済などを、支出の入力の形にする。保存すると、over の記録と置き換わる
  function overForm(f) { const { data } = pieces(f.id), { tags, off, amount, date, ...rest } = data, c = S.describe({ tags, off }); return { ...x.blankTx(), ...rest, categoryId: c.categoryId, genreId: c.genreId, subId: c.subId, own: c.own || [], off: c.off || [], over: f.id, mt: f.mt, refundSet: true, pad: false }; }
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
    // 保存してある記録も、どの区分からでも変えられる
    split: (d) => {
      const f = form(), v = d.v === 'paid' ? 'real' : d.v, side = sideOf(f), cur = splitOf(f), mark = { refund: v === 'lent' ? 'wait' : '', due: v === 'due', flow: v === 'flow', refundSet: true, refundAuto: false };
      if (v === cur || (d.v === 'real' && side === 'tx' && isReal(cur))) return;
      if (v === 'borrow' && f.kind === 'income' && S.loanNode()?.path[0] === f.categoryId) return toLoan();
      const to = L.MOVE_OF[v]; if (f.kind === 'mv' && f.mt === 'lend' && to?.mt === 'lend') { f.form = to.form; return drawSheet(); } // 種類を変えるだけなので、記録は同じまま
      if (f.id && f.kind === 'mv' && f.mt === 'lend' && S.moves().some((m) => m.assetId === f.id)) return toast('引き出しなどの記録があるので、変えられません。先にそちらを削除してください');
      const from = f.kind !== 'mv' ? f : f.id ? overForm(f) : f.from, k = side === 'tx' ? keepTx() : keep(); mark.wasFlow = !!(from?.flow || from?.wasFlow);
      if (!['real', 'lent', 'due', 'flow'].includes(v)) {
        const t = from?.kind === 'tx' && (from.id || from.over) ? from : null; if (t?.id && duePays(t.id).length) return toast('この未払いには支払いの記録があるので、変えられません');
        if (t?.over && t.mt === (to?.mt || v)) { actions[to ? 'asset-edit' : 'move-edit']({ id: t.over }); Object.assign(form(), k, to && { form: to.form }); return drawSheet(); }
        openSheet(blank(to?.mt || v, { ...k, from, ...(to && { form: to.form }), ...(side === 'tx' && { name: k.item || k.place || '' }), ...(t && { pad: false }), ...(v === 'borrow' && { lender: from?.payer || '' }) })); return;
      }
      if (f.kind !== 'mv') { Object.assign(f, mark, { pad: false }); return drawSheet(); }
      openSheet({ ...(from || (side === 'tx' ? x.blankTx() : incomeForm())), ...k, ...(side === 'tx' && mark), pad: touch && !f.expr && !from?.id && !from?.over });
    },
    'income-edit': (d) => { const t = S.incomes().find((i) => i.id === d.id); if (!t) return; const { gift, ...o } = t; if (gift) delete o.flow; openSheet({ kind: 'income', ...o, expr: String(t.amount) }); },
    'inc-del': () => {
      const f = form(), cuts = S.deductions(f.id), ids = [f.id, ...cuts.map((t) => t.id)];
      const go = async () => { closeSheet(); await S.remove(ids); render(true); toast('削除しました', { label: '元に戻す', fn: async () => { await S.restoreDeleted(ids); render(true); } }); };
      if (cuts.length) confirmSheet('この収入を削除しますか？', `一緒に記録した税金や社会保険料の支出${cuts.length}件（${yen(sum(cuts.map((t) => t.amount)))}）も消えます。`, '削除する', go); else return go();
    },
    mv: (d) => openSheet(blank(L.MOVE_OF[d.v]?.mt || d.v, { ...(L.MOVE_OF[d.v] && !d.id && { form: L.MOVE_OF[d.v].form }), ...(d.id && { assetId: d.id }), ...(d.p && { part: d.p }) })),
    'loan-seen': async () => { await S.setSetting('loanSeen', true); render(true); },
    'loan-keep': async () => { await S.setSetting('loanKeep', true); closeSheet(); render(true); toast('支出のまま残しました'); },
    'loan-pays': () => { const list = loanPays(); if (!list.length) return; const f = { kind: 'loan-pays', list, to: S.assets().find((a) => a.type === 'debt' && a.loan).id, sel: new Set(list.filter((t) => t.sure).map((t) => t.id)) }; loanMoves(f).over.forEach((r) => f.sel.delete(r.id.slice(6))); openSheet(f); },
    'due-all': (d) => { const f = form(), ids = d.ids.split(' '), on = !ids.every((i) => f.sel.has(i)); ids.forEach((i) => f.sel[on ? 'add' : 'delete'](i)); drawSheet(); },
    'due-fit': () => { const f = form(); if (!num(f.expr)) return toast('先に、払った額を入れてください'); fitDues(f, duesOf(f).filter((a) => a.date <= f.date)); drawSheet(); if (!f.sel.size) toast('いちばん古い未払いの残りより、払った額が少なくなっています。払った分を選んでください'); },
    // 毎月の分を続けて作れるように、2件目からは同じ額と翌月の日付を入れておく
    'due-new': () => {
      const f = form(); if (!dueBase(f)?.tags?.length) { f.catOpen = '1'; drawSheet(); return toast('先に、下の「カテゴリ」を選んでください'); }
      const last = f.news.at(-1), k = String(Number(last || 0) + 1), day = last && f[`day:${last}`], next = L.isDate(day) ? L.addMonths(day.slice(0, 7), 1) : '', end = next && L.periodRange(next).end; f.news.push(k); f[`amt:${k}`] = last ? f[`amt:${last}`] : '';
      f[`day:${k}`] = next ? (day === L.periodRange(day.slice(0, 7)).end || `${next}-${day.slice(8)}` > end ? end : `${next}-${day.slice(8)}`) : ''; drawSheet();
    },
    'due-cut': (d) => { const f = form(); f.news = f.news.filter((k) => k !== d.k); drawSheet(); },
    'mv-set': (d) => { const f = form(); f[d.k] = d.v; autoTax(f); drawSheet(); },
    'mv-del': () => {
      const f = form(), a = asset(f.id), move = !a && S.moves().find((m) => m.id === f.id), pays = f.mt === 'pay' ? paysOf(move) : move ? [move] : [], fee = move && feeOf(move), ids = a ? [a.id, ...S.moves().filter((m) => m.assetId === a.id).flatMap((m) => [m.id, feeOf(m)?.id].filter(Boolean)), ...[`int-${a.id}`].filter((i) => S.record(i) && !S.record(i).deleted)] : pays.length ? [...pays.map((m) => m.id), ...(fee ? [fee.id] : [])] : [f.id];
      const go = async () => { closeSheet(); await S.remove(ids); render(true); toast('削除しました', { label: '元に戻す', fn: async () => { await S.restoreDeleted(ids); render(true); } }); };
      if (a && ids.length > 1) confirmSheet(`「${label(a)}」を削除しますか？`, `これまでの返済や借り足し、売買などの記録${ids.length - 1}件も消え、預金・現金の計算からも外れます。返し終わったときや売ったときは、削除せずに「返した」「売った」を記録してください。`, '削除する', go); else return go();
    },
    'asset-edit': (d) => { const a = asset(d.id); if (!a) return;
      if (a.type === 'stock') { if (a.opening) openSheet(blank('buy', { ...a, opening: '1', amount: text(a.opening.cost), price: text(a.opening.price) })); else openSheet({ kind: 'stockname', id: a.id, name: a.name, acct: a.acct }); }
      else openSheet(blank(a.type === 'debt' ? 'borrow' : 'lend', { ...a, ...(a.type === 'deposit' && formParts(a)), loan: a.loan ? '1' : '', amount: text(a.got ?? a.amount), planned: !!a.monthly, interest: text(a.got !== undefined && a.amount > a.got ? a.amount - a.got : ''), monthly: text(a.monthly || ''), day: text(a.day || 1), opening: a.opening ? '1' : '' })); },
    'move-edit': (d) => { const m = S.moves().find((i) => i.id === d.id); if (!m) return; if (m.type === 'set') return confirmSheet('実際の額に合わせた記録', `${ymd(m.date)}に、預金・現金を${yen(m.amount)}に合わせました。取り消すと、合わせる前の計算に戻ります。`, '取り消す', async () => { await S.remove([m.id]); render(true); }); const one = m.type === 'pay' ? paysOf(m).find((o) => o.was || o.tags || o.place || o.memo) || paysOf(m)[0] : m, more = m.type === 'repay' && feeOf(m)?.amount || 0; openSheet(blank(m.type, { ...one, ...(OUTS.includes(m.type) && formParts(one)), amount: text(m.amount + more), left: text(m.left), tax: text(m.tax), taxSet: true, held: text(m.held), sold: text(m.sold), part: m.part || m.held ? 'some' : '' })); },
    // 知らせから開いたときは、まだ入れていない年末。入力の途中なら、そこで選んだ日付
    values: (d) => {
      const cur = form()?.date, day = d.d || (d.due && S.valuesDue() ? `${S.valuesDue().year}-12-31` : L.isDate(cur) && cur <= today() && !d.id ? cur : today());
      const f = { kind: 'values', all: {} }; openDay(f, day); openSheet(f);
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
    if (el.dataset.debt) { f.assetId = el.dataset.debt; return drawSheet(); }
    if (el.dataset.due) { el.checked ? f.sel.add(el.dataset.due) : f.sel.delete(el.dataset.due); if (el.checked) f.news = f.news.filter((k) => f[`day:${k}`]); return drawSheet(); } // 今ある未払いを選んだら、書きかけの「ここで作る」は外す
    if (el.dataset.loan) { el.checked ? f.sel.add(el.dataset.loan) : f.sel.delete(el.dataset.loan); return drawSheet(); }
    if (f.kind === 'values' && ['day', 'jump'].includes(el.dataset.f)) { if (el.value) openDay(f, el.value); return drawSheet(); }
    if (f.kind === 'values' && el.dataset.v) { const r = f.rows[el.dataset.v]; r[el.dataset.p] = el.value; el.closest('.val').querySelector('.vt').innerHTML = valueText(r).toString(); }
    else if (el.dataset.f === 'assetId') f.taxSet = false; // 銘柄を選び直したら、税金も計算し直す
    else if (!('live' in el.dataset) && el.dataset.f !== 'expr') return;
    if (el.dataset.f === 'tax') f.taxSet = el.value !== ''; else autoTax(f);
    const o = document.querySelector('#out'); if (o) o.innerHTML = h`${live(f)}`.toString();
  }

  // 入力し終えた金額に、3桁ごとの区切りを付ける
  function tidyNumber(el) { const f = form(), k = el.dataset.f; if (!f || f.kind === 'rate' || el.type === 'date' || !(k || el.dataset.v) || !el.closest('.money')) return; if (el.dataset.v && el.dataset.p !== 'price') { const d = dec(el.value); if (d !== null) f.rows[el.dataset.v][el.dataset.p] = el.value = d.toLocaleString('ja-JP', { maximumFractionDigits: 6 }); return; } const v = num(el.value); if (v === null) return; el.value = v.toLocaleString('ja-JP'); if (el.dataset.v) f.rows[el.dataset.v].price = el.value; else f[k] = el.value; }

  // ---------- 保存していない変更の一覧に出す文字 ----------
  const seen = (d) => { const p = partsOf(d); return [['カテゴリ（探す用）', p.tags.length ? catName(p.tags) : ''], ['お店', p.place], ['品目', p.item], ['メモ', p.memo]]; };
  const facts = {
    income: (d) => [['カテゴリ', incOf(S.describe(d)).name], ['支払元', d.payer], ['名目', d.about], ['総額の決め方', d.est ? '手取りから逆算' : d.given ? '総額を入力' : ''], ['金額', yen(d.amount)], ['日付', d.date?.replace(/-/g, '/')], ['区分', d.flow ? '実収入に入れない' : '実収入'], ['メモ', d.memo]],
    asset: (d) => [['名前', d.name], ['カテゴリ', d.type === 'debt' ? (d.loan ? loanName() : '奨学金以外') : ''], ['金額', d.type === 'stock' ? (d.opening ? yen(d.opening.book) : '') : yen(d.amount)], ['日付', d.date?.replace(/-/g, '/')], ['口座', ACCT[d.acct]], ['借入元', d.lender], ['毎月の返済', d.monthly ? `${dayName(d.day)}に${yen(d.monthly)}` : ''], ['戻る予定', d.due?.replace(/-/g, '/')], ...seen(d)],
    move: (d) => [['金額', yen(d.amount)], ['日付', d.date?.replace(/-/g, '/')], ['税金', d.tax ? yen(d.tax) : ''], ['残り', d.left !== undefined ? yen(d.left) : ''], ...seen(d)],
  };
  const changeTitle = (kind, d) => (kind === 'income' ? incOf(S.describe(d)).name : kind === 'asset' ? `${{ debt: '借金', deposit: formOf(d.form).name, stock: '株式' }[d.type]}: ${d.name}` : `${{ more: '追加の借入', repay: '借金返済', pay: L.PAY, waive: '払わないことにした分', back: formOf(asset(d.assetId)?.form).backName, buy: '株式購入', sell: '株式売却', value: '時価', set: '実際の額に合わせた', refund: '立替が戻った' }[d.type]}${asset(d.assetId) ? `: ${asset(d.assetId).name}` : ''}`);
  return { toLoan, leaveLoan, trends, splitPick, entryName, recorded, isPay, dedId, put, stop, num, n0, money, note, line, views, sheets, actions, submits, input, tidyNumber, entries, entryRow, entrySlim, kindSeg, dueText, duePays, dueTrail, toTx, words, isOut, giftSum, hero, result, notices, waiting, worthCard, planCard, facts, changeTitle };
}
