// 「通帳を読み取る」で書き出したCSVの読み取りと、給与への割り当ての計算
import { isDate } from './lib.js';

function cells(text) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
// 入金の行だけを返す。分類の道具で「収入の種類」「支払元」を足したCSVなら、その文字も返す。IDは日付・入金・残高から決め、同じ通帳を何度読んでも同じ記録になるようにする
export function parseBank(text, from = '0000-00-00') {
  const [head, ...body] = cells(text.replace(/^\uFEFF/, '')), at = (name) => (head || []).findIndex((c) => c.trim() === name);
  const col = { date: at('日付'), desc: at('摘要'), in: at('入金'), bal: at('残高'), check: at('検算'), type: at('収入の種類'), payer: at('支払元') };
  if (col.date < 0 || col.in < 0) throw new Error('通帳のCSVではありません。「通帳を読み取る」で書き出したファイルを選んでください');
  const int = (v) => { const n = Number(String(v ?? '').normalize('NFKC').replace(/[,¥円\s]/g, '')); return String(v ?? '').trim() && Number.isSafeInteger(n) ? n : null; };
  const rows = [], bad = [], seen = new Map(); let early = 0;
  for (const r of body) {
    if (!r.some((c) => c.trim())) continue;
    const amount = int(r[col.in]), date = (r[col.date] || '').trim().replace(/\//g, '-'); if (!amount && !(r[col.in] || '').trim()) continue;
    if (!isDate(date) || amount === null || amount <= 0) { if (amount !== 0) bad.push(r.join(' ').trim()); continue; }
    if (date < from) { early++; continue; }
    const key = `${date}-${amount}-${int(r[col.bal]) ?? 'x'}`, n = seen.get(key) || 0; seen.set(key, n + 1);
    rows.push({ id: `bank-${key}${n ? `-${n}` : ''}`, date, amount, desc: (r[col.desc] || '').trim(), check: (r[col.check] || '').trim() === '要確認', ...(col.type >= 0 && { type: (r[col.type] || '').trim(), payer: (r[col.payer] || '').trim() }) });
  }
  return { rows, bad, early };
}
// 給与・賞与ごとに、その月の税金や社会保険料の支出を1度だけ割り当てる。同じ日の給与、同じ月の給与、賞与の順
export function assign(pays, taxes) {
  const out = new Map(pays.map((p) => [p.id, []]));
  for (const t of taxes) {
    const near = pays.filter((p) => p.date.slice(0, 7) === t.date.slice(0, 7)), to = near.find((p) => p.date === t.date) || near.find((p) => p.type === 'salary') || near[0];
    if (to) out.get(to.id).push(t);
  }
  return out;
}
