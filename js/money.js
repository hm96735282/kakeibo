// 収入と、資産・借金の計算。画面や保存に依存しない
//
// 記録の形（どれも { id, date, createdAt, … }）
//   income: { type, amount, memo, stockId }        収入。配当や給与の税金は、別の支出の記録（incomeId あり）として持つ
//   asset:  借金   { type: 'debt', name, lender, amount: これから払う合計, monthly, day, payFrom, opening }
//           預けた { type: 'deposit', form, name, amount, due, opening }
//           株式   { type: 'stock', name, acct: 'nisa' | 'nisaG' | 'nisaT' | 'tokutei', opening: { cost, book } | なし }
//   move:   同じ借金に借り足した、同じ債券を買い足した { type: 'more', assetId, amount, qty: 債券の額面 }
//           返した { type: 'repay', assetId, amount, left: 返したあとの残り（指定したときだけ） }
//           戻った { type: 'back', assetId, amount, part, held, sold }（held と sold は、債券の一部が償還されたときの額面）     買った { type: 'buy', assetId, amount }
//           売った { type: 'sell', assetId, amount, tax, held, sold }（held と sold は一部だけのとき）
//           株数だけが増えた { type: 'shares', assetId, amount: 0, qty, why: 'split' 株式分割 | 'moved' 移管 }  額は動かない
//           時価   { type: 'value', assetId, amount, rate }（預けたお金や債券では、年末の額。rate なし）    合わせた { type: 'set', amount: 実際の額 }（以前の画面で入れたものだけ。口座の残高は入力しない）
// start: { date, at, cash }  使い始めた日と、そのときの「預金・現金」
// 立替払い（refund の付いた支出）は、行われなかったものとして数えない。戻った分は記録しない。
// lent: true なら（設定で「自己負担」を選んだとき）ふつうの実支出として数え、預金・現金と純資産から引く。どちらでも、あとで戻る資産としては数えない
//           払った { type: 'pay', assetId: 支出のID, amount: 元の額のうち払った分, part }  手数料は別の支出（fee-<ID>）にする
//           払わないことにした { type: 'waive', assetId: 支出のID, amount }
// due: true の支出は、まだ払っていない。預金・現金は減らさず、同じ額の負債（type: 'due'）にする
// flow: true は、実収入・実支出に入れない印（以前の画面で「出入りだけ」としたもの。今の画面では付けない）
// opening の付いた資産・借金は、前からあったもの。登録しても、預金・現金は動かない
import { addMonths, periodRange } from './lib.js';
import { formOf } from './names.js';
import { dueDates } from './schedule.js';

// 払った額 paid を、選んだ未払い rows（古い順。left は残り、set は自分で決めた額か null）に割り当てる
// fee を決めていなければ、残りの合計を超えた分を手数料にする。over は、どこにも充てていない額（足りなければマイナス）
export function spread(rows, paid, fee = null) {
  let pool = paid - (fee || 0) - rows.reduce((n, r) => n + (r.set ?? 0), 0);
  const offs = rows.map((r) => {
    if (r.set !== null && r.set !== undefined) return r.set;
    const v = Math.min(r.left, Math.max(0, pool));
    pool -= v;
    return v;
  });
  const more = fee === null && pool > 0 ? pool : 0;
  return { offs, fee: fee ?? more, over: pool - more, rest: rows.reduce((n, r, i) => n + r.left - offs[i], 0) };
}
export const RATE = 20.315; // 上場株式などの利益と配当にかかる税率（%）。所得税など15.315%と住民税5%
const floor = (n) => Math.floor(n + 1e-6);
// 年末の時価から引く、見込みの税金。もうけがないときと、NISAは0
export const taxOn = (acct, gain, rate = RATE) => (/^nisa/.test(acct || '') ? 0 : floor((Math.max(0, gain) * rate) / 100));

// 日付の順。同じ日は、記録を作った順
const byTime = (a, b) => (a.date !== b.date ? (a.date < b.date ? -1 : 1) : (a.at || 0) - (b.at || 0));

