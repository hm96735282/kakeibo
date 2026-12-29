// 楽天証券の「取引残高報告書」のCSV（YYYYMMDD_torizan.csv。1か月に1つ）を読み、csv.js の plan に渡す行にする。画面や保存に依存しない
//
// 1つのファイルに、いくつもの表が入っている。表の数や順番は決めつけず、見出しの列の名前で見分ける。使うのは次の2つだけ
//   お預り残高: 基準日に持っている銘柄と評価額 → 基準日の時価
//   取引明細（金銭及び有価証券の推移）: 受渡日ごとの売買・配当・税金 → 株式購入、株式売却、債券購入、債券償還、実収入、実支出
//     お金が動かず株数だけが増える行（預入・入庫・分割）→ 株式分割か、他社からの移管。どちらかは行だけでは分からないことがあるので、本人が選べる
//   特定口座評価損益: 平均取得単価 → 移管で入った株の、買った額の目安
// NISAは、2023年まで（nisa）、成長投資枠（nisaG）、つみたて投資枠（nisaT）に分ける。IDには枠を入れず、前に枠を分けずに入れた記録と同じになるようにする
// 「【受渡日が基準日翌日以降】」の取引明細は、次の月の報告書にも載るので、ここでは使わない
// 残高は受渡日で数えられているので、売買も受渡日で記録する。入金・出金・振替は、口座の残高を管理しないので使わない
import { cells, gapDays, near, plan, readDate, readNum } from './csv.js';
import { nameKey, sum } from './lib.js';
import { RATE, run } from './money.js';
import { ACCT, isNisa } from './names.js';

const BROKER = '楽天証券';
export const isRakuten = (text) => /お預り残高|金銭及び有価証券の推移|お預り金の減少/.test(text);
const flat = (v) =>
    String(v ?? '')
      .normalize('NFKC')
      .replace(/\s+/g, ' ')
      .trim(),
  tight = (v) => flat(v).replace(/\s/g, '');
const NONE = /^[-―‐ー—–─−*]*$/;
// 「-」や空は null。「1,000(20)」のようにポイントの数が付いていれば、前の数だけを読む
const num = (v) => {
  const t = tight(v).replace(/\(.*\)$/, '');
  return NONE.test(t) ? null : readNum(t);
};
// 銘柄の名前から、証券コードと、投資信託の「再投資コース」を外す
const stockName = (v) =>
  flat(v)
    .replace(/ ?\([0-9A-Z.]{1,6}\)$/, '')
    .replace(/ ?(再投資|受取)コース$/, '')
    .trim();
// 国内株の証券コード。残高と評価損益の表にだけある。社名が変わっても同じなので、名前より先に使う
const codeIn = (v) => /\((\d[0-9A-Z]{3})\)$/.exec(flat(v))?.[1] || '';
const account = (v) => {
  const t = tight(v);
  if (/特定/.test(t)) return 'tokutei';
  if (/一般/.test(t)) return 'ippan';
  if (/^N成長|成長投資/.test(t)) return 'nisaG';
  if (/^N(積立|つみたて)|つみたて投資/.test(t)) return 'nisaT';
  return /^N|NISA|非課税|成長|つみたて/.test(t) ? 'nisa' : '';
};
// 枠を除いた口座
const coarse = (acct) => (isNisa(acct) ? 'nisa' : acct);
const isBond = (v) => /債/.test(tight(v)) && !/投信/.test(tight(v));
// 「１万口あたり」「額面百円あたり」のような、単価が何口・何円あたりか。株は1株あたり
const perOf = (v, cls) => {
  const m = /(\d[\d,]*)?([百千万](?=[口円株])|$|(?=[口円株]))/.exec(tight(v));
  if (m && (m[1] || m[2])) return (m[1] ? readNum(m[1]) : 1) * ({ 百: 100, 千: 1000, 万: 10000 }[m[2]] || 1);
  return /株/.test(tight(cls)) ? 1 : null;
};
const money = (v) => (/円|JPY/.test(flat(v)) ? 'JPY' : /[A-Z]{3}/.exec(flat(v).replace('USドル', 'USD'))?.[0] || '');

