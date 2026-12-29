// 記録をまとめて入れるCSVの、ひな形と読み取り。1行に1件、すべての区分を同じ列で書く。画面や保存に依存しない
//
// 記録のIDは「csv-区分-日付-金額-名前-相手-連番」。同じ行を読み直すと同じIDになり、二重にならない。
// 前からある記録（手で入れたもの、以前の形のCSVで入れたもの）とは、区分・日付・金額で照らし合わせ、同じものがあれば本人が選ぶまで入れない
//
// ほかのアプリ（カーライフ）が書き出したCSVの支出には、記録IDの列がある。記録の ref に覚え、日付・金額・名前が変わっても同じ記録を直す。
// 1件を分けた行は「元の記録ID~分けた名前」。分け方が変わってなくなった行は、家計簿からも消す
import * as M from './money.js';
import { FAR, isDate, nameKey, sum } from './lib.js';
import { ACCT, ACCT_WORDS, acctOfWord, formOf, isNisa } from './names.js';
import { findPath } from './tags.js';

export const COLS = ['日付', '区分', '金額', '名前', '相手', 'カテゴリ', '口座', '売った数', '売る前の数', 'メモ'];
// あれば読む列。支出だけで使い、ひな形には出さない
export const MORE = { ref: '記録ID', marks: '集計タグ' };
const KEYS = ['date', 'kind', 'amount', 'name', 'who', 'cat', 'acct', 'sold', 'held', 'memo'],
  MUST = ['日付', '区分', '金額'];
const INFO = '説明',
  EXAMPLE = '例',
  CAT = '大 > 中 > 小',
  PENSION = '税金・社会保険料 > 社会保険料 > 国民年金保険料';

// 区分ごとの、書く列。値が「!」で始まる列は必ず書く。side は記録が並ぶ側。name と who は、その列に何を書くか
//   type: tx 支出 / income 収入 / debt 借入 / lend 預けた・貸した / buy 株の購入、と、すでにあるものに結び付ける repay・pay・back・sell・value
export const KINDS = {
  実支出: {
    type: 'tx',
    name: '品目',
    who: 'お店',
    cat: '!',
    note: '還付されたお金は、マイナスの金額で書きます。',
    eg: ['2025/03/25', 7000, '所得税', '', '税金・社会保険料 > 税金 > 所得税'],
  },
  未払い: {
    type: 'tx',
    due: true,
    name: '!品目',
    who: '支払先',
    cat: '!',
    note: '実支出のうち、まだ払っていないものです。払ったら、同じ名前で「未払い精算」を書きます。',
    eg: ['2024/05/31', 16980, '国民年金 2024年5月分', '', PENSION],
  },
  未払い精算: {
    type: 'pay',
    name: '!未払いの名前',
    who: '支払先',
    note: '金額は、手数料も含めて払った額です。残りより多い分は手数料になり、少なければ一部だけ払ったことになります。',
    eg: ['2026/02/10', 17000, '国民年金 2024年5月分'],
  },
  借金返済: {
    type: 'repay',
    name: '!借金の名前',
    who: '返済先',
    note: '残りより多い分は、利息・手数料になります。',
    eg: ['2024/06/27', 10000, 'みほん銀行ローン'],
  },
  立替払い: {
    type: 'tx',
    refund: true,
    name: '品目',
    who: 'お店',
    cat: '!',
    note: '会社などからあとで戻る支出です。',
    eg: ['2025/05/12', 13000, '新幹線', '', '出張 > 交通費'],
  },
  定期預金預け入れ: { type: 'lend', form: '定期預金', name: '!預金の名前', who: '預け先', eg: ['2024/04/01', 300000, 'みほん銀行定期A'] },
  債券購入: { type: 'lend', form: '債券', name: '!債券の名前', who: '購入先', eg: ['2023/01/16', 100000, 'みほん国債'] },
  貸付: { type: 'lend', form: '人に貸したお金', name: '!貸付の名前', who: '貸した相手', eg: ['2023/05/10', 50000, '友人Aへの貸付'] },
  株式購入: {
    type: 'buy',
    name: '!銘柄',
    who: '購入先',
    acct: '!',
    note: '口座は、NISA（2023年まで）、NISA成長投資枠、NISAつみたて投資枠、特定口座のどれかです。投資信託も同じです。金額は、手数料も含めて払った額です。買い足しも1行ずつ書きます。',
    eg: ['2024/01/10', 100000, 'みほん全世界株式', '', '', 'NISA成長投資枠'],
  },
  実収入: {
    type: 'income',
    side: 'income',
    name: '名目',
    who: '支払元',
    cat: '!',
    note: '給与は、税金などが引かれる前の総支給額です。引かれた税金は「実支出」に別の行で書きます。',
    eg: ['2025/03/25', 250000, '3月分', '架空商事', '勤労収入 > 給与'],
  },
  借入: {
    type: 'debt',
    side: 'income',
    name: '借金の名前',
    who: '!借入元',
    cat: '貸与型の奨学金だけ「奨学金 > 貸与型」',
    note: '名前が空なら、借入元を名前にします。同じ名前の借金がもうあれば、そこへの追加になります。',
    eg: ['2024/05/27', 240000, 'みほん銀行ローン', 'みほん銀行'],
  },
  定期預金引き出し: {
    type: 'back',
    form: '定期預金',
    side: 'income',
    name: '!預金の名前',
    who: '',
    note: '金額は、税金を引いた後の受け取った額です。残りより多い分は利息になり、少なければ一部だけ引き出したことになります。',
    eg: ['2025/04/01', 300240, 'みほん銀行定期A'],
  },
  債券償還: {
    type: 'back',
    form: '債券',
    side: 'income',
    name: '!債券の名前',
    who: '',
    note: '満期の前に売ったときも同じです。残りとの差は損益になります。',
    eg: ['2026/01/15', 100200, 'みほん国債'],
  },
  貸付回収: {
    type: 'back',
    form: '人に貸したお金',
    side: 'income',
    name: '!貸付の名前',
    who: '',
    note: '残りより少なければ、一部だけ戻ったことになります。',
    eg: ['2023/10/31', 20000, '友人Aへの貸付'],
  },
  株式売却: {
    type: 'sell',
    side: 'income',
    name: '!銘柄',
    who: '',
    acct: '2つ以上の口座で持っているときは必須',
    sold: '一部だけ売ったとき',
    held: '一部だけ売ったとき',
    note: '金額は、手数料を引いた、税金を引く前の額です。税金は税率から計算します。',
    eg: ['2025/06/20', 60000, 'みほん全世界株式', '', '', 'NISA成長投資枠', 50, 100],
  },
  時価: {
    type: 'value',
    name: '!銘柄か債券の名前',
    who: '',
    acct: '2つ以上の口座で持っているときは必須',
    note: 'その日の評価額の合計です。好きな日付で、何回でも書けます。前の時価（なければ買った額）との差が、その日の損益になります。',
    eg: ['2024/09/30', 115000, 'みほん全世界株式', '', '', 'NISA成長投資枠'],
  },
};
// 支出の区分。同じ記録のまま、互いに変えられる
const SPEND = Object.keys(KINDS).filter((k) => KINDS[k].type === 'tx');
// 楽天証券の報告書だけから作る、株数だけが増える行。ひな形には出さない
const SHARES = { type: 'shares' };
const defOf = (kind) => KINDS[kind] || SHARES;
const kindOf = (t) => Object.keys(KINDS).find((k) => same(k, t));
export const need = (k, col) => {
  const v = KINDS[k][col];
  return v ? (v.startsWith('!') ? { must: true, text: v.slice(1) } : { text: v }) : null;
};

