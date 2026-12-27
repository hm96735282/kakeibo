// 画面に依存しない計算処理（日付・金額・集計・繰り返し・CSV）

// ---------- 日付（'YYYY-MM-DD' の文字列で扱う） ----------
const pad = (n) => String(n).padStart(2, '0');
const utc = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const str = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
export const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const addDays = (s, n) => { const d = utc(s); d.setUTCDate(d.getUTCDate() + n); return str(d); };
export const weekday = (s) => utc(s).getUTCDay();
export const daysBetween = (a, b) => Math.round((utc(b) - utc(a)) / 86400000);
export const lastDay = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
export const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && str(utc(s)) === s;
export const addMonths = (ym, n) => {
  const [y, m] = ym.split('-').map(Number);
  const i = y * 12 + m - 1 + n;
  return `${Math.floor(i / 12)}-${pad((i % 12) + 1)}`;
};
// 月の開始日が25日なら、12/25〜1/24 を「12月」とする
export const periodOf = (date, startDay = 1) => (Number(date.slice(8)) >= startDay ? date.slice(0, 7) : addMonths(date.slice(0, 7), -1));
export const periodRange = (ym, startDay = 1) => ({
  start: `${ym}-${pad(startDay)}`, end: addDays(`${addMonths(ym, 1)}-${pad(startDay)}`, -1),
});
export const yearRange = (y, startDay = 1) => ({
  start: periodRange(`${y}-01`, startDay).start, end: periodRange(`${y}-12`, startDay).end,
});

// ---------- 金額 ----------
export const yen = (n) => `${n < 0 ? '−' : ''}¥${Math.abs(n).toLocaleString('ja-JP')}`;
export const compact = (n) => {
  const a = Math.abs(n), s = n < 0 ? '−' : '';
  if (a >= 1e8) return `${s}${+(a / 1e8).toFixed(1)}億`;
  if (a >= 1e4) return `${s}${+(a / 1e4).toFixed(1)}万`;
  return s + a.toLocaleString('ja-JP');
};
// 「1200+350×2」のような式を計算する。式が不正なら null
export function calc(expr) {
  const s = String(expr).normalize('NFKC').replace(/[,\s¥円]/g, '').replace(/[×xX]/g, '*').replace(/÷/g, '/').replace(/[−–ー]/g, '-')
    .replace(/[+\-*/]+$/, '');
  if (!s) return null;
  const t = s.match(/\d+(?:\.\d+)?|[+\-*/]/g);
  if (!t || t.join('') !== s) return null;
  let i = 0;
  const num = () => {
    let sign = 1;
    if (t[i] === '-') { sign = -1; i++; }
    const v = Number(t[i++]);
    return sign * v;
  };
  const term = () => {
    let v = num();
    while (t[i] === '*' || t[i] === '/') v = t[i++] === '*' ? v * num() : v / num();
    return v;
  };
  let v = term();
  while (i < t.length) v = t[i++] === '+' ? v + term() : v - term();
  return Number.isFinite(v) && Math.abs(v) < 1e12 ? Math.round(v) : null;
}

// ---------- 集計 ----------
export const inRange = (tx, r) => tx.filter((t) => t.date >= r.start && t.date <= r.end);
const counted = (t) => !t.excluded && (t.type === 'payment' || t.type === 'income');
export function totals(tx) {
  let payment = 0, income = 0;
  for (const t of tx) if (counted(t)) { if (t.type === 'payment') payment += t.amount; else income += t.amount; }
  return { payment, income, net: income - payment };
}
export function groupSum(tx, type, keyFn) {
  const m = new Map();
  for (const t of tx) {
    if (!counted(t) || t.type !== type) continue;
    const k = keyFn(t) ?? '';
    const g = m.get(k) || { key: k, sum: 0, count: 0 };
    g.sum += t.amount; g.count++;
    m.set(k, g);
  }
  return [...m.values()].sort((a, b) => b.sum - a.sum);
}
// 割合の基準。値引きなどで合計がマイナスの項目は除き、残りを100%とする
export const positiveSum = (groups) => groups.reduce((s, g) => s + Math.max(0, g.sum), 0);
export const percent = (sum, base) => (base > 0 ? (sum / base) * 100 : 0);
// 口座に対する増減
export function delta(t, accId) {
  let d = 0;
  if ((t.type === 'payment' || t.type === 'transfer') && t.fromAccountId === accId) d -= t.amount;
  if (t.type !== 'payment' && t.toAccountId === accId) d += t.amount;
  return d;
}
export const balance = (acc, tx, until = '9999-12-31') =>
  tx.reduce((s, t) => (t.date <= until ? s + delta(t, acc.id) : s), acc.initial || 0);