// 含めない記録が、預金・現金をいくら動かしていたか
const moved = (kind, r, a) => {
  if (kind === 'more') return a?.type === 'deposit' ? -r.amount : r.amount;
  if (kind === 'income' || kind === 'back') return r.amount;
  if (kind === 'sell') return r.amount - (r.tax || 0);
  return kind === 'buy' || (kind === 'tx' && !r.due && !r.refund) || (kind === 'open' && !r.opening) ? -r.amount : 0;
};
// seen: 設定で含めない記録（hide）を、なかったものとして数える。付けなければ、すべて数える
// until までの動きを順にたどり、残高と、動きの一覧（log）を返す
export function run({ start, txs = [], incomes = [], assets = [], moves = [], lent = false, seen = false }, until) {
  const s = { cash: start?.cash || 0, gone: 0, items: new Map() },
    log = [];
  if (!start || until < start.date) return { ...s, started: false, log, ...totals(s) };
  const from = { date: start.date, at: start.at };
  const items = new Map(assets.map((a) => [a.id, a]));
  const events = [
    ...txs.filter((t) => !t.excluded).map((t) => ({ kind: 'tx', date: t.date, at: t.createdAt, r: t })),
    ...incomes.map((t) => ({ kind: 'income', date: t.date, at: t.createdAt, r: t })),
    ...assets.filter((a) => a.type !== 'stock' || a.opening).map((a) => ({ kind: 'open', date: a.date, at: a.createdAt, r: a })),
    ...moves.map((m) => ({ kind: m.type, date: m.date, at: m.createdAt, r: m })),
  ]
    .filter((e) => e.date <= until && byTime(e, from) >= 0)
    .sort(byTime);
  const it0 = (id) => s.items.get(id);
  const stock = (id) => {
    if (!s.items.has(id)) s.items.set(id, { id, type: 'stock', cost: 0, book: 0 });
    return s.items.get(id);
  };
  for (const { kind, date, r } of events) {
    // cash: 預金・現金の増減, inc・exp: 収入と支出, gain: 損益, adj: 合わせた分, open: あとから登録した分
    const e = { date, kind, r, cash: 0, inc: 0, exp: 0, gain: 0, adj: 0, open: 0 },
      a = items.get(r.assetId),
      it = s.items.get(r.assetId);
    if (r.hide && seen) {
      s.gone += moved(kind, r, a);
      continue;
    } // 設定で含めない仕送りや証券会社との取引。なかったものとし、除いた預金・現金の合計だけを残す
    if (a?.type === 'deposit') e.form = a.form;
    if (kind === 'tx' && r.due) {
      e.exp = r.amount;
      s.items.set(r.id, { id: r.id, type: 'due', left: r.amount });
    } else if (kind === 'tx') {
      if (r.refund && !lent) continue;
      e.cash = -r.amount;
      e.exp = r.amount;
    } else if (kind === 'income') {
      e.cash = e.inc = r.amount;
    } else if (kind === 'refund')
      continue; // 以前の画面で入れた「立替の戻り」。立替払いを数えないので、戻りも数えない
    else if (kind === 'open') {
      if (r.type === 'stock') {
        Object.assign(stock(r.id), { cost: r.opening.cost, book: r.opening.book });
        e.open = r.opening.book;
      } else {
        s.items.set(r.id, { id: r.id, type: r.type, left: r.amount + (it0(r.id)?.left || 0) }); // 先の日付の借り足しがあれば合わせる
        const sign = r.type === 'debt' ? 1 : -1;
        if (r.opening) e.open = -sign * r.amount;
        else e.cash = sign * r.amount;
      }
    } else if (kind === 'set') {
      e.cash = e.adj = r.amount - s.gone - s.cash;
    } else if (kind === 'pay' || kind === 'waive') {
      if (!it) continue;
      const off = Math.min(r.amount, it.left);
      it.left -= off;
      if (kind === 'pay') {
        e.cash = -r.amount;
        e.gain = off - r.amount;
      } else e.gain = off; // 元の支出をあとで減らして、払いすぎになった分は損失
    } else if (!a)
      continue; // 消した資産の動き
    else if (kind === 'more') {
      if (it) it.left += r.amount;
      else s.items.set(a.id, { id: a.id, type: a.type, left: r.amount });
      e.cash = a.type === 'debt' ? r.amount : -r.amount;
    } else if (kind === 'repay') {
      if (!it) continue;
      const paid = Math.min(r.amount, it.left),
        left = r.left ?? it.left - paid;
      e.cash = -paid;
      e.gain = it.left - paid - left;
      it.left = left;
      e.paid = paid; // 繰り上げて減った利息は利益
    } else if (kind === 'back') {
      if (!it) continue;
      const left = r.held ? it.left - Math.round(it.left * Math.min(1, r.sold / r.held)) : r.part ? Math.max(0, it.left - r.amount) : 0,
        over = r.amount - (it.left - left);
      e.cash = r.amount;
      it.left = left;
      if (over >= 0) {
        e.inc = over;
        e.interest = over;
      } else e.gain = over;
    } else if (kind === 'buy') {
      const x = stock(r.assetId);
      x.cost += r.amount;
      x.book += r.amount;
      e.cash = -r.amount;
    } else if (kind === 'sell') {
      const x = stock(r.assetId),
        q = r.held ? Math.min(1, r.sold / r.held) : 1,
        book = Math.round(x.book * q),
        net = r.amount - (r.tax || 0);
      e.cash = net;
      e.gain = net - book;
      e.book = book;
      x.book -= book;
      x.cost -= Math.round(x.cost * q);
      if (x.price) x.price = null;
    } else if (kind === 'value' && a.type === 'deposit') {
      // 預けたお金や債券の、年末の額。預金・現金は動かず、差は損益になる
      if (!it?.left) continue;
      e.gain = r.amount - it.left;
      e.was = it.left;
      e.book = it.left = r.amount;
    } else if (kind === 'value') {
      const x = stock(r.assetId);
      if (!x.cost && !x.book) continue;
      const tax = taxOn(a.acct, r.amount - x.cost, r.rate),
        book = r.amount - tax;
      e.gain = book - x.book;
      e.was = x.book;
      Object.assign(x, { book, price: r.amount, tax, valued: date });
      e.book = book;
    }
    s.cash += e.cash;
    log.push(e);
  }
  return { ...s, started: true, log, ...totals(s) };
}
function totals(s) {
  const of = (type) => [...s.items.values()].filter((x) => x.type === type).reduce((n, x) => n + (type === 'stock' ? x.book : x.left), 0);
  const deposit = of('deposit'),
    stock = of('stock'),
    due = of('due'),
    debt = of('debt') + due,
    assets = s.cash + deposit + stock;
  return { deposit, stock, due, debt, assets, net: assets - debt };
}
// 期間の中の合計。純資産の増減 = 収入 − 支出 + 損益 + 合わせた分 + あとから登録した分
export function sums(log, start, end) {
  const t = { cash: 0, inc: 0, exp: 0, gain: 0, adj: 0, open: 0 };
  for (const e of log) if (e.date >= start && e.date <= end) for (const k of Object.keys(t)) t[k] += e[k];
  return t;
}