// ---------- 文字と数字 ----------
const flat = (v) =>
    String(v ?? '')
      .normalize('NFKC')
      .trim(),
  quote = (v) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
const same = (a, b) => nameKey(a) === nameKey(b);
const slash = (d) => (d || '').replace(/-/g, '/');
const csvText = (rows) => `\uFEFF${rows.map((r) => COLS.map((_, i) => quote(String(r[i] ?? ''))).join(',')).join('\r\n')}\r\n`;
const nice = (n) => `¥${n.toLocaleString('ja-JP')}`;
export function readDate(text) {
  const t = flat(text)
      .replace(/[(][^)]*[)]/g, '')
      .replace(/[\sT]+\d{1,2}:\d{2}.*$/, '')
      .trim(),
    m = /^(\d{4})\s*[年./-]\s*(\d{1,2})\s*[月./-]\s*(\d{1,2})日?$/.exec(t) || /^(\d{4})(\d{2})(\d{2})$/.exec(t);
  const d = m && `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  return d && isDate(d) ? d : null;
}
export const readNum = (text) => {
  const t = flat(text)
    .replace(/[,¥\\円\s]/g, '')
    .replace(/^[−▲△]/, '-');
  return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : null;
};
const readYen = (text) => {
  const n = readNum(text);
  return Number.isSafeInteger(n) ? n : null;
};
// Numbers と Excel が書き出す文字コード（UTF-8、UTF-16、シフトJIS）を見分ける
export function decode(buf) {
  const b = new Uint8Array(buf);
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(b);
  } catch {
    return new TextDecoder('shift_jis').decode(b);
  }
}
export function cells(text, sep) {
  const rows = [];
  let row = [],
    cell = '',
    q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') {
        cell += '"';
        i++;
      } else q = false;
    } else if (c === '"') q = true;
    else if (c === sep) {
      row.push(cell);
      cell = '';
    } else if (c === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (c !== '\r') cell += c;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

// ---------- ひな形 ----------
export const template = () =>
  csvText([
    COLS,
    ...Object.keys(KINDS).map((k) => [
      '必須',
      `${INFO}: ${k}`,
      '必須',
      ...['name', 'who', 'cat', 'acct', 'sold', 'held'].map((c) => {
        const n = need(k, c),
          text = n && (c === 'cat' && n.must ? CAT : n.text);
        return n ? `${n.must ? '必須' : '任意'}${text ? `（${text}）` : ''}` : '';
      }),
      '任意',
    ]),
    ...Object.entries(KINDS).map(([k, { eg }]) => [eg[0], `${EXAMPLE}: ${k}`, ...eg.slice(1)]),
  ]);

// ---------- 読み取り ----------
// 以前の形のCSVなら、その見分けが付くように理由を返す
function wrongForm(all) {
  const has = (...n) => all.slice(0, 12).some((r) => n.every((x) => r.some((c) => same(c, x)))),
    now = `今の形は、見出しが「${COLS.join(',')}」で、1行に1件ずつ書きます。`;
  if (has('種類', '最初の額')) return `以前の「1つの資産を1行に、年末ごとの額を横に並べる形」のCSVなので、読み込めません。${now}`;
  if (has('種類', '日付')) return `以前の「種類」で分ける形のCSVなので、読み込めません。${now}`;
  if (has('日付', '入金') || has('摘要', '残高'))
    return `通帳のCSVか、以前の形の「収入を分類する」のCSVなので、読み込めません。「収入を分類する」の新しい版で書き出し直してください。${now}`;
  return `見出しの行が見つかりません。${now}`;
}
export function parse(text) {
  const body = text.replace(/^\uFEFF/, ''),
    first = body.split('\n', 12).find((l) => l.includes('日付')) || '',
    sep = ['\t', ';'].find((s) => first.includes(s) && !first.includes(',')) || ',',
    all = cells(body, sep);
  const top = all.findIndex((r) => MUST.every((n) => r.some((c) => same(c, n))));
  if (top < 0) throw new Error(wrongForm(all));
  if (all[top].some((c) => same(c, '入金'))) throw new Error(wrongForm(all));
  const at = COLS.map((l) => all[top].findIndex((c) => same(c, l))),
    more = Object.entries(MORE).map(([k, l]) => [k, all[top].findIndex((c) => same(c, l))]),
    unknown = all[top].map((c) => c.trim()).filter((c) => c && ![...COLS, ...Object.values(MORE)].some((l) => same(l, c))),
    rows = [],
    lines = new Map(),
    count = new Map();
  let skipped = 0;
  all.slice(top + 1).forEach((r, i) => {
    const raw = Object.fromEntries(KEYS.map((k, n) => [k, at[n] < 0 ? '' : (r[at[n]] || '').trim()]));
    if (!Object.values(raw).some(Boolean)) return;
    if (new RegExp(`^(${INFO}|${EXAMPLE})\\s*[:：]`).test(raw.kind)) {
      skipped++;
      return;
    }
    const row = { line: top + 2 + i, raw, ...readRow(raw) };
    readMore(row, Object.fromEntries(more.filter(([, n]) => n >= 0).map(([k, n]) => [k, (r[n] || '').trim()])));
    if (row.ref) {
      if (lines.has(row.ref)) (row.why ??= []).push(`記録ID「${row.ref}」が、${lines.get(row.ref)}行目にもあります`);
      else lines.set(row.ref, row.line);
    }
    if (!row.why) {
      const k = [row.kind, row.v.date, row.v.amount, nameKey(row.v.name || ''), nameKey(row.v.who || '')].join('-'),
        n = (count.get(k) || 0) + 1;
      count.set(k, n);
      row.id = `csv-${k}-${n}`;
    }
    rows.push(row);
  });
  return { rows, skipped, unknown };
}
// 記録IDと集計タグ。列がなければ何もしない。集計タグの列だけがあって空なら、付けない（marks は空の一覧）
function readMore(row, x) {
  if (!SPEND.includes(row.kind)) {
    const l = Object.keys(x).filter((k) => x[k]);
    if (row.kind && l.length) row.extra = [...(row.extra || []), ...l.map((k) => MORE[k])];
    return;
  }
  if (x.ref) {
    if (x.ref.length > 100 || /[\s\p{C}]/u.test(x.ref)) (row.why ??= []).push('記録IDを読めません。100文字までで、空白を入れずに書いてください');
    else row.ref = x.ref;
  }
  if (x.marks !== undefined)
    row.v.marks = x.marks
      .split(/[、，,;；\n]/)
      .map((m) => m.trim())
      .filter(Boolean);
}
function readRow(raw) {
  const kind = kindOf(raw.kind);
  if (!kind)
    return { why: [raw.kind ? `区分「${raw.kind}」は使えません。使えるのは、${Object.keys(KINDS).join('、')}です` : '区分が空です'] };
  const K = KINDS[kind],
    why = [],
    v = {},
    extra = [],
    minus = ['実支出', '立替払い'].includes(kind),
    zero = minus || ['value', 'income'].includes(K.type);
  v.date = readDate(raw.date);
  if (!v.date) why.push(raw.date ? `日付「${raw.date}」を読めません。「2025/4/1」の形で書いてください` : '日付が空です');
  v.amount = readYen(raw.amount);
  if (v.amount === null || (v.amount < 0 && !minus) || (!v.amount && !zero))
    why.push(
      raw.amount
        ? `金額「${raw.amount}」は使えません。${minus ? '整数' : zero ? '0以上の整数' : '1以上の整数'}で書いてください`
        : '金額が空です',
    );
  for (const c of ['name', 'who', 'cat', 'acct', 'sold', 'held']) {
    const n = need(kind, c),
      label = COLS[KEYS.indexOf(c)];
    if (raw[c] && !n) extra.push(label);
    if (n?.must && !raw[c]) why.push(`${label}が空です${n.text ? `（${n.text}）` : ''}`);
  }
  for (const c of ['name', 'who']) if (raw[c] && need(kind, c)) v[c] = raw[c].replace(/\s*\n\s*/g, ' ');
  if (raw.cat && need(kind, 'cat'))
    v.cat = raw.cat
      .split(/[>＞›]/)
      .map((x) => x.trim())
      .filter(Boolean);
  if (v.cat?.length > 3) why.push('カテゴリは「大 > 中 > 小」の3つまでです');
  if (raw.acct && need(kind, 'acct')) {
    v.acct = acctOfWord(Object.keys(ACCT_WORDS).find((k) => same(ACCT_WORDS[k], raw.acct)));
    if (!v.acct) why.push(`口座「${raw.acct}」は使えません。使えるのは、${Object.values(ACCT).join('、')}です`);
  }
  if (K.type === 'sell' && (raw.sold || raw.held)) {
    v.sold = readNum(raw.sold);
    v.held = readNum(raw.held);
    if (!(v.sold > 0) || !(v.held > 0)) why.push('一部だけ売ったときは、売った数と売る前の数の両方を書いてください');
    else if (v.sold > v.held) why.push('売った数が、売る前の数より多くなっています');
  }
  if (raw.memo) v.memo = raw.memo.replace(/\r/g, '');
  return { kind, v, ...(why.length && { why }), ...(extra.length && { extra }) };
}

// ---------- 今ある記録との照らし合わせ ----------
// CSVから入れたあと、家計簿で直したかを見分ける印
const PLAIN = ({ id, csv, aka, createdAt, updatedAt, ...d }) =>
  JSON.stringify(
    Object.entries(d)
      .filter(([, x]) => x !== undefined && x !== null && x !== '' && x !== false)
      .sort((a, b) => (a[0] < b[0] ? -1 : 1)),
  );
const mark = (d) => {
  let n = 2166136261;
  for (const c of PLAIN(d)) n = Math.imul(n ^ c.codePointAt(0), 16777619) >>> 0;
  return n.toString(36);
};
const dueName = (t, ctx) => t.item || t.place || ctx.catOf(t).at(-1) || '支出',
  month = (d) => `${d.slice(0, 4)}年${Number(d.slice(5, 7))}月`;
// 今ある記録を、CSVの行と同じ項目にする
function known(ctx) {
  const assets = new Map(ctx.assets.map((a) => [a.id, a])),
    txs = new Map(ctx.txs.map((t) => [t.id, t])),
    out = [],
    groups = new Map(),
    fee = (id) => txs.get(`fee-${id}`)?.amount || 0;
  const add = (id, kind, d, v) => out.push({ id, kind, date: d.date, name: '', who: '', ...v, memo: d.memo || '', ref: d.ref });
  for (const t of ctx.txs)
    if (!t.id.startsWith('fee-'))
      add(t.id, t.refund ? '立替払い' : t.due ? '未払い' : '実支出', t, {
        amount: t.amount,
        name: t.due ? dueName(t, ctx) : t.item,
        who: t.place,
        cat: ctx.catOf(t).join(' > '),
      });
  for (const t of ctx.incomes)
    add(t.id, '実収入', t, { amount: t.amount, net: t.net, name: t.about, who: t.payer, cat: ctx.catOf(t).join(' > ') });
  for (const a of ctx.assets)
    if (!a.opening) {
      if (a.type === 'debt')
        add(a.id, '借入', a, { amount: a.got ?? a.amount, name: a.name, who: a.lender, cat: a.loan ? '奨学金 > 貸与型' : '' });
      if (a.type === 'deposit') add(a.id, formOf(a.form).outName, a, { amount: a.amount, name: a.name, who: a.place });
    }
  for (const m of ctx.moves) {
    const a = assets.get(m.assetId),
      t = txs.get(m.assetId);
    if (m.type === 'pay' && t) {
      const k = m.group || m.id;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(m);
    } else if (a && ['more', 'repay', 'back', 'buy', 'sell', 'value'].includes(m.type))
      add(
        m.id,
        { more: a.type === 'deposit' ? formOf(a.form).outName : '借入', repay: '借金返済', back: formOf(a.form).backName, buy: '株式購入', sell: '株式売却', value: '時価' }[m.type],
        m,
        {
          amount: m.amount + (m.type === 'repay' ? fee(m.id) : 0),
          asset: a.id,
          name: a.name,
          who: m.type === 'more' && a.type === 'debt' ? a.lender : m.place,
          acct: ACCT[a.acct],
          cat: m.type === 'more' && a.loan ? '奨学金 > 貸与型' : '',
          sold: m.sold,
          held: m.held,
        },
      );
  }
  // まとめて払った未払い精算は、未払いごとの行に分ける。手数料は、最初の行に含める
  for (const [k, l] of groups)
    l.forEach((m, i) =>
      add(m.id, '未払い精算', m, {
        amount: m.amount + (i ? 0 : fee(k)),
        all: sum(l.map((x) => x.amount)) + fee(k),
        name: dueName(txs.get(m.assetId), ctx),
        who: m.place,
      }),
    );
  return out;
}
// 資産・借金・未払いの記録を、同じ形で書き出す（実支出と実収入は含めない）
export const listText = (ctx) =>
  csvText([
    COLS,
    ...known(ctx)
      .filter((k) => KINDS[k.kind] && !['実支出', '実収入', '立替払い'].includes(k.kind))
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
      .map((k) => [slash(k.date), k.kind, k.amount, k.name, k.who, k.cat, k.acct, k.sold, k.held, k.memo]),
  ]);

const ORDER = { debt: 0, lend: 0, buy: 0, tx: 1, income: 1, shares: 1, pay: 2, repay: 2, back: 2, sell: 2, value: 3 };
// 取引と、手で入れた記録の日付のずれ。約定日と受渡日のどちらで入れていても見つかるように、近いほうで数える
export const gapDays = (date, v) =>
  Math.min(...[v.date, v.trade].filter(Boolean).map((d) => Math.abs(Date.parse(d) - Date.parse(date)) / 864e5));
export const near = {
  days: 7,
  add: (map, key, x) => (map.has(key) ? map.get(key).push(x) : map.set(key, [x])),
};
// 記録IDのある行が、どの記録に当たるかを決める。覚えた記録IDで探し、なければ、記録IDのなかったCSVで入れた同じ行を引き継ぐ
function resolve(rows, ctx) {
  const id = new Map(),
    taken = new Set(),
    set = (r, x) => {
      id.set(r, x);
      taken.add(x);
    },
    refs = rows.filter((r) => r.ref && !r.why),
    fresh = (r) => `ref-${r.ref}`;
  for (const r of refs) if (ctx.refs?.has(r.ref)) set(r, ctx.refs.get(r.ref));
  for (const r of refs) {
    if (id.has(r)) continue;
    const old = ctx.record(r.id);
    set(r, !ctx.record(fresh(r)) && old?.kind === 'tx' && !old.data.ref && !taken.has(r.id) ? r.id : fresh(r));
  }
  return rows.map((r) => ({ ...r, ...(id.has(r) ? { id: id.get(r) } : taken.has(r.id) && { id: `${r.id}-b` }) }));
}
// 支出のカテゴリのうち、家計簿にないもの。前に選んだカテゴリ（catMemo）、画面で選んだカテゴリ（catPicks）、新しく足すカテゴリ、のどれかにする
function spendPaths(rows, ctx) {
  const list = new Map(),
    leafs = new Map(),
    keyOf = (path) => nameKey(path.join('>'));
  for (const { v } of rows) {
    const key = keyOf(v.cat);
    if (leafs.has(key)) continue;
    const { ids, missing } = findPath(ctx.cats, v.cat);
    leafs.set(key, missing.length ? null : ctx.pathOf(ids.at(-1)));
    if (!missing.length) continue;
    const pick = ctx.catPicks?.get(key) ?? ctx.catMemo?.[key] ?? '',
      path = pick ? ctx.pathOf(pick) : [];
    list.set(key, { key, name: v.cat.join(' > '), path: v.cat, to: path.length ? path.at(-1) : '', n: 0, set: !!ctx.catPicks?.has(key) });
    if (path.length) leafs.set(key, path);
  }
  const add = [...list.values()].filter((x) => !x.to),
    made = add.length ? ctx.spendMaker(add.map((x) => x.path)) : { ids: [], made: [] };
  add.forEach((x, i) => leafs.set(x.key, made.ids[i]));
  return { list, made: made.made, tagsOf: (path) => leafs.get(keyOf(path)), of: (path) => list.get(keyOf(path)) };
}
// 集計タグの名前から、今あるタグを探す。「車 > 1号車」のように、個別のタグも書ける
function markFinder(groups = []) {
  const m = new Map();
  for (const g of groups) if (!g.parent) m.set(nameKey(g.name), g.id);
  for (const g of groups) {
    const up = groups.find((x) => x.id === g.parent);
    if (!up) continue;
    m.set(nameKey(`${up.name}>${g.name}`), g.id);
    if (!m.has(nameKey(g.name))) m.set(nameKey(g.name), g.id);
  }
  return (name) => m.get(nameKey(name.replace(/[＞›]/g, '>')));
}
// 手で入れた支出のうち、同じ支払いと思われるもの。日付が数日ずれた同じ金額と、分けて書いた行の合計が同じ金額のものを探す
const SHIFT = 3;
function likely(items, olds, used) {
  const by = new Map(),
    open = (it) => !it.ask;
  for (const k of olds) if (SPEND.includes(k.kind) && !used.has(k.id)) near.add(by, k.amount, k);
  const find = (its, amount, from, to) =>
    (by.get(amount) || [])
      .map((k) => ({ k, gap: gapDays(k.date, its[0].v) }))
      .filter(
        ({ k, gap }) =>
          !used.has(k.id) &&
          gap >= from &&
          gap <= to &&
          its.every((it) => !(it.ref && k.ref) && (k.kind === it.kind || (it.kind === '未払い' && k.kind === '実支出'))) &&
          // 記録IDのない行は、同じ金額がよくあるので、名前かお店も同じものに限る
          (its.length > 1 || its[0].ref || ['name', 'who'].some((c) => k[c] && same(k[c], its[0].v[c] || ''))),
      )
      .sort((a, b) => a.gap - b.gap)[0]?.k;
  const say = (k) => `${[slash(k.date), k.name, k.who, k.cat].filter(Boolean).join('・')}`;
  // 1件を分けた行（記録IDの「~」の前が同じ）、同じ日・同じお店の行、の順に合計を見る
  const together = (from, to) => {
    for (const [keyOf, word] of [
      [(it) => it.ref && `${it.v.date}|${baseRef(it.ref)}`, '分けて書いた'],
      [(it) => it.v.who && `${it.v.date}|${nameKey(it.v.who)}`, '同じ日・同じ相手の'],
    ]) {
      const sets = new Map();
      for (const it of items) if (open(it) && keyOf(it)) near.add(sets, keyOf(it), it);
      for (const its of sets.values()) {
        const total = sum(its.map((it) => it.v.amount)),
          k = its.length > 1 && total && find(its, total, from, to);
        if (!k) continue;
        used.add(k.id);
        for (const it of its) it.ask = `${word}${its.length}行の合計（${nice(total)}）と同じ金額の記録がもうあります（${say(k)}）`;
      }
    }
  };
  together(0, 0);
  for (let d = 1; d <= SHIFT; d++)
    for (const it of items) {
      const k = open(it) && find([it], it.v.amount, d, d);
      if (!k) continue;
      used.add(k.id);
      it.ask = `日付が${d}日違う、同じ金額の記録がもうあります（${say(k)}）`;
    }
  together(1, SHIFT);
}
const baseRef = (ref) => ref.split('~')[0];
// 1件を分けた行のうち、前に取り込んだあと、CSVからなくなったもの
function vanished(rows, ctx) {
  const refs = new Set(rows.map((r) => r.ref).filter(Boolean)),
    bases = new Set([...refs].map(baseRef)),
    paid = new Set(ctx.moves.map((m) => m.assetId));
  return [...(ctx.refs || [])]
    .filter(([ref, id]) => !refs.has(ref) && bases.has(baseRef(ref)) && ctx.record(id)?.kind === 'tx' && !ctx.record(id).deleted && !paid.has(id))
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([ref, id], i) => {
      const { data } = ctx.record(id);
      return {
        line: -1 - i,
        id,
        ref,
        raw: {},
        kind: data.refund ? '立替払い' : data.due ? '未払い' : '実支出',
        v: { date: data.date, amount: data.amount, name: data.item, who: data.place, cat: ctx.catOf(data), memo: data.memo },
        had: true,
        gone: true,
        touched: data.csv !== mark(data),
        // lapsed は、本人ではなく取り込みで消した印。また分けたときは、確かめずに戻す
        recs: [{ id, kind: 'tx', data: { ...data, lapsed: true }, deleted: true }],
      };
    });
}
// 行ごとの扱いを決める。st: new 新しく入る / change 変える / same 取り込み済み / check 本人が選ぶまで入れない / bad 入れられない
// ctx: { start, today, now, rate, txs, incomes, assets, moves, record(id), cats, earns, loan（貸与型のカテゴリのID）, pathOf, catOf, earnMaker, spendMaker,
//   groups（集計タグの一覧）, refs（記録ID → 記録のID。消した記録も含む）, catMemo・catPicks（家計簿にない支出のカテゴリ → 代わりに使うカテゴリのID） }
// 楽天証券の報告書から作った行（rakuten.js）には、deal: true と、結び付ける資産のID（asset）、報告書での銘柄の名前（aka）が付く
// picks: 行番号 → 入れるかどうか（本人が選んだもの）。banned: 行番号 → 入れると、ほかの記録と合わなくなる理由
export function plan(rows, ctx, picks = new Map(), banned = new Map()) {
  const items = resolve(rows, ctx).map((r) => ({ ...r, st: r.why ? 'bad' : '' })),
    fail = (it, w) => {
      it.st = 'bad';
      it.on = false;
      it.why = [w];
    },
    ok = items.filter((it) => !it.st),
    mine = new Set(ok.map((it) => it.id));
  for (const it of ok)
    if (it.v.date < ctx.start.date) fail(it, `${slash(ctx.start.date)}より前の日付は入れられません`);
    else if (banned.has(it.line)) fail(it, banned.get(it.line));
    else if (defOf(it.kind).type === 'value' && it.v.date > ctx.today) fail(it, '今日より後の時価は入れられません');
  // 収入の、家計簿にないカテゴリは、取り込むときに足す
  const incomes = ok.filter((it) => !it.st && it.kind === '実収入' && !it.v.leaf),
    paths = [...new Map(incomes.map((it) => [nameKey(it.v.cat.join('>')), it.v.cat])).entries()],
    earn = ctx.earnMaker(paths.map(([, p]) => p)),
    tagsFor = new Map(paths.map(([k], i) => [k, earn.ids[i]]));
  const spends = spendPaths(
      ok.filter((it) => !it.st && defOf(it.kind).type === 'tx' && !it.v.leaf),
      ctx,
    ),
    markOf = markFinder(ctx.groups),
    noMarks = new Set();
  // 1. 前からある記録のうち、区分・日付・金額が同じもの。1件ずつ割り当てる
  const olds = known(ctx).filter((k) => !mine.has(k.id)),
    pool = new Map(),
    put = (key, k) => {
      if (!pool.has(key)) pool.set(key, []);
      pool.get(key).push(k);
    },
    used = new Set(),
    keyOf = (kind, d, n) => `${kind}|${d}|${n}`;
  for (const k of olds) for (const n of new Set([k.amount, k.net, k.all])) if (n !== undefined) put(keyOf(k.kind, k.date, n), k);
  const twin = (kind, it) => {
    const l = (pool.get(keyOf(kind, it.v.date, it.v.amount)) || []).filter((k) => !used.has(k.id) && !(it.ref && k.ref)),
      k =
        l.find((x) => same(x.name, it.v.name || '') && same(x.who, it.v.who || '')) || l.find((x) => same(x.name, it.v.name || '')) || l[0];
    if (k) used.add(k.id);
    return k;
  };
  // 楽天証券の取引は、日付が数日ずれていても、名前が違っていても、同じ取引なら見つける。同じ日 → 7日以内 → 金額が少し違うもの、の順
  const deals = ok.filter((it) => !it.st && it.v.deal && it.kind !== '時価'),
    pairs = new Map();
  if (deals.length) {
    const by = new Map();
    for (const k of olds) if (!k.id.startsWith('rk-')) near.add(by, k.kind, k);
    const amounts = (it) => [it.v.amount, it.v.net].filter((n) => n !== undefined);
    for (const [days, off] of [
      [0, 0],
      [near.days, 0],
      [3, 0.03],
    ])
      for (const it of deals) {
        if (pairs.has(it.id) || ctx.record(it.id) || (off && !it.v.asset)) continue;
        const k = (by.get(it.kind) || [])
          .filter(
            (o) =>
              !used.has(o.id) &&
              (!it.v.asset || o.asset === it.v.asset) &&
              gapDays(o.date, it.v) <= days &&
              amounts(it).some((n) => (off ? Math.abs(o.amount - n) <= n * off : o.amount === n || o.net === n)),
          )
          .sort((a, b) => gapDays(a.date, it.v) - gapDays(b.date, it.v))[0];
        if (!k) continue;
        used.add(k.id);
        pairs.set(it.id, k);
      }
  }
  const about = (k) => [k.kind, k.name, k.who, k.cat].filter(Boolean).join('・');
  for (const it of ok) {
    if (it.st) continue;
    const r = ctx.record(it.id);
    it.had = !!r && !r.deleted;
    if (it.had) continue;
    if (r?.deleted && !r.data.lapsed) {
      it.ask = '前に取り込んだあと、家計簿で削除した記録です';
      continue;
    }
    if (it.kind === '時価') continue;
    if (it.v.deal) {
      const k = pairs.get(it.id);
      if (k) it.ask = `もう記録があります（${[slash(k.date), nice(k.amount), k.name, k.who].filter(Boolean).join('・')}）`;
      continue;
    }
    const k = twin(it.kind, it) || (['未払い', '未払い精算', '借金返済'].includes(it.kind) && twin('実支出', it));
    if (k) {
      it.ask = `同じ日・同じ金額の記録がもうあります（${about(k)}）`;
      continue;
    }
    // 金額だけを直したCSVを読み直すと、前の金額の記録と並んでしまう
    const near =
      (it.v.name || it.v.who) &&
      olds.find(
        (o) =>
          !(it.ref && o.ref) && o.kind === it.kind && o.date === it.v.date && !used.has(o.id) && same(o.name, it.v.name || '') && same(o.who, it.v.who || ''),
      );
    if (near) {
      used.add(near.id);
      it.ask = `同じ日・同じ名前で、金額が違う記録があります（${nice(near.amount)}）`;
    }
  }
  likely(
    ok.filter((it) => !it.st && !it.had && !it.ask && !it.v.deal && SPEND.includes(it.kind) && it.v.amount),
    olds,
    used,
  );
  for (const it of ok) if (!it.st) it.on = it.had || (picks.get(it.line) ?? !it.ask);
  // 2. このCSVの記録をいったん外した帳簿に、日付の順に入れていく
  const mineAll = (id) => mine.has(id),
    assets = new Map(ctx.assets.filter((a) => !mineAll(a.id)).map((a) => [a.id, a])),
    moves = new Map(ctx.moves.filter((m) => !mineAll(m.id)).map((m) => [m.id, m])),
    dues = new Map(ctx.txs.filter((t) => t.due && !mineAll(t.id)).map((t) => [t.id, t])),
    out = new Map();
  // ids を渡すと、その資産・借金・未払いの動きだけにする
  const ledger = (skip, ids) => ({
      start: ctx.start,
      assets: [...assets.values()].filter((a) => !ids || ids.has(a.id)),
      moves: [...moves.values()].filter((m) => m.id !== skip && (!ids || ids.has(m.assetId))),
      txs: [...dues.values()].filter((t) => !ids || ids.has(t.id)),
      incomes: [],
    }),
    full = { start: ctx.start, assets: ctx.assets, moves: ctx.moves, txs: ctx.txs.filter((t) => t.due), incomes: [] },
    before = faults(full);
  const hold = (id, kind, d) => {
    if (kind === 'asset') assets.set(id, { id, ...d });
    else if (kind === 'move') moves.set(id, { id, ...d });
    else if (d.due) dues.set(id, { id, ...d });
  };
  const going = ok
    .filter((it) => !it.st)
    .sort((a, b) =>
      a.v.date !== b.v.date ? (a.v.date < b.v.date ? -1 : 1) : ORDER[defOf(a.kind).type] - ORDER[defOf(b.kind).type] || a.line - b.line,
    );
  let tick = ctx.now || 0;
  // 同じ名前の債券は、株式と同じように1つの銘柄にまとめ、2回目からの購入は買い足し（move の more）にする（本人の希望）。
  // 前に別々に入れた同じ名前の債券も、動きの付いていないものは買い足しに直す。まとめる先は、動きの付いているもの、手で入れたもの、早く買ったものの順
  const joins = new Map(), // 債券の購入のID → まとめる先の資産のID
    folds = [], // 行のない記録の書き直し
    folded = [],
    isBondAsset = (a) => a.type === 'deposit' && a.form === '債券',
    onRows = going.filter((it) => it.on),
    lends = onRows.filter((it) => defOf(it.kind).type === 'lend' && defOf(it.kind).form === '債券'),
    bondNames = new Map(
      [...lends, ...onRows.filter((it) => ['back', 'value'].includes(defOf(it.kind).type) && ctx.assets.some((a) => isBondAsset(a) && same(a.name, it.v.name)))].map(
        (it) => [nameKey(it.v.name), it.v.name],
      ),
    ),
    end = M.run(full, FAR).items,
    rewrite = (r, kind, data) => {
      const d = { ...data };
      delete d.id;
      delete d.csv;
      // 本人が直した記録は、直した印（内容と合わない csv）を残す
      if (r.data.csv) d.csv = r.data.csv === mark(r.data) ? mark(d) : 'x';
      hold(r.id, kind, d);
      folds.push({ id: r.id, kind, data: d });
    };
  for (const [k, name] of bondNames) {
    // CSVで「みほん国債（2024年5月）」のように書き分けているなら、分けたまま使う
    if (onRows.some((it) => !it.v.deal && it.v.name && nameKey(it.v.name) !== k && nameKey(it.v.name).startsWith(k) && /（\d{4}[年/].*）$/.test(it.v.name))) continue;
    const old = ctx.assets.filter((a) => isBondAsset(a) && nameKey(a.name) === k),
      dead = new Set((ctx.dropped || []).filter((a) => nameKey(a.name) === k).map((a) => a.id)),
      refs = new Set(ctx.moves.map((m) => m.assetId)),
      rows = lends.filter((it) => nameKey(it.v.name) === k),
      day = (a) => `${a.date}|${a.id}`,
      rank = (a) => (refs.has(a.id) ? (end.get(a.id)?.left > 0 ? 0 : 1) : a.opening || !a.csv ? 2 : 3),
      fresh = rows.filter((it) => !old.some((a) => a.id === it.id)).map((it) => ({ id: it.id, date: it.v.date })),
      head = [...old].sort((a, b) => rank(a) - rank(b) || (day(a) < day(b) ? -1 : 1))[0] || fresh.sort((a, b) => (day(a) < day(b) ? -1 : 1))[0];
    if (!head) continue;
    // 早い月の報告書をあとから読むと、まとめる先より前の日付の買い足しが付く
    if (old.includes(head)) assets.set(head.id, head);
    const lots = old.filter((a) => a !== head && !refs.has(a.id) && !a.opening && !a.was && (!a.due || a.due === head.due)),
      apart = new Set(old.filter((a) => a !== head && !lots.includes(a)).map((a) => a.id));
    for (const it of rows) if (it.id !== head.id && !apart.has(it.id)) joins.set(it.id, head.id);
    for (const a of lots) {
      const { type, form, name: n, due, broker, ...rest } = a;
      if (!mine.has(a.id)) {
        assets.delete(a.id);
        rewrite(ctx.record(a.id), 'move', { ...rest, type: 'more', assetId: head.id });
      }
    }
    if (lots.length) folded.push({ name, n: lots.length + 1 });
    // なくなる資産（移管として入れていた分）に付いていた動きを、まとめる先に移す
    for (const m of ctx.moves) if (dead.has(m.assetId) && !mine.has(m.id)) rewrite(ctx.record(m.id), 'move', { ...ctx.record(m.id).data, assetId: head.id });
  }
  const make = (it, id, kind, data) => {
    const r = ctx.record(id),
      was = r && !r.deleted ? r : null,
      // 家計簿で付けた「証券会社との取引」の印は、読み直しても残す
      d = {
        ...(was?.data.broker !== undefined && { broker: was.data.broker }),
        ...data,
        createdAt: data.createdAt || was?.data.createdAt || ++tick,
      };
    d.csv = mark(d);
    hold(id, kind, d);
    if (was && was.kind === kind && PLAIN(was.data) === PLAIN(d)) return;
    (it.recs ??= []).push({ id, kind, data: d });
    if (was && was.data.csv !== mark(was.data)) it.touched = true;
    // 記録IDのあるCSVで更新してきた記録を、前の古いCSVで黙って戻さない
    else if (was?.data.ref && !it.ref) it.older = it.touched = true;
  };
  const label = (a) => (a.type === 'stock' ? `${a.name}（${ACCT[a.acct]}）` : a.name);
  // 名前から、結び付ける相手を探す。同じ名前がいくつもあるときは「国民年金（2024年5月）」のように書いて区別する
  const target = (it, all, word) => {
    // 買い足しのある債券は、いちばん早い購入の日から持っている
    const first = new Map();
    for (const m of moves.values()) if (m.type === 'more' && !(first.get(m.assetId) <= m.date)) first.set(m.assetId, m.date);
    const list = all.map((a) => (a.type === 'deposit' && first.get(a.id) < a.date ? { ...a, date: first.get(a.id) } : a)),
      n = it.v.name,
      by = (it.v.asset ? list.filter((a) => a.id === it.v.asset) : list).filter(
        (a) =>
          a.date <= it.v.date &&
          (it.v.asset === a.id ||
            same(a.name, n) ||
            same(`${a.name}（${month(a.date)}）`, n) ||
            same(`${a.name}（${slash(a.date)}）`, n) ||
            (a.type === 'debt' && same(a.lender || '', n))),
      );
    if (it.v.deal && !by.length) {
      fail(
        it,
        it.v.bond
          ? 'この債券を買った記録がありません。買った月の報告書も一緒に選ぶか、「入力」の「債券購入」で、報告書と同じ名前で記録してから、読み込んでください'
          : 'この銘柄を買った記録がありません。買った月の報告書も一緒に選ぶか、「入力」の「株式購入」で記録してから、読み込んでください',
      );
      return null;
    }
    if (!by.length) {
      fail(it, `${slash(it.v.date)}までに、「${n}」の${word}がありません。名前が同じか確かめてください`);
      return null;
    }
    const now = M.run(ledger(it.id, new Set(by.map((a) => a.id))), it.v.date).items,
      left = by.filter((a) => {
        const x = now.get(a.id);
        return x && (a.type === 'stock' ? x.cost > 0 || x.book > 0 : x.left > 0);
      });
    if (!left.length) {
      fail(it, `${slash(it.v.date)}には、「${n}」の残りがありません`);
      return null;
    }
    if (left.length > 1) {
      fail(
        it,
        left.every((a) => a.type === 'stock')
          ? '2つ以上の口座にあります。口座（NISA成長投資枠、特定口座など）を書いてください'
          : `「${n}」という${word}が${left.length}件あります。名前を「${left[0].name}（${month(left[0].date)}）」のように書いて区別してください`,
      );
      return null;
    }
    return { a: left[0], x: now.get(left[0].id) };
  };
  for (const it of going) {
    if (!it.on) continue;
    const { v, id } = it,
      K = defOf(it.kind),
      base = { date: v.date, amount: v.amount },
      memo = v.memo || '',
      extra = { ...(v.who && { place: v.who }), ...(memo && { memo }) };
    if (K.type === 'tx') {
      const was = ctx.record(id),
        now = was && !was.deleted ? was.data : null,
        ref = it.ref || now?.ref,
        path = v.leaf ? ctx.pathOf(v.leaf) : spends.tagsOf(v.cat),
        ids = v.marks?.map((n) => [n, markOf(n)]);
      if (was && !was.deleted && was.kind !== 'tx') {
        fail(it, '家計簿では、支出ではない記録になっています');
        continue;
      }
      if (now?.due && !K.due && ctx.moves.some((m) => m.assetId === id)) {
        fail(it, '家計簿に、この未払いを払った記録があります。区分は「未払い」のままにしてください');
        continue;
      }
      if (K.due) {
        it.to = id;
        it.name = v.name;
      }
      const alt = !v.leaf && spends.of(v.cat);
      if (alt) {
        alt.n++;
        if (alt.to) it.info = `カテゴリは「${ctx.catOf({ tags: path }).join(' › ')}」にします`;
        else it.news = spends.made.filter((m) => path.includes(m.id));
      }
      for (const [n, x] of ids || []) if (!x) noMarks.add(n);
      // 集計タグの列がないCSVでは、今付いている集計タグを残す
      const marks = ids ? [...new Set(ids.map(([, x]) => x).filter(Boolean))] : (now?.tags || []).filter((x) => ctx.record(x)?.data.group);
      make(it, id, 'tx', {
        type: 'payment',
        ...base,
        tags: [...path, ...marks],
        ...(ref && { ref }),
        place: v.who || '',
        item: v.name || '',
        memo,
        excluded: false,
        ...(K.due && { due: true }),
        ...(K.refund && { refund: 'wait' }),
        ...(v.broker && { broker: true }),
      });
    } else if (K.type === 'income') {
      const tags = v.leaf ? ctx.pathOf(v.leaf) : tagsFor.get(nameKey(v.cat.join('>')));
      if (tags.includes(ctx.loan)) {
        fail(it, '貸与型の奨学金は、区分を「借入」にしてください');
        continue;
      }
      make(it, id, 'income', {
        ...base,
        tags,
        memo,
        ...(v.who && { payer: v.who }),
        ...(v.name && { about: v.name }),
        ...(v.broker && { broker: true }),
      });
      // 配当から引かれた税金は、別の支出にする
      for (const t of v.taxes || [])
        make(it, `${t.id === 'k16-1-1' ? 'tax' : 'city'}-${id}`, 'tx', {
          type: 'payment',
          tags: ctx.pathOf(t.id),
          amount: t.amount,
          date: v.date,
          place: v.who,
          item: t.name,
          memo: v.name,
          excluded: false,
          broker: true,
        });
      it.news = earn.made.filter((m) => tags.includes(m.id));
    } else if (K.type === 'debt') {
      const loan = !!v.cat && same(v.cat.join('>'), '奨学金>貸与型'),
        name = v.name || v.who;
      if (v.cat && !loan) {
        fail(it, 'カテゴリは、貸与型の奨学金のときだけ「奨学金 > 貸与型」と書きます');
        continue;
      }
      const own = ctx.record(id),
        to =
          own && !own.deleted && own.kind === 'asset'
            ? null
            : [...assets.values()].find(
                (a) =>
                  a.type === 'debt' &&
                  !a.opening &&
                  !!a.loan === loan &&
                  (same(a.name, name) || (!v.name && same(a.lender || '', name))) &&
                  a.date <= v.date,
              );
      if (to) {
        make(it, id, 'move', { type: 'more', assetId: to.id, ...base, ...(memo && { memo }) });
        it.to = to.id;
        it.info = `「${to.name}」に追加`;
      } else {
        const old = own && !own.deleted ? own.data : {};
        make(it, id, 'asset', {
          type: 'debt',
          loan,
          name,
          lender: v.who,
          ...base,
          got: v.amount,
          monthly: old.monthly || 0,
          day: old.day || Number(v.date.slice(8)),
          payFrom: old.payFrom || v.date,
          ...(old.amount > v.amount && old.got === v.amount && { amount: old.amount }),
          ...(memo && { memo }),
        });
        it.to = id;
        it.info = '新しい借金';
      }
    } else if (K.type === 'lend') {
      const old = ctx.record(id),
        to = joins.get(id);
      if (to) {
        it.to = to;
        // 本人が直した記録は、直した内容のまま買い足しにする
        if (old && !old.deleted && old.kind === 'asset' && old.data.csv !== mark(old.data)) {
          const { form, name, due, broker, ...rest } = old.data;
          rewrite({ ...old, data: { ...rest, csv: 'x' } }, 'move', { ...rest, type: 'more', assetId: to });
          continue;
        }
        make(it, id, 'move', { type: 'more', assetId: to, ...base, ...(v.qty && { qty: v.qty }), ...extra });
        it.info = [it.info, '同じ債券の買い足し'].filter(Boolean).join('・');
        continue;
      }
      make(it, id, 'asset', {
        type: 'deposit',
        form: K.form,
        name: v.name,
        ...base,
        ...(v.qty && { qty: v.qty }),
        due: (!old?.deleted && old?.data.due) || null,
        ...extra,
        ...(v.broker && { broker: true }),
      });
      it.to = id;
    } else if (K.type === 'buy') {
      let a = v.asset
        ? assets.get(v.asset)
        : [...assets.values()].find((s) => s.type === 'stock' && s.acct === v.acct && same(s.name, v.name));
      if (!a) {
        a = { id: v.asset || `csv-stock-${v.acct}-${nameKey(v.name)}` };
        make(it, a.id, 'asset', { type: 'stock', name: v.name, acct: v.acct, date: v.date });
        it.info = [it.info, '新しい銘柄'].filter(Boolean).join('・');
      }
      make(it, id, 'move', { type: 'buy', assetId: a.id, ...base, ...(v.qty && { qty: v.qty }), ...(v.since && { since: v.since }), ...extra });
      it.to = a.id;
    } else {
      const list =
        K.type === 'pay'
          ? [...dues.values()].map((t) => ({ id: t.id, date: t.date, name: dueName(t, ctx), tags: t.tags }))
          : [...assets.values()]
              .filter((a) =>
                K.type === 'repay'
                  ? a.type === 'debt'
                  : K.type === 'back'
                    ? a.type === 'deposit' && a.form === K.form
                    : (a.type === 'stock' ||
                        (K.type === 'value' && a.type === 'deposit' && a.form !== '定期預金' && a.form !== '人に貸したお金')) &&
                      (!v.acct || a.acct === v.acct || (!v.deal && v.acct === 'nisa' && isNisa(a.acct))),
              )
              .map((a) => (a.type === 'stock' ? { ...a, date: ctx.start.date } : a));
      if (K.type === 'value') {
        // その日の時価がもうあれば、同じ記録を直す。帳簿からは、その日の時価を外して持っているかを確かめる
        const hit = target(it, list, '購入の記録');
        if (!hit) continue;
        const { a } = hit,
          own = [...moves.values()].find((m) => m.type === 'value' && m.assetId === a.id && m.date === v.date),
          vid = own?.id || M.valueId(a.id, v.date.endsWith('-12-31') ? v.date.slice(0, 4) : v.date),
          rec = own && ctx.record(own.id);
        if (it.seen?.has(vid) || going.some((o) => o !== it && o.vid === vid)) {
          fail(it, '同じ日の時価が、ほかの行にもあります');
          continue;
        }
        it.vid = vid;
        it.to = a.id;
        if (own) {
          it.had = own.amount === v.amount;
          if (!it.had) {
            it.now = own.amount;
            if (rec?.data.csv !== mark(rec.data))
              it.ask = `その日の時価は、${nice(own.amount)}で入っています。チェックを付けると、${nice(v.amount)}に変えます`;
            it.on = picks.get(it.line) ?? !it.ask;
          }
          if (it.had || !it.on) continue;
        }
        const last = Math.max(
          Date.parse(`${v.date}T00:00:00Z`) + 2 * 864e5,
          ...[...assets.values(), ...moves.values()]
            .filter((m) => m.date === v.date && m.type !== 'value' && (m.id === a.id || m.assetId === a.id))
            .map((m) => (m.createdAt || 0) + 1),
        );
        make(it, vid, 'move', {
          type: 'value',
          assetId: a.id,
          ...base,
          ...(a.type === 'stock' && { rate: own?.rate ?? ctx.rate }),
          createdAt: last,
        });
        if (own && it.recs) it.recs.at(-1).was = true;
        continue;
      }
      const hit = target(it, list, { pay: '未払い', repay: '借金', sell: '購入の記録', shares: '購入の記録' }[K.type] || formOf(K.form).outName);
      if (!hit) continue;
      const { a, x } = hit;
      it.to = a.id;
      it.name = label(a);
      if (K.type === 'shares') {
        make(it, id, 'move', { type: 'shares', assetId: a.id, ...base, qty: v.qty, why: v.why });
      } else if (K.type === 'sell') {
        const q = v.held ? v.sold / v.held : 1,
          tax = M.taxOn(a.acct, v.amount - x.cost * q, ctx.rate),
          old = ctx.record(id),
          keep = v.tax ?? (old && !old.deleted && old.data.tax !== undefined ? old.data.tax : tax);
        make(it, id, 'move', {
          type: 'sell',
          assetId: a.id,
          ...base,
          tax: keep,
          ...(v.held && { held: v.held, sold: v.sold }),
          ...(v.qty && { qty: v.qty }),
          ...(memo && { memo }),
        });
        it.info = [it.info, keep && `税金 ${nice(keep)}${v.deal && v.tax === undefined ? '（税率から計算）' : ''}`]
          .filter(Boolean)
          .join('・');
      } else if (K.type === 'back') {
        const part = K.form !== '債券' && v.amount < x.left,
          // 債券の一部が償還されたときは、額面の割合で簿価を分ける
          book = v.held ? Math.round((x.left * v.sold) / v.held) : x.left,
          d = v.amount - book;
        make(it, id, 'move', {
          type: 'back',
          assetId: a.id,
          ...base,
          ...(part && { part: true }),
          ...(v.held && { held: v.held, sold: v.sold }),
          ...(memo && { memo }),
        });
        it.info = part
          ? `一部だけ。残り ${nice(x.left - v.amount)}`
          : [v.held && `一部だけ。残り ${nice(x.left - book)}`, d > 0 && `利息 ${nice(d)}`, d < 0 && `損失 ${nice(-d)}`].filter(Boolean).join('・');
      } else {
        const over = Math.max(0, v.amount - x.left),
          off = v.amount - over,
          pay = K.type === 'pay',
          fid = `fee-${id}`,
          fee = ctx.record(fid);
        make(it, id, 'move', {
          type: K.type,
          assetId: a.id,
          date: v.date,
          amount: off,
          ...(pay && off < x.left && { part: true }),
          ...extra,
        });
        if (over)
          make(it, fid, 'tx', {
            type: 'payment',
            tags: pay ? a.tags : ctx.pathOf('k19-1'),
            amount: over,
            date: v.date,
            place: v.who || '',
            item: pay ? '手数料・加算額' : '利息・手数料',
            memo: a.name,
            excluded: false,
          });
        else if (fee && !fee.deleted) (it.recs ??= []).push({ id: fid, kind: 'tx', data: fee.data, deleted: true });
        it.info = over ? `${pay ? '手数料' : '利息・手数料'} ${nice(over)}` : off < x.left ? `残り ${nice(x.left - off)}` : '';
      }
    }
  }
  // 3. 入れると、前からある記録や後の日付の記録と合わなくなるもの（先に全部引き出したことになる、など）は入れない
  const hit = new Set([...faults(ledger())].filter((i) => !before.has(i)).map((i) => moves.get(i)?.assetId)),
    blame = going.filter((it) => it.on && it.recs && it.to && hit.has(it.to));
  if (blame.length)
    return plan(
      rows,
      ctx,
      picks,
      new Map([
        ...banned,
        ...blame.map((it) => [
          it.line,
          `「${it.name || it.v.name || it.v.who}」の、ほかの日の記録と合わなくなります。日付と金額を確かめてください`,
        ]),
      ]),
    );
  for (const it of items) {
    if (it.st === 'bad') {
      it.recs = undefined;
      continue;
    }
    if (it.kind === '時価' && it.now !== undefined) {
      it.st = it.ask ? 'check' : 'change';
      continue;
    }
    if (it.had) {
      it.st = !it.recs?.length ? 'same' : it.touched ? 'check' : 'change';
      if (it.touched) {
        it.ask = it.older
          ? '記録IDのあるCSVで取り込んだ記録で、内容が違います。チェックを付けると、このCSVの内容に戻します'
          : '取り込んだあとに、家計簿で直した記録です。チェックを付けると、CSVの内容に変えます';
        it.on = picks.get(it.line) ?? false;
      }
      // 支出は、内容を変える行のチェックを外せる。ほかの区分は、残りの計算がほかの行とつながっているので外せない
      if (it.st === 'change' && defOf(it.kind).type === 'tx') it.on = picks.get(it.line) ?? true;
      if (it.st === 'same') it.on = false;
    } else it.st = it.ask ? 'check' : 'new';
  }
  // 分け方が変わってなくなった行は、同じ記録のほかの行をすべて取り込むときだけ消す。そうしないと、金額が抜けるか二重になる
  for (const it of vanished(rows, ctx)) {
    const kin = items.filter((x) => !x.gone && x.ref && baseRef(x.ref) === baseRef(it.ref)),
      whole = kin.every((x) => x.st === 'same' || x.on);
    it.st = it.touched || !whole ? 'check' : 'gone';
    it.on = picks.get(it.line) ?? it.st === 'gone';
    if (it.st === 'check')
      it.ask = `CSVでは分け方が変わり、この行がなくなりました。チェックを付けると、家計簿から消します${it.touched ? '（家計簿で直した記録です）' : ''}`;
    items.push(it);
  }
  const list = items.filter((it) => it.on && it.recs).flatMap((it) => it.recs),
    news = new Map(
      items
        .filter((it) => it.on)
        .flatMap((it) => it.news || [])
        .map((m) => [m.id, m]),
    );
  // 新しいカテゴリの親も一緒に足す
  const made = [...earn.made, ...spends.made];
  for (const m of [...made].reverse()) if ([...news.values()].some((n) => n.data.parent === m.id)) news.set(m.id, m);
  for (const r of folds) out.set(r.id, r);
  for (const r of list) out.set(r.id, { id: r.id, kind: r.kind, data: r.data, ...(r.deleted && { deleted: true }) });
  // 報告書での銘柄の名前を、資産に覚えさせる。次からは、家計簿で名前を変えても結び付く
  for (const it of items) {
    if (!it.v?.aka || !(it.on || it.st === 'same')) continue;
    const r = out.get(it.v.asset) || ctx.record(it.v.asset),
      names = [...new Set([...(r?.data.aka || []), ...it.v.aka])];
    if (r && !r.deleted && r.kind === 'asset' && names.length > (r.data.aka || []).length)
      out.set(it.v.asset, { id: it.v.asset, kind: 'asset', data: { ...r.data, aka: names } });
  }
  // 家計簿にない支出のカテゴリを、どのカテゴリにしたかを覚える。あとで名前や場所を変えても、読み直したときに同じカテゴリになる
  const catMemo = { ...ctx.catMemo };
  for (const x of spends.list.values())
    if (items.some((it) => it.on && it.recs && it.kind && !it.gone && it.v.cat && spends.of(it.v.cat) === x)) catMemo[x.key] = spends.tagsOf(x.path).at(-1);
  if (out.size && JSON.stringify(catMemo) !== JSON.stringify(ctx.catMemo || {}))
    out.set('setting-csvCats', { id: 'setting-csvCats', kind: 'setting', data: { value: catMemo } });
  return {
    paths: [...spends.list.values()].filter((x) => x.n),
    noMarks: [...noMarks],
    after: ledger(),
    folded,
    items,
    list: [...made.filter((m) => news.has(m.id)), ...out.values()],
    cats: earn.made.filter((m) => news.has(m.id)).map((m) => m.data.name),
  };
}
// 残りがないのに引き出した、残りより多く払った、持っていないのに売った、などの記録
function faults(l) {
  const log = new Map(M.run(l, FAR).log.map((e) => [e.r.id, e])),
    out = new Set();
  for (const m of l.moves) {
    const e = log.get(m.id);
    if (!['back', 'pay', 'repay', 'sell', 'value'].includes(m.type) || m.date < l.start.date) continue;
    if (
      !e ||
      (m.type === 'back' && (m.part ? e.interest > 0 : e.interest === m.amount && m.amount)) ||
      (m.type === 'pay' && e.gain < 0) ||
      (m.type === 'repay' && e.paid < m.amount) ||
      (m.type === 'sell' && !e.book && m.amount)
    )
      out.add(m.id);
  }
  return out;
}