const TABLES = {
  holdings: { cls: /^商品/, acct: /^口座/, name: /^銘柄/, qty: /^数量/, per: /^口\/額面/, unit: /^評価単価/, value: /^評価金額/, note: /^備考/ },
  cost: { cls: /^商品/, name: /^銘柄名/, code: /^(銘柄)?コード/, qty: /^数量/, avg: /^平均取得単価/ },
  ledger: { date: /^受渡/, trade: /^約定/, cur: /^通貨名/, deal: /^取引/, prod: /^商品/, name: /銘柄/, qty: /^数量/, out: /減少/, in: /増加/ },
};
const MUST = { holdings: ['cls', 'acct', 'name', 'value'], cost: ['name', 'qty', 'avg'], ledger: ['date', 'deal', 'name', 'out', 'in'] };
function heading(row) {
  const t = row.map(tight);
  for (const [table, cols] of Object.entries(TABLES)) {
    const at = Object.fromEntries(Object.entries(cols).map(([k, re]) => [k, t.findIndex((c) => re.test(c))]));
    if (MUST[table].every((k) => at[k] >= 0)) return { table, at };
  }
  return null;
}
const dealOf = (deal, title) => {
  if (/譲渡益税|源泉/.test(deal + title)) return 'tax';
  if (/公開買付/.test(deal)) return 'sell';
  // 応募・募集は、新規公開（IPO）や公募、新しく出る債券・投資信託の購入
  if (/買付|再投資|購入|応募|募集/.test(deal)) return 'buy';
  if (/売付|売却|解約|償還|買取/.test(deal)) return 'sell';
  if (/配当|分配/.test(deal)) return 'dividend';
  if (/貸株|金利|利息|利金/.test(deal)) return 'interest';
  if (/併合/.test(deal)) return '';
  if (/出庫|払出|移管.*出/.test(deal)) return 'out';
  if (/預入|入庫|分割|割当|移管/.test(deal)) return 'in';
  return /入金|出金|振替|為替|繰越|残高/.test(deal) ? 'cash' : '';
};
// 1つのファイルを読む。返すもの: base 基準日、holdings、deals、skipped 使わない行の数、bads 読めない行、others 使わない表の題名
export function readReport(text, file) {
  const m = /(20\d{2})(\d{2})(\d{2})/.exec(file),
    base = m && readDate(m[0]);
  if (!base)
    throw new Error(
      `「${file}」は、ファイル名から基準日が分かりません。ダウンロードしたときの名前（20260630_torizan.csv など）のまま選んでください`,
    );
  const out = { file, base, holdings: [], bonds: [], costs: [], deals: [], skipped: 0, bads: [], others: [], later: 0, rates: {}, listed: false };
  let t = null,
    cur = 'JPY',
    title = '',
    top = false; // 題名のすぐ下の、見出しの行か
  cells(text.replace(/^\uFEFF/, ''), ',').forEach((row, i) => {
    const full = row.filter((c) => !NONE.test(tight(c))),
      line = i + 1;
    if (!full.length) return; // 何も書かれていない枠
    if (full.length === 1 && full[0] === row[0]) {
      t = null;
      title = /^[-‐―ー=]+$/.test(tight(row[0])) ? '' : flat(row[0]);
      top = true;
      return;
    }
    const head = heading(row),
      first = top;
    top = false;
    if (head) {
      t = head;
      cur = 'JPY';
      if (t.table === 'holdings') out.listed = true;
      return;
    }
    if (!t) {
      if (title && !first && !out.others.includes(title)) out.others.push(title);
      return;
    }
    const cell = (k) => (t.at[k] < 0 ? '' : row[t.at[k]] || ''),
      bad = (why, raw) => out.bads.push({ line, why, raw });
    if (t.table === 'holdings') {
      const cls = tight(cell('cls')),
        name = stockName(cell('name')),
        acct = account(cell('acct')),
        qty = num(cell('qty')) === null ? null : num(cell('qty')) * (tight(row[t.at.qty + 1]) === '千円' ? 1000 : 1), // 債券は千円単位
        bond = isBond(cls),
        raw = { date: base, kind: ['時価', cls, flat(cell('acct'))].filter((x) => !NONE.test(x)).join('・'), name, amount: flat(cell('value')) };
      let value = num(cell('value')),
        cur = money(row[t.at.value + 1]) || 'JPY',
        info = '';
      const r = /([\d.,]+)\s*円\s*\/\s*([A-Z]{3})/.exec(flat(cell('note')));
      if (r) out.rates[r[2]] = readNum(r[1]); // 外貨のお預り金の行にも、レートがある
      if (/金銭/.test(cls) || !cls) return;
      if (!name) return bad(`商品等が「${cls}」の行に、銘柄の名前がありません`, raw);
      if (!bond && (acct === 'ippan' || !acct)) return bad(`口座「${flat(cell('acct'))}」は使えません。NISAと特定口座だけを読みます`, raw);
      if (value === null && !NONE.test(tight(cell('value')))) return bad(`評価金額「${raw.amount}」を読めません`, raw);
      // 評価金額が空なら、数量と評価単価から計算する。単価もなければ、数量だけを使う（value は null）
      const unit = num(cell('unit')),
        per = perOf(cell('per'), cls);
      if (value === null && unit && qty && per) {
        value = (qty * unit) / per;
        cur = money(row[t.at.unit + 1]) || cur;
        info = '評価金額が空なので、数量×評価単価で計算';
      }
      (bond ? out.bonds : out.holdings).push({ line, name, code: codeIn(cell('name')), acct, qty, value, cur, info });
      return;
    }
    if (t.table === 'cost') {
      const avg = num(cell('avg')),
        qty = num(cell('qty')),
        cls = cell('cls');
      if (avg && qty && !isBond(cls) && money(row[t.at.avg + 1]) !== 'USD') out.costs.push({ name: stockName(cell('name')), qty, cost: Math.round((avg * qty) / (/投信/.test(tight(cls)) ? 10000 : 1)) });
      return;
    }
    const date = readDate(cell('date')),
      mark = money(cell('cur'));
    if (!flat(cell('date'))) {
      if (mark) cur = mark; // 「【円】」「【USドル】」だけの、通貨の区切り
      return;
    }
    const deal = tight(cell('deal')),
      name = stockName(cell('name')),
      minus = num(cell('out')),
      plus = num(cell('in')),
      prod = tight(cell('prod')),
      raw = { date: flat(cell('date')), kind: [deal, prod].filter((x) => !NONE.test(x)).join('・'), name, amount: flat(cell('out')) || flat(cell('in')) };
    let type = dealOf(deal, name);
    if (type === 'in' && minus > 0) type = 'buy';
    if (/応募/.test(deal) && !minus && plus > 0) type = 'sell'; // 公開買付けに応じて売ったとき
    const kindOnly = type === 'in' || type === 'out'; // 株数だけが動く
    if (kindOnly && !name) type = 'cash';
    if (/翌日以降/.test(title) || (date && date > base)) return out.later++;
    if (type === 'cash') return out.skipped++;
    if (!date) return bad(`日付「${raw.date}」を読めません`, raw);
    if (!type) return bad(`取引「${deal}」は、読み方が決まっていません。必要なら「入力」から記録し、この文を教えてください`, raw);
    const acct = account(deal) || account(cell('acct')),
      amount = kindOnly ? 0 : type === 'buy' ? (minus ?? plus) : type === 'tax' ? (minus || 0) - (plus || 0) : (plus ?? minus);
    if (acct === 'ippan' && !isBond(prod)) return bad('一般口座の取引は使えません。NISAと特定口座だけを読みます', raw);
    if (!amount && !kindOnly) return bad('金額がないので、読めません', raw);
    out.deals.push({
      line,
      type,
      deal,
      bond: isBond(prod),
      date,
      trade: readDate(cell('trade')),
      name,
      acct,
      qty: num(cell('qty')),
      amount,
      cur: mark || cur,
      raw,
    });
  });
  if (!out.listed && !out.deals.length && !out.bads.length)
    throw new Error(`「${file}」に、「お預り残高」と「取引明細」の表が見つかりません`);
  // 12月は、最後の営業日が基準日でも、年末の時価として扱う
  if (/-12-(2[89]|30)$/.test(base)) out.base = `${base.slice(0, 5)}12-31`;
  return out;
}

