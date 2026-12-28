// 「通帳を読み取る」で書き出したCSVの読み取りと、給与への割り当ての計算
import { isDate } from './lib.js';

export function cells(text, sep = ",") {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
    else if (c === '"') q = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
const cellOf = (r, c) => (c < 0 ? '' : (r[c] || '').trim());
// 給与の総額・所得税・年末調整の還付。「給与 − 所得税 ＋ 還付 ＝ 入金」にならないものは使わず、back を false にする
// given: 総額を本人が入力したもの。付いていなければ、手取りからの逆算
function backOf(r, col, amount) {
  const [gross, tax, more] = [col.gross, col.tax, col.refund].map((i) => cellOf(r, i)); if (!gross && !tax && !more) return {};
  const refund = more || '0', ok = [gross, tax, refund].every((v) => /^\d+$/.test(v)) && Number(gross) - Number(tax) + Number(refund) === amount;
  return { back: ok && { gross: Number(gross), tax: Number(tax), refund: Number(refund), given: cellOf(r, col.how) === '総額を入力' } };
}
// 奨学金ではない借入の、カテゴリの書き方。前の版の名前も読む
export const isOther = (t) => ['奨学金以外', 'ほかの借入', 'その他借入', 'その他の借入'].includes(String(t).normalize('NFKC').trim());
// 入金の行だけを返す。分類の道具で「区分」「カテゴリ」「支払元」「名目」を足したCSVなら、その文字も返す（前の形は「収入の種類」「支払元」）。
// 区分が「実収入」ならカテゴリの名前、ほかの区分ならその名前を type に入れるので、どちらの形も同じように扱える。IDは日付・入金・残高から決め、同じ通帳を何度読んでも同じ記録になるようにする
export function parseBank(text, from = '0000-00-00') {
  const [head, ...body] = cells(text.replace(/^\uFEFF/, '')), at = (name) => (head || []).findIndex((c) => c.trim() === name);
  const col = { date: at('日付'), desc: at('摘要'), in: at('入金'), bal: at('残高'), check: at('検算'), type: at('収入の種類'), payer: at('支払元'), about: at('名目'), gross: at('逆算した給与'), tax: at('逆算した所得税'), refund: at('年末調整の還付'), how: at('給与の計算'), note: at('メモ'), split: at('区分'), cat: at('カテゴリ'), pick: at('抽出') };
  const typeOf = (r) => (col.split < 0 ? cellOf(r, col.type) : ['', '実収入'].includes(cellOf(r, col.split)) || (cellOf(r, col.split) === '借入' && isOther(cellOf(r, col.cat))) ? cellOf(r, col.cat) : cellOf(r, col.split));
  if (col.date < 0 || col.in < 0) throw new Error('通帳のCSVではありません。「通帳を読み取る」で書き出したファイルを選んでください');
  const int = (v) => { const n = Number(String(v ?? '').normalize('NFKC').replace(/[,¥円\s]/g, '')); return String(v ?? '').trim() && Number.isSafeInteger(n) ? n : null; };
  const rows = [], bad = [], seen = new Map(), later = []; let early = 0;
  for (const r of body) {
    if (!r.some((c) => c.trim())) continue;
    const amount = int(r[col.in]), date = (r[col.date] || '').trim().replace(/\//g, '-'); if (!amount && !(r[col.in] || '').trim()) continue;
    if (!isDate(date) || amount === null || amount <= 0) { if (amount !== 0) bad.push(r.join(' ').trim()); continue; }
    if (date < from) { early++; continue; }
    const key = `${date}-${amount}-${int(r[col.bal]) ?? 'x'}`, n = seen.get(key) || 0; seen.set(key, n + 1);
    // 「抽出」の列があるCSVは、抽出済みの行だけを取り込む。ほかの行は件数だけを知らせる
    if (col.pick >= 0 && cellOf(r, col.pick) !== '抽出済み') { later.push(`bank-${key}${n ? `-${n}` : ''}`); continue; }
    rows.push({ id: `bank-${key}${n ? `-${n}` : ''}`, date, amount, desc: (r[col.desc] || '').trim(), check: (r[col.check] || '').trim() === '要確認', ...((col.type >= 0 || col.split >= 0) && { type: typeOf(r), payer: cellOf(r, col.payer) }), ...(cellOf(r, col.about) && { about: cellOf(r, col.about) }), ...(cellOf(r, col.note) && { note: cellOf(r, col.note) }), ...backOf(r, col, amount) });
  }
  return { rows, bad, early, later };
}
// 給与・賞与ごとに、その月の税金や社会保険料の支出を1度だけ割り当てる。同じ日の給与、同じ月の給与、賞与の順
export function assign(pays, taxes) {
  const out = new Map(pays.map((p) => [p.id, []]));
  for (const t of taxes) {
    const near = pays.filter((p) => p.date.slice(0, 7) === t.date.slice(0, 7)), to = near.find((p) => p.date === t.date) || near.find((p) => p.kind === 'salary') || near[0];
    if (to) out.get(to.id).push(t);
  }
  return out;
}
// 給与の所得税や還付と、すでに支出にある記録を1度だけ結び付ける。want: 給与ごとの額（0なら探さない）、near: 候補になる記録か
// 額が同じものを先に決め、残りは同じ月の給与に割り当てる。asked は、二重にならないか確かめる必要がある給与
export function pairUp(pays, recs, want, near) {
  const links = new Map(), left = new Set(recs), need = pays.filter((p) => want(p));
  for (const p of need) { const t = [...left].find((x) => near(p, x) && Math.abs(x.amount) === want(p)); if (t) { links.set(p.id, [t]); left.delete(t); } }
  const rest = need.filter((p) => !links.has(p.id)), asked = new Set([...links.keys(), ...rest.filter((p) => [...left].some((t) => near(p, t))).map((p) => p.id)]);
  for (const [id, list] of assign(rest, [...left].filter((t) => rest.some((p) => near(p, t))))) if (list.length) links.set(id, list);
  return { links, asked };
}