// ---------- 繰り返し ----------
export function dueDates(rule, until) {
  const out = [], end = rule.end && rule.end < until ? rule.end : until;
  if (!rule.active || !isDate(rule.start)) return out;
  const push = (d) => { if (d >= rule.start && d <= end) out.push(d); };
  if (rule.freq === 'weekly') {
    let d = addDays(rule.start, (Number(rule.weekday) - weekday(rule.start) + 7) % 7);
    for (; d <= end; d = addDays(d, 7)) push(d);
  } else {
    let ym = rule.start.slice(0, 7);
    for (; `${ym}-01` <= end; ym = addMonths(ym, 1)) {
      const [y, m] = ym.split('-').map(Number);
      if (rule.freq === 'yearly' && m !== Number(rule.month)) continue;
      push(`${ym}-${pad(Math.min(Number(rule.day), lastDay(y, m)))}`);
    }
  }
  return out;
}
// 端末ごとに作っても重複しないよう、IDはルールと日付から決める。
// 更新時刻を対象日にして、後からの編集・削除が必ず優先されるようにする。
export function generateRecurring(rules, exists, until) {
  const out = [];
  for (const r of rules) {
    for (const date of dueDates(r, until)) {
      const id = `rec-${r.id}-${date}`;
      if (exists(id)) continue;
      const { type, amount, categoryId, genreId, fromAccountId, toAccountId, place, item, memo } = r;
      out.push({ id, kind: 'tx', updatedAt: utc(date).getTime(), data: {
        type, amount, categoryId, genreId, fromAccountId, toAccountId, place, item, memo, date, recurringId: r.id, createdAt: utc(date).getTime() } });
    }
  }
  return out;
}

// ---------- MacとiPhoneの受け渡しファイル ----------
const KINDS = ['tx', 'account', 'category', 'budget', 'recurring', 'setting'];
export const packRecords = (records, from) => JSON.stringify({ app: 'kakeibo', version: 1, from, createdAt: Date.now(),
  records: records.map(({ id, kind, data, updatedAt, deleted }) => ({ id, kind, data, updatedAt, deleted: !!deleted })) });
export function unpackRecords(text) {
  let j;
  try { j = JSON.parse(text); } catch { j = null; }
  if (j?.app !== 'kakeibo' || !Array.isArray(j.records)) throw new Error('家計簿の受け渡しファイルではありません');
  if (j.version !== 1) throw new Error('新しい版で作られたファイルです。アプリを更新してから読み込んでください');
  const ok = (r) => r && typeof r.id === 'string' && r.id && r.id.length <= 200 && KINDS.includes(r.kind) && r.data && typeof r.data === 'object' && !Array.isArray(r.data)
    && Number.isSafeInteger(r.updatedAt) && r.updatedAt >= 0;
  if (!j.records.every(ok)) throw new Error('ファイルの内容が壊れています。もう一度送ってください');
  return j;
}
// 同じ記録は更新時刻が新しい方を残す。何度読み込んでも、どの順でも結果は同じ
export const newerRecords = (incoming, current) => incoming.filter((r) => { const c = current.get(r.id); return !c || r.updatedAt > c.updatedAt; });

// 自動の書き出しの期限。since（いちばん古い未保存の変更の日）から間隔がたった日になったら書き出す
export function exportDue(freq, since, now) {
  if (freq === 'weekly') return daysBetween(since, now) >= 7;
  if (freq === 'monthly') { const ym = addMonths(since.slice(0, 7), 1); return now >= [ym, since.slice(8)].join('-'); }
  return now > since;
}

// 今の内容(current)を、ファイルの内容(then)に戻すのに必要な変更
export function rollbackChanges(then, current) {
  const ids = new Set(then.map((r) => r.id)), item = (r, deleted) => ({ id: r.id, kind: r.kind, data: r.data, deleted });
  const same = (a, b) => !!a.deleted === !!b.deleted && (a.deleted || JSON.stringify(Object.entries(a.data).sort()) === JSON.stringify(Object.entries(b.data).sort()));
  return [...then.filter((r) => !current.has(r.id) || !same(current.get(r.id), r)).map((r) => item(r, !!r.deleted)),
    ...[...current.values()].filter((r) => !ids.has(r.id) && !r.deleted).map((r) => item(r, true))];
}