// 受け取った額から、税引前の額と税金を求める。1円未満を切り捨てるので、合う額が2つあれば、きりのよいほうにする
export function grossUp(net, rate = RATE) {
  const local = rate === RATE ? 5 : 0,
    cut = (n, r) => Math.floor((n * r) / 100 + 1e-6),
    mid = Math.floor(net / (1 - rate / 100)),
    list = [];
  for (let g = mid - 3; g <= mid + 3; g++) {
    const nation = cut(g, rate - local),
      city = cut(g, local);
    if (g > 0 && g - nation - city === net) list.push({ gross: g, nation, city });
  }
  const round = (n) => [100, 10, 5, 1].findIndex((k) => n % k === 0);
  return list.sort((a, b) => round(a.gross) - round(b.gross))[0] || { gross: net, nation: 0, city: 0 };
}

const yen = (n) => `¥${n.toLocaleString('ja-JP')}`;
const slash = (d) => d.replace(/-/g, '/');
// 株数だけが増えた取引の扱い。bought は、買った日と買った額を入れて、購入として記録する
export const SHARE_KINDS = {
  split: '株式分割',
  moved: '移管（買った記録は家計簿にある）',
  bought: '移管（買った日と額を入れる）',
  skip: '入れない',
};
// reports: readReport の結果。ctx: plan と同じもの。links: 銘柄（口座と名前）→ 結び付ける資産のID（本人が選んだもの。空なら新しい銘柄）
// shares: 株数だけが増えた取引のID → { as: SHARE_KINDS のどれか, date: 買った日, cost: 買った額 }（本人が選んだもの）
// 返すもの: rows（plan に渡す行）、groups（銘柄ごとの結び付け先）、shares（株数だけが増えた取引）、notes（知らせること）、reports（基準日ごとに1つにまとめたもの）、drops（枠を分けたので消す、前の時価のID）、olds（ほかの銘柄に移す、前に取り込んだ銘柄のID → 理由）
export function statementRows(input, ctx, links = new Map(), shares = new Map()) {
  const notes = [],
    byBase = new Map(),
    order = [...input].sort((a, b) => (a.base < b.base ? -1 : a.base > b.base ? 1 : 0));
  for (const r of order) {
    const was = byBase.get(r.base);
    if (was) notes.push(`${slash(r.base)}のファイルが2つあります（${was.file}、${r.file}）。時価は、あとのファイルを使います`);
    byBase.set(r.base, r);
  }
  const reports = [...byBase.values()];

  // 1. 銘柄をまとめる。取引明細では名前が途中で切れていることがあるので、前の部分が合う銘柄が1つだけなら同じとみなす
  // 社名が変わった銘柄は、残高の証券コードで同じとみなす。コードは「#9999」の形で資産の aka に覚え、次に読むときも使う
  const stocks = ctx.assets.filter((a) => a.type === 'stock'),
    held = new Map(), // 名前 → まとめたあとの印（コードか名前）
    codes = new Map(),
    code = (n, c) => codes.set(n, codes.has(n) && codes.get(n) !== c ? '' : c);
  for (const a of stocks) {
    const c = (a.aka || []).filter((n) => n.startsWith('#'));
    if (c.length === 1) for (const n of a.aka) if (n !== c[0]) code(n, c[0]);
  }
  for (const r of order) for (const x of r.holdings) if (x.code) code(nameKey(x.name), `#${x.code}`);
  for (const n of [...codes.keys(), ...order.flatMap((r) => [...r.holdings, ...r.bonds].map((x) => nameKey(x.name)))]) held.set(n, codes.get(n) || n);
  const canon = (name) => {
    const k = nameKey(name);
    if (held.has(k)) return held.get(k);
    const l = new Set([...held].filter(([x]) => Math.min(x.length, k.length) >= 4 && (x.startsWith(k) || k.startsWith(x))).map(([, v]) => v));
    return l.size === 1 ? [...l][0] : k;
  };
  // 表示する名前。いちばん新しい報告書のもの
  const names = new Map(order.flatMap((r) => [...r.holdings, ...r.bonds].map((x) => [canon(x.name), x.name])));
  const bonds = new Set(order.flatMap((r) => r.bonds.map((x) => canon(x.name)))),
    accts = new Map(),
    seen = (k, acct) => acct && accts.set(k, (accts.get(k) || new Set()).add(coarse(acct)));
  for (const r of order) for (const x of [...r.holdings, ...r.deals]) seen(canon(x.name), x.acct);
  for (const a of stocks) for (const n of [a.name, ...(a.aka || []).filter((n) => !n.startsWith('#'))]) seen(canon(n), a.acct);
  const only = (k) => (accts.get(k)?.size === 1 ? [...accts.get(k)][0] : '');
  // 2024年からの取引で、枠が書かれていないとき（非課税預入など）は、その月の残高から枠が1つに決まれば、それにする
  const frame = (r, d) => {
    if (d.acct !== 'nisa' || d.date < '2024') return d.acct;
    const l = [...new Set(r.holdings.filter((h) => isNisa(h.acct) && canon(h.name) === canon(d.name)).map((h) => h.acct))];
    return l.length === 1 ? l[0] : d.acct;
  };
  const groups = new Map(),
    group = (name, acct) => {
      const k = canon(name),
        key = `${acct}|${k}`;
      if (!groups.has(key)) groups.set(key, { key, acct, name: names.get(k) || name, raws: new Set(k.startsWith('#') ? [k] : []), buys: [] });
      groups.get(key).raws.add(nameKey(name));
      return groups.get(key);
    };

  // 2. 行を作る。IDは内容から決めるので、同じファイルや重なったファイルを読み直しても増えない
  const rows = [],
    kinds = [],
    ids = new Set();
  let line = 0;
  const push = (r, at, kind, v, o = {}) => {
    const row = { line: ++line, at: `${r.file} ${at}行目`, kind, v: { who: BROKER, ...v }, raw: o.raw || {}, ...o };
    row.raw = { date: v.date?.replace(/-/g, '/'), kind, name: v.name, amount: v.amount?.toLocaleString(), ...o.raw };
    rows.push(row);
    return row;
  };
  for (const r of order) {
    const count = new Map(),
      deals = [];
    for (const b of r.bads) push(r, b.line, b.raw.kind, {}, { raw: b.raw, why: [b.why] });
    for (const d of r.deals) {
      const k = canon(d.name),
        only1 = d.type === 'in' || d.type === 'out',
        bond = d.bond || (bonds.has(k) && d.type !== 'tax'),
        x = { ...d, bond, acct: frame(r, d) || (d.type === 'tax' ? 'tokutei' : only(k)) },
        c = [x.type, coarse(x.acct), x.date, only1 ? x.qty : x.amount, x.cur, nameKey(x.name)].join('-'),
        n = (count.get(c) || 0) + 1;
      count.set(c, n);
      x.id = `rk-${c}-${n}`;
      if (ids.has(x.id)) continue; // ほかのファイルで、もう読んだ行
      ids.add(x.id);
      if (x.cur !== 'JPY' && x.amount) {
        const rate = r.rates[x.cur];
        if (!rate) {
          push(
            r,
            x.line,
            x.deal,
            {},
            { raw: x.raw, why: [`${x.cur || '外貨'}の額を円に直すレートが、この報告書にありません。「入力」から円で記録してください`] },
          );
          continue;
        }
        x.info = `${x.cur} ${x.amount.toLocaleString()} を、基準日の1${x.cur}＝${rate}円で計算`;
        x.amount = Math.round(x.amount * rate);
      } else if (!Number.isInteger(x.amount)) x.amount = Math.round(x.amount);
      deals.push(x);
    }
    // 同じ口座から出て、同じ数が戻った株（NISAの年ごとの枠の移し替えなど）は、持っている数も額も変わらない
    for (const o of deals.filter((d) => d.type === 'out')) {
      const i = deals.find(
        (d) => d.type === 'in' && !d.moot && coarse(d.acct) === coarse(o.acct) && canon(d.name) === canon(o.name) && d.qty === o.qty,
      );
      if (i) i.moot = o.moot = true;
    }
    // 売る前の数は、基準日の数から逆にたどる。前の月の報告書がなくても分かる
    const left = new Map(),
      key = (x) => `${x.acct}|${canon(x.name)}`;
    for (const h of r.holdings) left.set(key(h), (left.get(key(h)) || 0) + (h.qty || 0));
    const down = (d) => d.type === 'sell' || d.type === 'out',
      back = deals
        .filter((d) => ['buy', 'sell', 'in', 'out'].includes(d.type) && !d.moot && !d.bond)
        .sort((a, b) =>
          a.date !== b.date ? (a.date < b.date ? 1 : -1) : down(a) !== down(b) ? (down(a) ? -1 : 1) : b.line - a.line,
        );
    for (const d of back) {
      const q = left.get(key(d)) || 0;
      if (down(d)) left.set(key(d), (d.held = q + (d.qty || 0)));
      else left.set(key(d), (d.before = q - (d.qty || 0)));
    }
    // 売却で引かれた税金は、同じ日の特定口座の売却に、金額の割合で分ける。売却のない日の徴収と還付は、実支出にする
    const taxes = deals.filter((d) => d.type === 'tax');
    for (const day of new Set(taxes.map((d) => d.date))) {
      const all = sum(taxes.filter((d) => d.date === day).map((d) => d.amount)),
        sells = deals.filter((d) => d.type === 'sell' && !d.bond && d.acct === 'tokutei' && d.date === day);
      if (all <= 0 || !sells.length) continue;
      let rest = all;
      const whole = sum(sells.map((d) => d.amount));
      sells.forEach((d, i) => {
        d.tax = i === sells.length - 1 ? rest : Math.floor((all * d.amount) / whole);
        rest -= d.tax;
      });
      for (const d of taxes) if (d.date === day) d.used = true;
    }
    for (const d of deals) {
      const base = { date: d.date, amount: d.amount, deal: true, ...(d.trade && { trade: d.trade }) },
        o = { id: d.id, raw: d.raw, ...(d.info && { info: d.info }) },
        no = (why, kind = d.deal) => push(r, d.line, kind, {}, { raw: d.raw, why: [why] });
      if (d.moot) continue;
      if (d.type === 'out') {
        no(
          d.acct && isNisa(d.acct) && deals.some((x) => x.type === 'in' && x.acct === 'tokutei' && canon(x.name) === canon(d.name))
            ? 'NISAから特定口座に移った株です。「入力」で、移った日の時価を使って、NISAの「株式売却」と特定口座の「株式購入」を記録してください'
            : '株が口座から出た取引です。ほかの証券会社で持ち続けているなら、今の記録のままで構いません',
        );
        continue;
      }
      if (d.type === 'in') {
        inShares(r, d, base, o, no);
        continue;
      }
      if (d.bond && (d.type === 'buy' || d.type === 'sell')) {
        const was = ctx.record(d.id),
          buy = d.type === 'buy';
        if (was && !was.deleted) no('前に、株式の売買として取り込んだ債券です。「履歴」からその記録を削除して、読み込み直してください');
        else
          push(
            r,
            d.line,
            buy ? '債券購入' : '債券償還',
            { ...base, name: names.get(canon(d.name)) || d.name, broker: true, bond: true },
            { ...o, id: d.id.replace('rk-', 'rk-bond-') },
          );
        continue;
      }
      if (d.type === 'tax') {
        if (d.used) continue;
        const city = /地方|住民/.test(d.deal + d.name);
        push(
          r,
          d.line,
          '実支出',
          { ...base, name: d.amount < 0 ? '譲渡益税還付' : '譲渡益税', leaf: city ? 'k16-1-2' : 'k16-1-1', broker: true },
          o,
        );
      } else if (d.type === 'interest') {
        push(r, d.line, '実収入', { ...base, name: d.name || d.deal, leaf: 'n02-1', broker: true }, o);
      } else if (d.type === 'dividend') {
        const acct = d.acct,
          special = /特別|元本/.test(d.deal),
          g = acct === 'tokutei' && !special ? grossUp(d.amount, ctx.rate) : null;
        push(
          r,
          d.line,
          '実収入',
          {
            ...base,
            amount: g ? g.gross : d.amount,
            net: d.amount,
            name: names.get(canon(d.name)) || d.name,
            leaf: 'n02-2',
            broker: true,
            taxes: g
              ? [
                  { id: 'k16-1-1', name: '配当所得税', amount: g.nation },
                  { id: 'k16-1-2', name: '配当住民税', amount: g.city },
                ].filter((t) => t.amount)
              : [],
          },
          {
            ...o,
            info: [
              d.info,
              g
                ? `受け取った額 ${yen(d.amount)} から、税金 ${yen(g.gross - d.amount)} を計算`
                : acct
                  ? ''
                  : '口座が分からないので、受け取った額のまま',
            ]
              .filter(Boolean)
              .join('・'),
          },
        );
      } else if (!d.acct) {
        push(r, d.line, d.type === 'buy' ? '株式購入' : '株式売却', base, {
          raw: d.raw,
          why: ['NISAか特定口座かが分かりません。前後の月の報告書も一緒に選ぶと、分かることがあります'],
        });
      } else {
        const g = group(d.name, d.acct),
          buy = d.type === 'buy',
          v = { ...base, name: g.name, acct: d.acct, ...(d.qty && { qty: d.qty }), group: g };
        if (buy) g.buys.push(v);
        else if (!d.qty || !r.listed) {
          push(r, d.line, '株式売却', base, {
            raw: d.raw,
            why: ['売った数か、残りの数が分かりません。「入力」の「株式売却」から記録してください'],
          });
          continue;
        } else {
          if (d.held > d.qty) Object.assign(v, { sold: d.qty, held: d.held });
          if (d.tax !== undefined) v.tax = d.tax;
        }
        push(r, d.line, buy ? '株式購入' : '株式売却', v, o);
      }
    }
  }
  // 株数だけが増えた取引。NISAには、ほかの証券会社や特定口座から株を移せないので、もう持っていた銘柄なら株式分割とみなす。
  // 特定口座では、分割と移管を見分けられないので、「分割」と書かれていなければ本人に選んでもらう
  function inShares(r, d, base, o, no) {
    if (!d.qty) return no('増えた株数を読めません');
    if (!d.acct) return no('NISAか特定口座かが分かりません。前後の月の報告書も一緒に選ぶと、分かることがあります');
    const rec = ctx.record(d.id),
      was = rec && !rec.deleted && (rec.data.type === 'buy' ? { as: 'bought', date: rec.data.date, cost: rec.data.amount } : { as: rec.data.why }),
      sure = /分割|割当/.test(d.deal) || (isNisa(d.acct) && r.listed && d.before > 0),
      g = group(d.name, d.acct),
      // その銘柄の全部が今月入ったものなら、平均取得単価から買った額が分かる
      cost = r.costs.find((c) => d.acct === 'tokutei' && canon(c.name) === canon(d.name) && c.qty === d.qty)?.cost,
      pick = { as: sure ? 'split' : '', date: '', cost: cost ?? '', ...was, ...shares.get(d.id) },
      v = { ...base, amount: 0, name: g.name, acct: d.acct, qty: d.qty, group: g };
    kinds.push({ id: d.id, name: g.name, acct: d.acct, day: d.date, qty: d.qty, deal: d.deal, before: d.before, hint: cost, ...pick });
    if (pick.as === 'skip') return;
    if (pick.as === 'split' || pick.as === 'moved') {
      push(r, d.line, pick.as === 'split' ? '株式分割' : '移管', { ...v, why: pick.as }, { ...o, info: `株数 +${d.qty.toLocaleString()}` });
      return;
    }
    const n = readNum(pick.cost),
      day = readDate(pick.date);
    if (pick.as !== 'bought') no('株数だけが増えた取引です。「株数だけが増えた取引」で、株式分割か移管かを選んでください');
    else if (!day || !(n > 0) || !Number.isSafeInteger(n)) no('「株数だけが増えた取引」で、買った日と買った額を入れてください');
    else if (day > d.date) no('買った日が、移管で入った日よりあとになっています');
    else {
      const b = { ...v, date: day, trade: undefined, amount: n, who: '', since: d.date };
      g.buys.push(b);
      push(r, d.line, '株式購入', b, { ...o, info: `${slash(d.date)}に移管で入った分` });
    }
  }
  for (const r of reports) for (const x of r.holdings) group(x.name, x.acct);

  // 3. 銘柄を、今ある資産に結び付ける。選んだもの、前に結び付けたもの、同じ名前、同じ額の購入があるもの、の順に探す
  const buys = new Map(),
    olds = new Map();
  for (const m of ctx.moves) if (m.type === 'buy' && !m.id.startsWith('rk-')) near.add(buys, m.assetId, m);
  // 手で入れた記録のある「NISA」は枠を分けずに使っているものなので、枠のある取引もそこに付ける。前の版で取り込んだだけのものは、枠ごとに分け直す
  const byHand = (a) =>
      !!a.opening ||
      !a.id.startsWith('rk-') ||
      ctx.moves.some((m) => m.assetId === a.id && ['buy', 'sell'].includes(m.type) && !m.id.startsWith('rk-')),
    loose = (a) => a.acct === 'nisa' && byHand(a);
  for (const g of groups.values()) {
    const split = g.acct !== 'nisa' && isNisa(g.acct),
      same = stocks.filter((a) => a.acct === g.acct || (split && loose(a))).sort((a, b) => (b.acct === g.acct) - (a.acct === g.acct)),
      own = `rk-stock-${g.acct}-${[...g.raws].filter((n) => !n.startsWith('#')).sort()[0]}`,
      find = (fn) => same.find(fn)?.id,
      pick = links.get(g.key),
      mine = (a) => (a.aka || []).some((n) => g.raws.has(n)) || nameKey(a.name) === nameKey(g.name) || g.raws.has(nameKey(a.name));
    g.list = same;
    const score = same
      .map((a) => ({
        id: a.id,
        n: g.buys.filter((b) => (buys.get(a.id) || []).some((m) => m.amount === b.amount && gapDays(m.date, b) <= near.days)).length,
      }))
      .filter((x) => x.n)
      .sort((a, b) => b.n - a.n);
    // 手で入れた記録のある銘柄を先にする
    same.sort((a, b) => (b.acct === g.acct) - (a.acct === g.acct) || byHand(b) - byHand(a));
    const known = find((a) => (a.aka || []).some((n) => g.raws.has(n))) || find(mine);
    g.guess = !known && !!score.length && score[0].n !== score[1]?.n;
    g.asset = pick === '' ? own : (pick && find((a) => a.id === pick)) || known || (g.guess ? score[0].id : own);
    g.fresh = !same.some((a) => a.id === g.asset);
    g.known = !!known && !pick;
    // 取り込んだだけの記録で、枠を分けていないものと、社名が変わって別の銘柄になっていたものは、g.asset に移す
    for (const a of stocks)
      if (a.id !== g.asset && !byHand(a) && mine(a) && (a.acct === g.acct || (split && a.acct === 'nisa')))
        olds.set(a.id, a.acct === g.acct ? 'name' : 'frame');
    g.to = same.find((a) => a.id === g.asset)?.acct || g.acct;
  }
  // 名前だけ違う銘柄が、同じ新しい資産にならないように、IDは銘柄ごとに決まる
  const tie = (v) => {
    const g = v.group;
    delete v.group;
    return Object.assign(v, { asset: g.asset, acct: g.to, aka: [...g.raws] });
  };
  for (const row of rows) if (row.v.group) tie(row.v);

  // 4. 基準日の時価。2つの枠を1つの銘柄に結び付けていれば合計する
  const blank = new Map();
  for (const r of reports) {
    const total = new Map(),
      shown = [
        ...r.holdings.map((x) => ({ x, k: groups.get(`${x.acct}|${canon(x.name)}`) })),
        ...r.bonds.map((x) => ({ x, k: { asset: `bond|${canon(x.name)}`, name: x.name } })),
      ];
    for (const { x, k: g } of shown) {
      const rate = x.cur === 'JPY' ? 1 : r.rates[x.cur],
        t = total.get(g.asset) || { g, value: 0, qty: 0, line: x.line, bond: r.bonds.includes(x), info: '' };
      t.qty += x.qty || 0;
      if (x.value === null) {
        t.none = true;
        near.add(blank, x.name, r.base);
      } else if (!rate) {
        t.none = true;
        push(
          r,
          x.line,
          '時価',
          {},
          { raw: { date: r.base, kind: '時価', name: x.name, amount: x.value.toLocaleString() }, why: ['評価金額を円に直せません'] },
        );
      } else {
        t.value += x.value * rate;
        t.info ||= x.info;
      }
      total.set(g.asset, t);
    }
    r.total = total;
    for (const { g, value, line: at, none, bond, info } of total.values()) {
      if (none) continue;
      const v = { date: r.base, amount: Math.round(value), name: g.name, deal: true };
      push(r, at, '時価', bond ? { ...v, bond } : tie({ ...v, group: g }), {
        id: `rk-value-${bond ? g.asset : g.key}-${r.base}`,
        ...(info && { info }),
      });
    }
  }
  for (const [name, days] of blank)
    notes.push(`「${name}」は、${days.map(slash).join('、')}の報告書に評価金額がないので、その日の時価は入れません。売買は入ります`);
  // 5. 前の版で枠を分けずに入れた時価のうち、枠ごとの時価に置き換わるもの
  const drops = new Set(
    ctx.moves
      .filter((m) => m.type === 'value' && m.csv && olds.has(m.assetId) && byBase.get(m.date)?.listed && !byBase.get(m.date).total.has(m.assetId))
      .map((m) => m.id),
  );
  return { rows, groups: [...groups.values()], shares: kinds, notes, reports, drops, olds };
}