// 期間の収支を、2つの基準で出すための内訳。
//   cash: 預金・現金の増減 = 実収支（まだ払っていない支出を除く） + 印の付いた分 + 借入 − 返済 − 未払い精算 + ほかの出し入れ（others）
//   net:  純資産の増減     = 実収支 + 印の付いた分 + 損益 + 合わせた分 + 前からある分の登録
export function statement(log, start, end) {
  const s = { incomes: [], expenses: [], loans: [], repaid: [], paid: [], others: new Map(), gains: [], ...sums(log, start, end) };
  for (const e of log) {
    if (e.date < start || e.date > end) continue;
    const { kind, r } = e,
      move = (k, v) => v && s.others.set(k, (s.others.get(k) || 0) + v);
    if (e.gain) s.gains.push(e);
    if (kind === 'income') s.incomes.push(r);
    else if (kind === 'tx') s.expenses.push(r);
    else if (kind === 'open' && r.type === 'debt') {
      if (e.cash) s.loans.push(r);
    } else if (kind === 'more' && !e.form) s.loans.push(r);
    else if (kind === 'repay') {
      if (e.cash) s.repaid.push({ ...r, amount: -e.cash });
    } else if (kind === 'pay') s.paid.push({ ...r, amount: -e.cash });
    else {
      if (e.interest) s.incomes.push({ type: 'interest', amount: e.interest, date: e.date });
      move(
        kind === 'more' ? formOf(e.form).out : kind === 'open' && r.type === 'deposit' ? formOf(r.form).out : kind === 'back' ? formOf(e.form).back : kind,
        e.cash - (e.interest || 0),
      );
    }
  }
  const of = (l, flow) => l.reduce((n, t) => (!!t.flow === flow ? n + t.amount : n), 0);
  s.real = of(s.incomes, false) - of(s.expenses, false);
  s.marked = of(s.incomes, true) - of(s.expenses, true);
  s.unpaid = s.expenses.reduce((n, t) => (t.due ? n + t.amount : n), 0);
  s.net = s.inc - s.exp + s.gain + s.adj + s.open;
  return s;
}

