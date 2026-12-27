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
export const periodOf = (date) => date.slice(0, 7);
export const periodRange = (ym) => ({ start: `${ym}-01`, end: addDays(`${addMonths(ym, 1)}-01`, -1) });
// 年の区切り。first は年の最初の月（暦年は1、年度は4）。2027年3月は、年度では2026年度に入る
export const yearOf = (ym, first = 1) => Number(addMonths(ym, 1 - first).slice(0, 4));
export const yearMonths = (y, first = 1) => Array.from({ length: 12 }, (_, i) => addMonths(`${y}-${pad(first)}`, i));
export const yearRange = (y, first = 1) => ({ start: `${y}-${pad(first)}-01`, end: periodRange(addMonths(`${y}-${pad(first)}`, 11)).end });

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
export const spent = (tx) => tx.reduce((s, t) => (t.excluded ? s : s + t.amount), 0);
export function groupSum(tx, keyFn) {
  const m = new Map();
  for (const t of tx) {
    if (t.excluded) continue;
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
// ---------- タグ ----------
// 大カテゴリも小カテゴリも同じ「タグ」。記録は付いているタグのIDの一覧（tags）だけを持つ。
//   大カテゴリ: { name, type, icon, color, order, hidden, parent: null }
//   小カテゴリ: { name, order, parent: 大カテゴリのID }
// 統合・削除したタグには into（代わりのタグのIDの一覧。空なら外すだけ）を付ける。
// 記録は書き換えずに読むときに置き換えるので、別の端末からあとで届いた記録も同じ扱いになる。

// 以前の形（大カテゴリの中に小カテゴリを入れ、記録が categoryId・genreId を持つ）を、タグの形にする。
// 更新時刻はそのまま引き継ぐので、どの端末で変換しても同じ結果になる
const isOldForm = (r) => r.kind === 'category' || ((r.kind === 'tx' || r.kind === 'recurring') && ('categoryId' in r.data || 'genreId' in r.data));
// 収入・口座・予算と、月の開始日の設定は使わないので、以前のデータやファイルに入っていても読み飛ばす
export function upgrade(records) {
  const isIncome = (r) => (r.kind === 'category' || r.kind === 'tag') && r.data.type === 'income';
  const income = new Set(records.filter(isIncome).map((r) => r.id));
  const unused = (r) => r.id === 'setting-startDay' || r.kind === 'account' || r.kind === 'budget' || isIncome(r) || (r.kind === 'tag' && income.has(r.data.parent))
    || ((r.kind === 'tx' || r.kind === 'recurring') && r.data.type && r.data.type !== 'payment');
  const parent = new Map(records.filter((r) => r.kind === 'category').flatMap((r) => (r.data.genres || []).map((g) => [g.id, r.id])));
  return records.flatMap((r) => {
    if (unused(r)) return [];
    if ('fromAccountId' in r.data || 'toAccountId' in r.data) { const { fromAccountId, toAccountId, ...data } = r.data; r = { ...r, data }; }
    if (!isOldForm(r)) return [r];
    if (r.kind === 'category') {
      const { genres = [], ...data } = r.data;
      return [{ ...r, kind: 'tag', data: { ...data, parent: null } }, ...genres.map((g, order) => ({ ...r, id: g.id, kind: 'tag', data: { name: g.name, parent: r.id, order } }))];
    }
    const { categoryId, genreId, ...data } = r.data;
    return [{ ...r, data: { ...data, tags: [categoryId, (parent.get(genreId) ?? categoryId) === categoryId && genreId].filter(Boolean) } }];
  });
}
// tags: タグのID → 中身。画面で使う形（大カテゴリの一覧と、記録ごとの大・小カテゴリ）を作る
export function tagView(tags) {
  const expand = (id, path = []) => {
    const into = tags.get(id)?.into;
    if (!into || path.includes(id)) return [id];
    return into.flatMap((x) => expand(x, [...path, id]));
  };
  const live = (id) => expand(id).includes(id);
  const parentOf = (id) => { const p = tags.get(id)?.parent; return p ? expand(p).find((x) => !tags.get(x)?.parent) ?? null : null; };
  const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0);
  const parents = new Map(), cats = new Map();
  for (const [id, t] of tags) if (live(id)) { if (t.parent) parents.set(id, parentOf(id)); else if (t.type) cats.set(id, { ...t, id, genres: [] }); }
  for (const [id, p] of parents) cats.get(p)?.genres.push({ id, name: tags.get(id).name, order: tags.get(id).order });
  for (const c of cats.values()) c.genres = c.genres.sort(byOrder).map(({ id, name }) => ({ id, name }));
  const isSub = (id) => !!tags.get(id)?.parent;
  // 小カテゴリの今の親を必ず優先する。小カテゴリを別の大カテゴリに移したあと、記録に前の大カテゴリのタグが残っていても食い違わない。
  // 大カテゴリは1つの記録に1つだけに決まるので、集計で同じ金額を二重に数えることもない
  const classify = (list = [], seen = new Set()) => {
    const sub = list.find(isSub), top = sub ? tags.get(sub).parent : list.find((x) => tags.has(x)), id = sub ?? top, into = tags.get(id)?.into;
    if (into && !seen.has(id)) return classify(sub ? [...into, top] : into, seen.add(id));
    if (sub && parents.has(sub) && cats.has(parents.get(sub))) return { categoryId: parents.get(sub), genreId: sub };
    return { categoryId: cats.has(top) ? top : null, genreId: null };
  };
  return { cats: [...cats.values()].sort(byOrder), classify };
}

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
      const { type, amount, categoryId, genreId, place, item, memo } = r;
      out.push({ id, kind: 'tx', updatedAt: utc(date).getTime(), data: {
        type, amount, categoryId, genreId, place, item, memo, date, recurringId: r.id, createdAt: utc(date).getTime() } });
    }
  }
  return out;
}

