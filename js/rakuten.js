// 楽天証券の「取引残高報告書」のCSV（YYYYMMDD_torizan.csv。1か月に1つ）を読み、csv.js の plan に渡す行にする。画面や保存に依存しない
//
// 1つのファイルに、いくつもの表が入っている。表の数や順番は決めつけず、見出しの列の名前で見分ける。使うのは次の2つだけ
//   お預り残高: 基準日に持っている銘柄と評価額 → 基準日の時価
//   取引明細（金銭及び有価証券の推移）: 受渡日ごとの売買・配当・税金 → 株式購入、株式売却、実収入、実支出
// 「【受渡日が基準日翌日以降】」の取引明細は、次の月の報告書にも載るので、ここでは使わない
// 残高は受渡日で数えられているので、売買も受渡日で記録する。入金・出金・振替は、口座の残高を管理しないので使わない
import { cells, gapDays, near, readDate, readNum } from './csv.js';
import { nameKey, sum } from './lib.js';
import { RATE, run } from './money.js';

const BROKER = '楽天証券';
export const isRakuten = (text) => /お預り残高|金銭及び有価証券の推移|お預り金の減少/.test(text);
const flat = (v) =>
    String(v ?? '')
      .normalize('NFKC')
      .replace(/\s+/g, ' ')
      .trim(),
  tight = (v) => flat(v).replace(/\s/g, '');
// 「-」や空は null。「1,000(20)」のようにポイントの数が付いていれば、前の数だけを読む
const num = (v) => {
  const t = tight(v).replace(/\(.*\)$/, '');
  return /^[-―‐ー]?$/.test(t) ? null : readNum(t);
};
// 銘柄の名前から、証券コードと、投資信託の「再投資コース」を外す
const stockName = (v) =>
  flat(v)
    .replace(/ ?\([0-9A-Z.]{1,6}\)$/, '')
    .replace(/ ?(再投資|受取)コース$/, '')
    .trim();
const account = (v) => {
  const t = tight(v);
  if (/特定/.test(t)) return 'tokutei';
  if (/一般/.test(t)) return 'ippan';
  return /^N|NISA|非課税|成長|つみたて/.test(t) ? 'nisa' : '';
};
const money = (v) => (/円|JPY/.test(flat(v)) ? 'JPY' : /[A-Z]{3}/.exec(flat(v).replace('USドル', 'USD'))?.[0] || '');

