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
      (bond ? out.bonds : out.holdings).push({ line, name, code: codeIn(cell('name')), acct, qty, value, cur, info, per: per || (bond ? 100 : /投信/.test(cls) ? 10000 : 1), blank: value === null });
      return;
    }
    if (t.table === 'cost') {
      const avg = num(cell('avg')),
        qty = num(cell('qty')),
        cls = cell('cls');
      if (avg && qty && money(row[t.at.avg + 1]) !== 'USD') {
        const n = tight(row[t.at.qty + 1]) === '千円' ? qty * 1000 : qty; // 債券は千円単位で、単価は額面100円あたり
        out.costs.push({ name: stockName(cell('name')), qty: n, cost: Math.round((avg * n) / (isBond(cls) ? 100 : /投信/.test(tight(cls)) ? 10000 : 1)) });
      }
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
    let qty = num(cell('qty'));
    // 債券は千円単位。額面と代金はほぼ同じなので、単位が書かれていなくても分かる
    if (isBond(prod) && !kindOnly && qty && amount / qty > 200) qty *= 1000;
    out.deals.push({
      line,
      type,
      deal,
      bond: isBond(prod),
      date,
      trade: readDate(cell('trade')),
      name,
      acct,
      qty,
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
// 返すもの: rows（plan に渡す行）、groups（銘柄ごとの結び付け先）、shares（株数だけが増えた取引）、firsts（買った記録がなく、移管として入れる銘柄）、notes（知らせること）、reports（基準日ごとに1つにまとめたもの）、drops（置き換わるので消す、前の時価や移管のID）、olds（ほかの銘柄に移す、前に取り込んだ銘柄のID → 理由）
// prices: 評価金額のない銘柄の値段（priceKey → 本人が調べて入れた値段）
const priceKey = (r, x) => `${r.base}|${nameKey(x.name)}`;
export function statementRows(input, ctx, links = new Map(), shares = new Map(), prices = new Map()) {
  // 株式分割のあった月などは、報告書に評価単価も評価金額もない。値段が入っていれば、数を掛けて評価額にする
  for (const r of input)
    for (const x of [...r.holdings, ...r.bonds].filter((x) => x.blank)) {
      const n = readNum(prices.get(priceKey(r, x)));
      x.value = n > 0 && x.qty ? (n * x.qty) / x.per : null;
      x.info = x.value === null ? '' : '入力した値段×数量で計算';
    }
  const notes = [],
    poor = new Set(), // 値段がないので、移管としての買った額も決められない銘柄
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
    const plain = (a.aka || []).filter((n) => !n.startsWith('#')).sort();
    if (c.length === 1 || plain.length > 1) for (const n of plain) code(n, c.length === 1 ? c[0] : `=${plain[0]}`);
  }
  for (const r of order) for (const x of r.holdings) if (x.code) code(nameKey(x.name), `#${x.code}`);
  for (const n of [...codes.keys(), ...order.flatMap((r) => [...r.holdings, ...r.bonds].map((x) => nameKey(x.name)))]) held.set(n, codes.get(n) || n);
  const canon = (name) => {
    const k = nameKey(name);
    if (held.has(k)) return held.get(k);
    const l = new Set([...held].filter(([x]) => Math.min(x.length, k.length) >= 4 && (x.startsWith(k) || k.startsWith(x))).map(([, v]) => v));
    return l.size === 1 ? [...l][0] : k;
  };
  // 買ったのに月末の残高にない名前と、買った行がないのに同じ数だけ増えている銘柄が、1つずつなら、書き方が違うだけの同じ銘柄とみなす
  for (const r of order) {
    if (!r.listed) continue;
    const by = new Map(),
      at = (x) => {
        const k = `${coarse(x.acct)}|${canon(x.name)}`;
        if (!by.has(k)) by.set(k, { acct: coarse(x.acct), name: x.name, k: canon(x.name), end: 0, net: 0 });
        return by.get(k);
      };
    for (const h of r.holdings) at(h).end += h.qty || 0;
    for (const d of r.deals)
      if (d.acct && !d.bond && ['buy', 'sell', 'in', 'out'].includes(d.type)) at(d).net += (d.type === 'buy' || d.type === 'in' ? 1 : -1) * (d.qty || 0);
    const all = [...by.values()],
      lost = all.filter((x) => !x.end && x.net > 0);
    for (const x of lost) {
      const l = all.filter((y) => y.acct === x.acct && y.end > 0 && y.end - y.net === x.net);
      if (l.length !== 1 || lost.some((y) => y !== x && y.acct === x.acct && y.net === x.net)) continue;
      for (const [n, v] of held) if (v === x.k) held.set(n, l[0].k);
      held.set(nameKey(x.name), l[0].k);
      notes.push(`${slash(r.base)}の「${x.name}」の買付は、同じ数だけ増えた「${l[0].name}」のものとみなしました。違うときは教えてください`);
    }
  }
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
        cOf = (acct) => [x.type, acct, x.date, only1 ? x.qty : x.amount, x.cur, nameKey(x.name)].join('-'),
        // 行に口座がなければ、一緒に読んだ月から分かる口座が変わりうる。前に別の口座の形で入れていれば、そのIDを使う
        saved = (c) => [`rk-${c}-1`, `rk-bond-${c}-1`].some((id) => ctx.record(id)),
        plainC = cOf(coarse(x.acct)),
        c = frame(r, d) || saved(plainC) ? plainC : ['', 'tokutei', 'nisa', 'ippan'].map(cOf).find(saved) || plainC,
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
    r.left = left; // その月の、はじめの数
    // 債券の一部だけの償還。基準日に残っている額面から、償還の前の額面を逆にたどる
    if (r.listed) {
      const face = new Map();
      for (const x of r.bonds) near.add(face, canon(x.name), x.qty || 0);
      for (const [k, l] of face) face.set(k, sum(l));
      for (const d of deals
        .filter((x) => x.bond && !x.moot && x.qty && (x.type === 'buy' || x.type === 'sell'))
        .sort((a, b) => (a.date !== b.date ? (a.date < b.date ? 1 : -1) : down(a) !== down(b) ? (down(a) ? -1 : 1) : b.line - a.line))) {
        const k = canon(d.name),
          q = face.get(k) || 0;
        if (down(d)) face.set(k, (d.held = q + d.qty));
        else face.set(k, q - d.qty);
      }
    }
    r.moved = deals.filter((d) => !d.moot);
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
            {
              ...base,
              name: names.get(canon(d.name)) || d.name,
              broker: true,
              bond: true,
              ...(buy && d.qty && { qty: d.qty }),
              ...(!buy && d.held > d.qty && { held: d.held, sold: d.qty }),
            },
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
  // その月の報告書での、1株・1口あたりの評価額（円）。残っていなければ、売った額から
  function unitOf(r, x) {
    const l = r.holdings.filter((h) => canon(h.name) === canon(x.name) && h.value !== null && h.qty && (h.cur === 'JPY' || r.rates[h.cur])),
      s = r.moved.filter((d) => d.type === 'sell' && canon(d.name) === canon(x.name) && d.qty);
    if (l.length) return sum(l.map((h) => h.value * (h.cur === 'JPY' ? 1 : r.rates[h.cur]))) / sum(l.map((h) => h.qty));
    return s.length ? sum(s.map((d) => d.amount)) / sum(s.map((d) => d.qty)) : 0;
  }
  function inShares(r, d, base, o, no) {
    if (!d.qty) return no('増えた株数を読めません');
    if (!d.acct) return no('NISAか特定口座かが分かりません。前後の月の報告書も一緒に選ぶと、分かることがあります');
    const rec = ctx.record(d.id),
      was = rec && !rec.deleted && (rec.data.type === 'buy' ? { as: 'bought', date: rec.data.date, cost: rec.data.amount } : { as: rec.data.why }),
      sure = /分割|割当/.test(d.deal) || (isNisa(d.acct) && r.listed && d.before > 0),
      g = group(d.name, d.acct),
      // その銘柄の全部が今月入ったものなら、平均取得単価から買った額が分かる
      cost = r.costs.find((c) => d.acct === 'tokutei' && canon(c.name) === canon(d.name) && c.qty === d.qty)?.cost,
      had = stocks.some(
        (a) =>
          coarse(a.acct) === coarse(d.acct) &&
          [a.name, ...(a.aka || [])].some((n) => canon(n) === canon(d.name)) &&
          ctx.moves.some((m) => m.assetId === a.id && m.type === 'buy' && m.id !== d.id && m.date <= d.date),
      ),
      // 持っていなかった銘柄なら、移管として、入った日に平均取得単価か評価額で買ったことにしておく
      fresh = r.listed && !(d.before > 0),
      guess = sure ? 'split' : fresh ? (had ? 'moved' : 'bought') : '',
      pick = { as: guess, date: d.date, cost: cost ?? Math.round((unitOf(r, d) || 0) * d.qty) ?? '', ...was, ...shares.get(d.id) },
      v = { ...base, amount: 0, name: g.name, acct: d.acct, qty: d.qty, group: g };
    kinds.push({ k: canon(d.name), base: r.base, id: d.id, name: g.name, acct: d.acct, day: d.date, qty: d.qty, deal: d.deal, before: d.before, hint: cost, ...pick });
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
        olds.set(a.id, { why: a.acct === g.acct ? 'name' : 'frame', to: g.asset });
    g.to = same.find((a) => a.id === g.asset)?.acct || g.acct;
  }
  const drops = new Set(),
    firsts = firstHeld();
  // 名前だけ違う銘柄が、同じ新しい資産にならないように、IDは銘柄ごとに決まる
  const tie = (v) => {
    const g = v.group;
    delete v.group;
    return Object.assign(v, { asset: g.asset, acct: g.to, aka: [...g.raws] });
  };
  for (const row of rows) if (row.v.group) tie(row.v);

  // 買った記録のない銘柄は、最初に出てきた月のはじめに、移管で入ったものとして購入にする（本人の希望）。
  // IDは銘柄ごとに1つなので、あとで前の月の報告書を読むと、その月の内容に直るか、いらなくなれば消える
  function firstHeld() {
    const out = [],
      done = new Set(),
      reading = new Set(rows.map((x) => x.id)),
      live = (id) => (ctx.record(id)?.deleted ? null : ctx.record(id)?.data),
      add = (r, kind, id, name, day, qty, cost, exact, v, gap) => {
        const memo = `移管（買った額は${exact ? '平均取得単価から計算' : '最初の評価額で仮置き'}）`;
        push(r, 1, kind, { ...v, date: day, amount: cost, name, deal: true, who: '', memo }, { id, at: r.file });
        out.push({ id, name, day, qty, cost, exact, acct: v.acct || '', gap });
      };
    for (const [i, r] of order.entries()) {
      if (!r.listed) continue;
      const month = [`${r.base.slice(0, 7)}-01`, ctx.start.date].sort()[1],
        before = order[i - 1],
        // すぐ前の月の報告書も読んでいるか。読んでいれば、買付の行を見落としている疑いがある
        next = !!before?.listed && gapDays(before.base, { date: r.base }) < 35,
        by = new Map();
      for (const [k, qty] of r.left) {
        const g = groups.get(k);
        if (!g) continue;
        const t = by.get(g.asset) || { g, qty: 0, keys: [] };
        t.qty += qty;
        t.keys.push(k);
        by.set(g.asset, t);
      }
      for (const [id, { g, qty, keys }] of by) {
        if (done.has(id)) continue;
        done.add(id);
        const deals = r.moved.filter((d) => ['buy', 'sell', 'in', 'out'].includes(d.type) && keys.includes(`${d.acct}|${canon(d.name)}`)),
          day = [month, ...deals.map((d) => d.date)].sort()[0],
          fid = `rk-first-${id}`,
          was = live(fid);
        if (was && was.date <= day) continue;
        // 社名が変わる前の銘柄に付けた移管は、作り直す
        for (const [o, { why, to }] of olds) if (to === id && why === 'name' && live(`rk-first-${o}`)?.date >= day) drops.add(`rk-first-${o}`);
        if (was && !(qty > 0)) drops.add(fid);
        if (!(qty > 0)) continue;
        const own = stocks.find((a) => a.id === id),
          prior = ctx.moves.some(
            (m) =>
              m.type === 'buy' &&
              m.id !== fid &&
              !drops.has(m.id) &&
              (m.assetId === id
                ? m.id.startsWith('rk-')
                  ? m.date < day && !reading.has(m.id)
                  : m.date <= r.base
                : olds.get(m.assetId)?.to === id && m.date < day && !reading.has(m.id) && (olds.get(m.assetId).why === 'name' || m.date >= '2024')),
          );
        if (own?.opening || prior) continue;
        const buys = deals.filter((d) => d.type === 'buy'),
          grown = sum(deals.filter((d) => d.type === 'in').map((d) => d.qty)),
          c = g.acct === 'tokutei' && r.costs.find((x) => canon(x.name) === canon(g.name)),
          sold = deals.some((d) => d.type === 'sell' || d.type === 'out'),
          known = c ? Math.round(sold ? (c.cost / c.qty) * qty : c.cost - sum(buys.map((d) => d.amount))) : 0,
          cost = known > 0 ? known : Math.round(unitOf(r, g) * (sold ? qty : qty + grown));
        if (!(cost > 0)) {
          poor.add(canon(g.name));
          continue;
        }
        add(r, '株式購入', fid, g.name, day, qty, cost, known > 0, { acct: g.acct, qty, group: g }, next);
      }
      // 債券。手で入れた債券があれば、名前が違うだけの同じものかもしれないので、作らない
      for (const x of r.bonds) {
        const k = canon(x.name),
          fid = `rk-bond-first-${k}`,
          was = live(fid);
        if (done.has(fid)) continue;
        done.add(fid);
        const buys = r.moved.filter((d) => d.bond && d.type === 'buy' && canon(d.name) === k),
          qty = (x.qty || 0) - sum(buys.map((d) => d.qty || 0)),
          own = ctx.assets.filter((a) => a.type === 'deposit' && a.form === '債券'),
          lots = own.filter((a) => nameKey(a.name) === k).flatMap((a) => [a, ...ctx.moves.filter((m) => m.type === 'more' && m.assetId === a.id)]);
        if (was && was.date <= month) continue;
        if (was && !(qty > 0)) drops.add(fid);
        if (!(qty > 0) || own.some((a) => !a.id.startsWith('rk-')) || lots.some((a) => a.id !== fid && a.date < month)) continue;
        const c = r.costs.find((y) => canon(y.name) === k),
          rate = x.cur === 'JPY' ? 1 : r.rates[x.cur] || 0,
          cost = Math.round(c ? (c.cost / c.qty) * qty : (((x.value || 0) * rate) / x.qty) * qty);
        if (!(cost > 0)) poor.add(k);
        else add(r, '債券購入', fid, x.name, month, qty, cost, !!c, { broker: true, bond: true, qty }, next);
      }
    }
    const odd = out.filter((x) => x.gap);
    if (odd.length)
      notes.push(
        `${odd.map((x) => `「${x.name}」（${slash(x.day).slice(0, 7)}）`).join('、')}は、前の月の報告書になく、この月に買付や入庫の行も見つかりません。移管として入れますが、読めていない行があるかもしれません。「入れられない」に同じ銘柄の行がないか、確かめてください`,
      );
    return out;
  }

  // 4. 基準日の時価。2つの枠を1つの銘柄に結び付けていれば合計する
  const asks = new Map();
  // その銘柄の、前（なければ次）の月の値段。あいだに分割があれば、分割後の値段に直す。入れた値段が分割前のものでないかを見分ける
  const ratio = (r, k) =>
      kinds
        .filter((s) => s.as === 'split' && s.before > 0 && s.k === k && s.base === r.base)
        .map((s) => (s.before + s.qty) / s.before)[0] || 1,
    around = (r, x) => {
      const k = canon(x.name),
        i = order.indexOf(r),
        at = (o) => o && gapDays(o.base, { date: r.base }) < 35 && [...o.holdings, ...o.bonds].find((y) => canon(y.name) === k && !y.blank && y.value && y.qty && y.cur === x.cur),
        unit = (y) => (y.value * y.per) / y.qty,
        a = at(order[i - 1]),
        b = at(order[i + 1]);
      if (a) return { day: order[i - 1].base, price: unit(a) / ratio(r, k) };
      return b ? { day: order[i + 1].base, price: unit(b) * ratio(order[i + 1], k) } : null;
    };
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
      const key = priceKey(r, x);
      if (x.blank && x.qty) {
        const id = r.bonds.includes(x) ? ctx.assets.find((a) => a.type === 'deposit' && nameKey(a.name) === nameKey(x.name))?.id : g.asset,
          done = ctx.moves.some((m) => m.type === 'value' && m.assetId === id && m.date === r.base),
          q = asks.get(key);
        if (q) q.qty += x.qty;
        // もう時価を入れてあれば、たずねない
        else if (!done || prices.get(key))
          asks.set(key, {
            key,
            name: g.name,
            day: r.base,
            qty: x.qty,
            per: x.per,
            cur: x.cur,
            bond: r.bonds.includes(x),
            text: prices.get(key) || '',
            split: kinds.find((s) => s.as === 'split' && s.k === canon(x.name) && s.base === r.base),
            near: around(r, x),
            poor: poor.has(canon(x.name)),
          });
      } else if (x.blank) notes.push(`「${x.name}」は、${slash(r.base)}の報告書に評価金額も数量もないので、その日の時価は入れません`);
      if (x.value === null) {
        t.none = true;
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
  for (const q of asks.values()) {
    const n = readNum(q.text);
    q.bad = !!q.text && !(n > 0);
    q.value = n > 0 ? (n * q.qty) / q.per : null;
    // 分割前の値段や、あとの分割に合わせて直された値段は、前後の月と大きく違う
    q.far = !!q.near && n > 0 && Math.abs(Math.log(n / q.near.price)) > Math.log(1.45);
  }
  // 5. 前の版で枠を分けずに入れた時価のうち、枠ごとの時価に置き換わるもの
  for (const m of ctx.moves)
    if (m.type === 'value' && m.csv && olds.has(m.assetId) && byBase.get(m.date)?.listed && !byBase.get(m.date).total.has(m.assetId))
      drops.add(m.id);
  return { rows, groups: [...groups.values()], shares: kinds, asks: [...asks.values()], firsts, notes, reports, drops, olds };
}

// 報告書の行の扱いを決める。枠を分けずに入れていた銘柄が空になれば、その銘柄も消す
export function planReports(m, ctx, picks) {
  const p = plan(m.rows, { ...ctx, assets: ctx.assets.filter((x) => !m.drops.has(x.id)), moves: ctx.moves.filter((x) => !m.drops.has(x.id)), dropped: ctx.assets.filter((x) => m.drops.has(x.id)) }, picks);
  p.notes = p.folded.map((x) => `前に別々に入れた「${x.name}」の購入${x.n}件を、1つの銘柄にまとめます。金額と日付は変わりません`);
  if (!p.list.length || !(m.olds.size || m.drops.size)) return p;
  const gone = new Set(m.drops);
  for (const [id, { why }] of m.olds) {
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