// ---------- MacとiPhoneの受け渡しファイル ----------
const KINDS = ['tx', 'tag', 'account', 'category', 'budget', 'recurring', 'setting'];
// 版2からタグの形。更新前のアプリは版2を読み込まずに更新を案内するので、古い形に戻ることはない
export const packRecords = (records, from, createdAt = Date.now()) => JSON.stringify({ app: 'kakeibo', version: 2, from, createdAt,
  records: records.map(({ id, kind, data, updatedAt, deleted }) => ({ id, kind, data, updatedAt, deleted: !!deleted })) });
export function unpackRecords(text) {
  let j;
  try { j = JSON.parse(text); } catch { j = null; }
  if (j?.app !== 'kakeibo' || !Array.isArray(j.records)) throw new Error('家計簿の受け渡しファイルではありません');
  if (j.version !== 1 && j.version !== 2) throw new Error('新しい版で作られたファイルです。アプリを更新してから読み込んでください');
  const ok = (r) => r && typeof r.id === 'string' && r.id && r.id.length <= 200 && KINDS.includes(r.kind) && r.data && typeof r.data === 'object' && !Array.isArray(r.data)
    && Number.isSafeInteger(r.updatedAt) && r.updatedAt >= 0;
  if (!j.records.every(ok)) throw new Error('ファイルの内容が壊れています。もう一度送ってください');
  return { ...j, records: upgrade(j.records) };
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
export const HEADER = ['日付', 'カテゴリ', 'カテゴリの内訳', '品目', 'メモ', 'お店', '通貨', '支出', '集計の設定', 'ID'];
export function exportCSV(tx, cats) {
  const esc = (v) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const lines = [HEADER.join(',')];
  for (const t of [...tx].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))) {
    const c = cats.get(t.categoryId), g = c?.genres?.find((x) => x.id === t.genreId);
    lines.push([t.date, c?.name || '-', g?.name || '-', t.item, t.memo, t.place, 'JPY', t.amount,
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
export function importCSV(text, { cats, exists, uid }) {
  const rows = parseCSV(text), head = (rows.shift() || []).map((h) => h.trim());
  const col = (n) => head.indexOf(n);
  if (col('日付') < 0 || col('支出') < 0) throw new Error('「日付」と「支出」の列が見つかりません。ZaimのCSV、またはこのアプリで書き出したCSVを選んでください。');
  const out = [], catRecs = new Map(), importId = uid();
  const res = { records: out, added: 0, duplicated: 0, ignored: 0, skipped: [], importId };
  const C = [...cats.values()].map((c) => ({ ...c, genres: [...(c.genres || [])] }));
  const findCat = (name, genre) => {
    if (!name) return {};
    let c = C.find((x) => x.name === name);
    if (!c) {
      const n = C.length;
      c = { id: `cat-${uid()}`, type: 'payment', name, icon: '🏷️', color: (n % 8) + 1, order: n, genres: [] };
      C.push(c); catRecs.set(c.id, c);
    }
    let g = genre && c.genres.find((x) => x.name === genre);
    if (genre && !g) { g = { id: `g-${uid()}`, name: genre }; c.genres.push(g); catRecs.set(c.id, c); }
    return { categoryId: c.id, genreId: g ? g.id : null };
  };
  const seen = new Map();
  rows.forEach((r, i) => {
    const v = (n) => { const x = col(n) < 0 ? '' : (r[col(n)] ?? '').trim(); return x === '-' ? '' : x; };
    const num = (n) => Number(v(n).replace(/[,¥円]/g, '') || 0);
    const line = i + 2;
    const date = v('日付').replace(/\//g, '-').replace(/-(\d)(?=-|$)/g, '-0$1').slice(0, 10);
    if (!isDate(date)) { res.skipped.push(`${line}行目: 日付を読み取れません`); return; }
    const method = v('方法') || (num('振替') ? 'transfer' : num('収入') ? 'income' : 'payment');
    if (['income', 'transfer', 'balance'].includes(method)) { res.ignored++; return; }
    if (method !== 'payment') { res.skipped.push(`${line}行目: 方法「${method}」には対応していません`); return; }
    const amount = num('支出');
    if (!/\d/.test(v('支出')) || !Number.isFinite(amount)) { res.skipped.push(`${line}行目: 金額を読み取れません`); return; }
    // 0円も記録として残す。ただし別の列に金額があるときは、誤って0円にしないように飛ばす
    if (!amount && ['支出', '収入', '振替', '残高調整'].some((n) => num(n))) { res.skipped.push(`${line}行目: 「方法」と金額の列が合いません`); return; }
    let id = v('ID');
    if (!id) {
      const h = hash(r.map((x) => x.trim()).join('\u0001')), n = seen.get(h) || 0;
      seen.set(h, n + 1);
      id = `csv-${h}-${n}`;
    }
    if (exists(id)) { res.duplicated++; return; }
    out.push({ id, kind: 'tx', data: {
      type: 'payment', date, amount: Math.round(amount), ...findCat(v('カテゴリ'), v('カテゴリの内訳')),
      item: v('品目'), memo: v('メモ'), place: v('お店'), excluded: v('集計の設定').includes('含めない'), importId, createdAt: Date.now() - i } });
    res.added++;
  });
  for (const c of catRecs.values()) { const { id, ...data } = c; out.unshift({ id, kind: 'category', data }); }
  return res;
}