const TABLES = {
  holdings: { cls: /^商品/, acct: /^口座/, name: /^銘柄/, qty: /^数量/, value: /^評価金額/, note: /^備考/ },
  ledger: { date: /^受渡/, trade: /^約定/, cur: /^通貨名/, deal: /^取引/, name: /銘柄/, qty: /^数量/, out: /減少/, in: /増加/ },
};
const MUST = { holdings: ['cls', 'acct', 'name', 'value'], ledger: ['date', 'deal', 'name', 'out', 'in'] };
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
  if (/買付|再投資|購入/.test(deal)) return 'buy';
  if (/売付|売却|解約|償還|買取/.test(deal)) return 'sell';
  if (/配当|分配/.test(deal)) return 'dividend';
  if (/貸株|金利|利息|利金/.test(deal)) return 'interest';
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
  const out = { file, base, holdings: [], deals: [], skipped: 0, bads: [], others: [], later: 0, rates: {}, listed: false };
  let t = null,
    cur = 'JPY',
    title = '',
    top = false; // 題名のすぐ下の、見出しの行か
  cells(text.replace(/^\uFEFF/, ''), ',').forEach((row, i) => {
    const full = row.filter((c) => !/^[-―‐ー]?$/.test(tight(c))),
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
        value = num(cell('value')),
        raw = { date: base, kind: '時価', name, amount: flat(cell('value')) };
      if (/金銭/.test(cls) || !cls) return;
      const r = /([\d.,]+)\s*円\s*\/\s*([A-Z]{3})/.exec(flat(cell('note')));
      if (r) out.rates[r[2]] = readNum(r[1]);
      if (/債/.test(cls) && !/投信/.test(cls)) return bad('債券は、「入力」の「債券購入」と「時価」で記録してください', raw);
      if (acct === 'ippan' || !acct) return bad(`口座「${flat(cell('acct'))}」は使えません。NISAと特定口座だけを読みます`, raw);
      if (value === null || !name) return bad('銘柄か評価金額を読めません', raw);
      out.holdings.push({ line, name, acct, qty: num(cell('qty')), value, cur: money(row[t.at.value + 1]) || 'JPY' });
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
      type = dealOf(deal, name),
      raw = { date: flat(cell('date')), kind: deal, name, amount: flat(cell('out')) || flat(cell('in')) };
    if (/翌日以降/.test(title) || (date && date > base)) return out.later++;
    if (type === 'cash') return out.skipped++;
    if (!date) return bad(`日付「${raw.date}」を読めません`, raw);
    if (!type) return bad(`取引「${deal}」は、読み方が決まっていません。必要なら「入力」から記録してください`, raw);
    const acct = account(deal) || account(cell('acct')),
      amount = type === 'buy' ? (minus ?? plus) : type === 'tax' ? (minus || 0) - (plus || 0) : (plus ?? minus);
    if (acct === 'ippan') return bad('一般口座の取引は使えません。NISAと特定口座だけを読みます', raw);
    if (!amount) return bad('金額がないので、読めません', raw);
    out.deals.push({
      line,
      type,
      deal,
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
// reports: readReport の結果。ctx: plan と同じもの。links: 銘柄（口座と名前）→ 結び付ける資産のID（本人が選んだもの。空なら新しい銘柄）
// 返すもの: rows（plan に渡す行）、groups（銘柄ごとの結び付け先）、notes（知らせること）、reports（基準日ごとに1つにまとめたもの）
export function statementRows(input, ctx, links = new Map()) {
  const notes = [],
    byBase = new Map(),
    order = [...input].sort((a, b) => (a.base < b.base ? -1 : a.base > b.base ? 1 : 0));
  for (const r of order) {
    const was = byBase.get(r.base);
    if (was) notes.push(`${r.base.replace(/-/g, '/')}のファイルが2つあります（${was.file}、${r.file}）。時価は、あとのファイルを使います`);
    byBase.set(r.base, r);
  }
  const reports = [...byBase.values()];

  // 1. 銘柄をまとめる。取引明細では名前が途中で切れていることがあるので、前の部分が合う銘柄が1つだけなら同じとみなす
  const held = new Map(order.flatMap((r) => r.holdings.map((x) => [nameKey(x.name), x.name])));
  const canon = (name) => {
    const k = nameKey(name);
    if (held.has(k)) return k;
    const l = [...held.keys()].filter((x) => Math.min(x.length, k.length) >= 4 && (x.startsWith(k) || k.startsWith(x)));
    return l.length === 1 ? l[0] : k;
  };
  const stocks = ctx.assets.filter((a) => a.type === 'stock'),
    accts = new Map(),
    seen = (k, acct) => acct && accts.set(k, (accts.get(k) || new Set()).add(acct));
  for (const r of order) for (const x of [...r.holdings, ...r.deals]) seen(canon(x.name), x.acct);
  for (const a of stocks) for (const n of [a.name, ...(a.aka || [])]) seen(canon(n), a.acct);
  const only = (k) => (accts.get(k)?.size === 1 ? [...accts.get(k)][0] : '');
  const groups = new Map(),
    group = (name, acct) => {
      const k = canon(name),
        key = `${acct}|${k}`;
      if (!groups.has(key)) groups.set(key, { key, acct, name: held.get(k) || name, raws: new Set(), buys: [] });
      groups.get(key).raws.add(nameKey(name));
      return groups.get(key);
    };

  // 2. 行を作る。IDは内容から決めるので、同じファイルや重なったファイルを読み直しても増えない
  const rows = [],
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
        x = { ...d, acct: d.acct || (d.type === 'tax' ? 'tokutei' : only(k)) },
        c = [x.type, x.acct, x.date, x.amount, x.cur, nameKey(x.name)].join('-'),
        n = (count.get(c) || 0) + 1;
      count.set(c, n);
      x.id = `rk-${c}-${n}`;
      if (ids.has(x.id)) continue; // ほかのファイルで、もう読んだ行
      ids.add(x.id);
      if (x.cur !== 'JPY') {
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
    // 売る前の数は、基準日の数から逆にたどる。前の月の報告書がなくても分かる
    const left = new Map();
    for (const h of r.holdings) left.set(`${h.acct}|${canon(h.name)}`, (left.get(`${h.acct}|${canon(h.name)}`) || 0) + (h.qty || 0));
    const back = deals
      .filter((d) => ['buy', 'sell'].includes(d.type))
      .sort((a, b) =>
        a.date !== b.date ? (a.date < b.date ? 1 : -1) : a.type !== b.type ? (a.type === 'sell' ? -1 : 1) : b.line - a.line,
      );
    for (const d of back) {
      const k = `${d.acct}|${canon(d.name)}`,
        q = left.get(k) || 0;
      if (d.type === 'buy') left.set(k, q - (d.qty || 0));
      else left.set(k, (d.held = q + (d.qty || 0)));
    }
    // 売却で引かれた税金は、同じ日の特定口座の売却に、金額の割合で分ける。売却のない日の徴収と還付は、実支出にする
    const taxes = deals.filter((d) => d.type === 'tax');
    for (const day of new Set(taxes.map((d) => d.date))) {
      const all = sum(taxes.filter((d) => d.date === day).map((d) => d.amount)),
        sells = deals.filter((d) => d.type === 'sell' && d.acct === 'tokutei' && d.date === day);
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
        o = { id: d.id, raw: d.raw, ...(d.info && { info: d.info }) };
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
            name: held.get(canon(d.name)) || d.name,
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
  // 3. 基準日の時価。成長投資枠とつみたて投資枠のように、同じ銘柄が分かれていれば合計する
  for (const r of reports) {
    const total = new Map();
    for (const x of r.holdings) {
      const rate = x.cur === 'JPY' ? 1 : r.rates[x.cur],
        g = group(x.name, x.acct);
      if (!rate) {
        push(
          r,
          x.line,
          '時価',
          {},
          { raw: { date: r.base, kind: '時価', name: x.name, amount: x.value.toLocaleString() }, why: ['評価金額を円に直せません'] },
        );
        continue;
      }
      const t = total.get(g.key) || { g, value: 0, qty: 0, line: x.line };
      t.value += x.value * rate;
      t.qty += x.qty || 0;
      total.set(g.key, t);
    }
    r.total = total;
    for (const { g, value, line: at } of total.values())
      push(
        r,
        at,
        '時価',
        { date: r.base, amount: Math.round(value), name: g.name, acct: g.acct, group: g, deal: true },
        { id: `rk-value-${g.key}-${r.base}` },
      );
  }

  // 4. 銘柄を、今ある資産に結び付ける。選んだもの、前に結び付けたもの、同じ名前、同じ額の購入があるもの、の順に探す
  const buys = new Map();
  for (const m of ctx.moves) if (m.type === 'buy' && !m.id.startsWith('rk-')) near.add(buys, m.assetId, m);
  for (const g of groups.values()) {
    const same = stocks.filter((a) => a.acct === g.acct),
      own = `rk-stock-${g.acct}-${[...g.raws].sort()[0]}`,
      find = (fn) => same.find(fn)?.id,
      pick = links.get(g.key);
    g.list = same;
    const score = same
      .map((a) => ({
        id: a.id,
        n: g.buys.filter((b) => (buys.get(a.id) || []).some((m) => m.amount === b.amount && gapDays(m.date, b) <= near.days)).length,
      }))
      .filter((x) => x.n)
      .sort((a, b) => b.n - a.n);
    const known =
      find((a) => (a.aka || []).some((n) => g.raws.has(n))) ||
      find((a) => nameKey(a.name) === nameKey(g.name) || g.raws.has(nameKey(a.name)));
    g.guess = !known && !!score.length && score[0].n !== score[1]?.n;
    g.asset = pick === '' ? own : (pick && find((a) => a.id === pick)) || known || (g.guess ? score[0].id : own);
    g.fresh = !same.some((a) => a.id === g.asset);
    g.known = !!known && !pick;
  }
  // 名前だけ違う銘柄が、同じ新しい資産にならないように、IDは銘柄ごとに決まる
  for (const row of rows)
    if (row.v.group) {
      const g = row.v.group;
      delete row.v.group;
      Object.assign(row.v, { asset: g.asset, aka: [...g.raws] });
    }
  return { rows, groups: [...groups.values()], notes, reports };
}

// 取り込んだあとの帳簿と、報告書の残高を見比べる。抜けている月や、入っていない売却に気づけるようにする
export function compareHeld({ reports, groups }, after) {
  const out = [],
    told = new Set();
  for (const r of reports) {
    if (!r.listed) continue;
    const day = r.base.replace(/-/g, '/'),
      items = run({ ...after, txs: [], incomes: [] }, r.base).items;
    for (const g of groups) {
      if (told.has(g.key)) continue;
      const moves = after.moves.filter((m) => m.assetId === g.asset && ['buy', 'sell'].includes(m.type) && m.date <= r.base),
        x = items.get(g.asset),
        has = !!x && (x.cost > 0 || x.book > 0),
        want = r.total.get(g.key)?.qty || 0;
      if (!moves.length || !has) continue;
      const counted = moves.every((m) => m.qty > 0),
        qty = sum(moves.map((m) => (m.type === 'buy' ? m.qty : -m.qty)));
      const say =
        !want && !r.total.has(g.key)
          ? `家計簿には残っていますが、${day}の報告書にはありません`
          : counted && want && Math.abs(qty - want) > 0.5
            ? `${day}の数量は、報告書では${want.toLocaleString()}、取り込んだ売買では${qty.toLocaleString()}です`
            : '';
      if (say) {
        told.add(g.key);
        out.push(`「${g.name}」は、${say}。間の月の報告書が抜けていないか、確かめてください`);
      }
    }
  }
  return out;
}
