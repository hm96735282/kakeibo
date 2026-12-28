// 日付・金額・集計の計算。画面にも保存にも依存しない

// ---------- 日付（'YYYY-MM-DD' の文字列で扱う） ----------
export const pad = (n) => String(n).padStart(2, '0');
export const utc = (s) => {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};
const str = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
export const addDays = (s, n) => {
  const d = utc(s);
  d.setUTCDate(d.getUTCDate() + n);
  return str(d);
};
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
export const periodOf = (date) => date.slice(0, 7);
export const periodRange = (ym) => ({ start: `${ym}-01`, end: addDays(`${addMonths(ym, 1)}-01`, -1) });
// 年の区切り。first は年の最初の月（暦年は1、年度は4）。2027年3月は、年度では2026年度に入る
export const yearOf = (ym, first = 1) => Number(addMonths(ym, 1 - first).slice(0, 4));
export const yearMonths = (y, first = 1) => Array.from({ length: 12 }, (_, i) => addMonths(`${y}-${pad(first)}`, i));
export const yearRange = (y, first = 1) => ({ start: `${y}-${pad(first)}-01`, end: periodRange(addMonths(`${y}-${pad(first)}`, 11)).end });

// 「この先ずっと」を表す日付
export const FAR = '9999-12-31';

// ---------- 金額 ----------
// 出たお金は「−」、入ったお金は「+」を付ける。符号はお金の動いた向き
export const signed = (n) => `${n < 0 ? '−' : n ? '+' : ''}¥${Math.abs(n).toLocaleString('ja-JP')}`;
export const yen = (n) => `${n < 0 ? '−' : ''}¥${Math.abs(n).toLocaleString('ja-JP')}`;
export const compact = (n) => {
  const a = Math.abs(n),
    s = n < 0 ? '−' : '';
  if (a >= 1e8) return `${s}${+(a / 1e8).toFixed(1)}億`;
  if (a >= 1e4) return `${s}${+(a / 1e4).toFixed(1)}万`;
  return s + a.toLocaleString('ja-JP');
};
// 「1200+350×2」のような式を計算する。式が不正なら null
export function calc(expr) {
  const s = String(expr)
    .normalize('NFKC')
    .replace(/[,\s¥円]/g, '')
    .replace(/[×xX]/g, '*')
    .replace(/÷/g, '/')
    .replace(/[−–ー]/g, '-')
    .replace(/[+\-*/]+$/, '');
  if (!s) return null;
  const t = s.match(/\d+(?:\.\d+)?|[+\-*/]/g);
  if (!t || t.join('') !== s) return null;
  let i = 0;
  const num = () => {
    let sign = 1;
    if (t[i] === '-') {
      sign = -1;
      i++;
    }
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
export const sum = (list) => list.reduce((a, b) => a + b, 0);
export const inRange = (tx, r) => tx.filter((t) => t.date >= r.start && t.date <= r.end);
export const spent = (tx) => tx.reduce((s, t) => (t.excluded ? s : s + t.amount), 0);
export function groupSum(tx, keyFn) {
  const m = new Map();
  for (const t of tx) {
    if (t.excluded) continue;
    const k = keyFn(t) ?? '';
    const g = m.get(k) || { key: k, sum: 0, count: 0 };
    g.sum += t.amount;
    g.count++;
    m.set(k, g);
  }
  return [...m.values()].sort((a, b) => b.sum - a.sum);
}
// 割合の基準。値引きなどで合計がマイナスの項目は除き、残りを100%とする
export const positiveSum = (groups) => groups.reduce((s, g) => s + Math.max(0, g.sum), 0);
export const percent = (sum, base) => (base > 0 ? (sum / base) * 100 : 0);
// 同じ名前とみなすための形。全角と半角、大文字と小文字、空白の違いは無視する
export const nameKey = (s) =>
  String(s ?? '')
    .normalize('NFKC')
    .replace(/\s+/g, '')
    .toLowerCase();
// 中身が同じか。項目の順番の違いは気にしない
export const sameData = (a, b) => Object.keys({ ...a, ...b }).every((k) => JSON.stringify(a[k]) === JSON.stringify(b[k]));