// 報告書の行の扱いを決める。枠を分けずに入れていた銘柄が空になれば、その銘柄も消す
export function planReports(m, ctx, picks) {
  const p = plan(m.rows, { ...ctx, moves: ctx.moves.filter((x) => !m.drops.has(x.id)) }, picks);
  if (!p.list.length || !m.olds.size) return p;
  const gone = new Set(m.drops);
  p.notes = [];
  for (const [id, why] of m.olds) {
    const rest = p.after.moves.filter((x) => x.assetId === id);
    if (!rest.some((x) => x.type !== 'value')) for (const x of [id, ...rest.map((v) => v.id)]) gone.add(x);
    else if (why === 'name' || rest.some((x) => x.type === 'buy' && x.date >= '2024'))
      p.notes.push(
        why === 'name'
          ? `社名が変わった「${ctx.record(id).data.name}」に、別の銘柄として入れた購入が残ります。前に読み込んだ報告書も、すべて一緒に選んでください`
          : `前に「NISA」としてまとめて入れた「${ctx.record(id).data.name}」に、枠を分けていない購入が残ります。前に読み込んだ報告書も、すべて一緒に選んでください`,
      );
  }
  for (const id of gone) {
    const { kind, data } = ctx.record(id);
    p.list.push({ id, kind, data, deleted: true });
  }
  p.after = { ...p.after, assets: p.after.assets.filter((a) => !gone.has(a.id)), moves: p.after.moves.filter((x) => !gone.has(x.id)) };
  return p;
}