// ---------- CSV ----------
export function parseCSV(text) {
  const rows = [];
  let row = [], cell = '', q = false;
  text = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = ''; rows.push(row); row = [];
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}
export const HEADER = ['日付', '方法', 'カテゴリ', 'カテゴリの内訳', '支払元', '入金先', '品目', 'メモ', 'お店', '通貨', '収入', '支出', '振替', '残高調整', '通貨変換前の金額', '集計の設定', 'ID'];
const METHOD = { payment: 'payment', income: 'income', transfer: 'transfer', adjust: 'balance' };
export function exportCSV(tx, cats, accs) {
  const esc = (v) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const lines = [HEADER.join(',')];
  for (const t of [...tx].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))) {
    const c = cats.get(t.categoryId), g = c?.genres?.find((x) => x.id === t.genreId);
    const amt = (type) => (t.type === type ? t.amount : 0);
    lines.push([t.date, METHOD[t.type], c?.name || '-', g?.name || '-', accs.get(t.fromAccountId)?.name || '-', accs.get(t.toAccountId)?.name || '-',
      t.item, t.memo, t.place, 'JPY', amt('income'), amt('payment'), amt('transfer'), amt('adjust'), '',
      t.excluded ? '集計に含めない' : '常に集計に含める', t.id].map((v) => esc(String(v ?? ''))).join(','));
  }
  return '\uFEFF' + lines.join('\r\n') + '\r\n';
}
export function hash(s) {
  let a = 0xdeadbeef, b = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (b >>> 0).toString(16).padStart(8, '0') + (a >>> 0).toString(16).padStart(8, '0');
}
// CSVを取り込み用のレコードに変換する。同じ行は同じIDになるので、二重に取り込まれない。
export function importCSV(text, { cats, accs, exists, uid }) {
  const rows = parseCSV(text), head = (rows.shift() || []).map((h) => h.trim());
  const col = (n) => head.indexOf(n);
  if (col('日付') < 0 || (col('支出') < 0 && col('収入') < 0)) throw new Error('「日付」と「支出」または「収入」の列が見つかりません。ZaimのCSV、またはこのアプリで書き出したCSVを選んでください。');
  const out = [], catRecs = new Map(), importId = uid();
  const res = { records: out, added: 0, duplicated: 0, skipped: [], importId };
  const C = [...cats.values()].map((c) => ({ ...c, genres: [...(c.genres || [])] })), A = [...accs.values()];
  const findCat = (type, name, genre) => {
    if (!name) return {};
    let c = C.find((x) => x.type === type && x.name === name);
    if (!c) {
      const n = C.filter((x) => x.type === type).length;
      c = { id: `cat-${uid()}`, type, name, icon: '🏷️', color: (n % 8) + 1, order: n, genres: [] };
      C.push(c); catRecs.set(c.id, c);
    }
    let g = genre && c.genres.find((x) => x.name === genre);
    if (genre && !g) { g = { id: `g-${uid()}`, name: genre }; c.genres.push(g); catRecs.set(c.id, c); }
    return { categoryId: c.id, genreId: g ? g.id : null };
  };
  const findAcc = (name) => {
    if (!name) return null;
    let a = A.find((x) => x.name === name);
    if (!a) {
      a = { id: `acc-${uid()}`, name, type: 'other', initial: 0, order: A.length };
      A.push(a);
      const { id, ...data } = a;
      out.push({ id, kind: 'account', data });
    }
    return a.id;
  };
  const seen = new Map();
  rows.forEach((r, i) => {
    const v = (n) => { const x = col(n) < 0 ? '' : (r[col(n)] ?? '').trim(); return x === '-' ? '' : x; };
    const num = (n) => Number(v(n).replace(/[,¥円]/g, '') || 0);
    const line = i + 2;
    const date = v('日付').replace(/\//g, '-').replace(/-(\d)(?=-|$)/g, '-0$1').slice(0, 10);
    if (!isDate(date)) { res.skipped.push(`${line}行目: 日付を読み取れません`); return; }
    const method = v('方法') || (num('振替') ? 'transfer' : num('収入') ? 'income' : 'payment');
    const type = { payment: 'payment', income: 'income', transfer: 'transfer', balance: 'adjust' }[method];
    if (!type) { res.skipped.push(`${line}行目: 方法「${method}」には対応していません`); return; }
    if (type === 'adjust' && !v('ID')) { res.skipped.push(`${line}行目: Zaimの残高調整は取り込みません（口座画面の「残高を合わせる」をお使いください）`); return; }
    const AMOUNT = { payment: '支出', income: '収入', transfer: '振替', adjust: '残高調整' }, amount = num(AMOUNT[type]);
    if (!/\d/.test(v(AMOUNT[type])) || !Number.isFinite(amount)) { res.skipped.push(`${line}行目: 金額を読み取れません`); return; }
    // 0円も記録として残す。ただし別の列に金額があるときは、誤って0円にしないように飛ばす
    if (!amount && Object.values(AMOUNT).some((n) => num(n))) { res.skipped.push(`${line}行目: 「方法」と金額の列が合いません`); return; }
    let id = v('ID');
    if (!id) {
      const h = hash(r.map((x) => x.trim()).join('\u0001')), n = seen.get(h) || 0;
      seen.set(h, n + 1);
      id = `csv-${h}-${n}`;
    }
    if (exists(id)) { res.duplicated++; return; }
    const isCat = type === 'payment' || type === 'income';
    out.push({ id, kind: 'tx', data: {
      type, date, amount: Math.round(amount), ...(isCat ? findCat(type, v('カテゴリ'), v('カテゴリの内訳')) : {}),
      fromAccountId: type === 'payment' || type === 'transfer' ? findAcc(v('支払元')) : null,
      toAccountId: type !== 'payment' ? findAcc(v('入金先')) : null,
      item: v('品目'), memo: v('メモ'), place: v('お店'), excluded: v('集計の設定').includes('含めない'), importId, createdAt: Date.now() - i } });
    res.added++;
  });
  for (const c of catRecs.values()) { const { id, ...data } = c; out.unshift({ id, kind: 'category', data }); }
  return res;
}