// 毎月の返済のうち、まだ記録していない分。IDは借金と日付から決め、どちらの端末で作っても1つになる
export function duePayments(data, exists, until) {
  const out = [];
  data = { ...data, txs: [], incomes: [] }; // 残りの計算に、支出と収入は要らない
  for (const a of data.assets) {
    if (a.type !== 'debt' || !a.monthly || !data.start) continue;
    for (const date of dueDates({ freq: 'monthly', day: a.day, start: a.payFrom || a.date, active: true }, until)) {
      const id = `pay-${a.id}-${date}`,
        at = Date.parse(`${date}T00:00:00Z`);
      if (date <= a.date || exists(id)) continue;
      const left = run({ ...data, moves: [...data.moves, ...out.map((r) => ({ ...r.data, id: r.id }))] }, date).items.get(a.id)?.left || 0;
      if (left <= 0) break;
      out.push({
        id,
        kind: 'move',
        updatedAt: at,
        data: { type: 'repay', assetId: a.id, amount: Math.min(a.monthly, left), date, auto: true, createdAt: at },
      });
    }
  }
  return out;
}
const dayIn = (a, ym) => {
  const { end } = periodRange(ym),
    d = `${ym}-${String(a.day).padStart(2, '0')}`;
  return d > end ? end : d;
};
// 毎月の返済を自動で記録する借金の、その月の分のID。duePayments と同じ形
export const payId = (a, ym) => (a.monthly ? `pay-${a.id}-${dayIn(a, ym)}` : null);
// 次の返済日。返し終わる年月も、毎月の額のまま返したときの見込みで出す
export function nextPayment(a, left, today) {
  if (!a.monthly || left <= 0) return null;
  let ym = today.slice(0, 7);
  const at = (m) => dayIn(a, m);
  while (at(ym) <= today || at(ym) < (a.payFrom || '')) ym = addMonths(ym, 1);
  const times = Math.ceil(left / a.monthly);
  return { date: at(ym), amount: Math.min(a.monthly, left), times, last: addMonths(ym, times - 1) };
}
// 年末の時価がまだ入っていない年と銘柄。古い年から順に入れる
export const valueId = (assetId, year) => `val-${assetId}-${year}`;
// これより前の年の時価は知らせない。入れたいときは入力画面で年を選ぶ
const VALUE_FROM = 2026;
export function dueValues(data, today) {
  if (!data.start) return null;
  data = { ...data, txs: [], incomes: [] };
  const has = new Set(
    data.moves.filter((m) => m.type === 'value' && m.date.endsWith('-12-31')).map((m) => `${m.assetId}-${m.date.slice(0, 4)}`),
  );
  for (let y = Math.max(VALUE_FROM, Number(data.start.date.slice(0, 4))); `${y + 1}-02-01` <= today; y++) {
    // 証券会社の書類が届く、翌年の2月から
    const list = heldAt(data, y).filter((x) => !has.has(`${x.id}-${y}`));
    if (list.length) return { year: y, ids: list.map((x) => x.id) };
  }
  return null;
}
// その日に持っていたものと、その日の時価に直す前の帳簿の額
export const holdAt = (data, date) =>
  [
    ...run(
      { ...data, txs: [], incomes: [], moves: data.moves.filter((m) => !(m.type === 'value' && m.date === date)) },
      date,
    ).items.values(),
  ].filter((x) => (x.type === 'stock' ? x.cost > 0 || x.book > 0 : x.type === 'deposit' && x.left > 0));
// その年の12月31日に持っていた株式
export const heldAt = (data, year) => holdAt(data, `${year}-12-31`).filter((x) => x.type === 'stock');