// 取り込んだあとの帳簿と、報告書の残高を見比べる。抜けている月や、入っていない売却に気づけるようにする
export function compareHeld({ reports, groups }, after) {
  const out = [],
    told = new Set(),
    byAsset = new Map(groups.map((g) => [g.asset, g]));
  for (const r of reports) {
    if (!r.listed) continue;
    const items = run({ ...after, txs: [], incomes: [] }, r.base).items;
    for (const [id, g] of byAsset) {
      if (told.has(id)) continue;
      // 移管で入った株は、買った日ではなく、入った日から数える
      const moves = after.moves.filter(
          (m) => m.assetId === id && ['buy', 'sell', 'shares'].includes(m.type) && (m.since || m.date) <= r.base,
        ),
        x = items.get(id),
        has = !!x && (x.cost > 0 || x.book > 0),
        want = r.total.get(id)?.qty || 0;
      if (!moves.some((m) => m.type === 'buy') || !has) continue;
      const counted = moves.every((m) => m.qty > 0),
        qty = sum(moves.map((m) => (m.type === 'sell' ? -m.qty : m.qty)));
      const say =
        !want && !r.total.has(id)
          ? `家計簿には残っていますが、${slash(r.base)}の報告書にはありません`
          : counted && want && Math.abs(qty - want) > 0.5
            ? `${slash(r.base)}の数量が、報告書では${want.toLocaleString()}、取り込んだ売買では${qty.toLocaleString()}です`
            : '';
      if (say) {
        told.add(id);
        out.push(`「${g.name}（${ACCT[g.to]}）」は、${say}。間の月の報告書が抜けていないか、確かめてください`);
      }
    }
  }
  return out;
}
