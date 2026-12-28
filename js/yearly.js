// 「最初の額」と、年末や変わった日の額を、1つの資産・未払い・借金につき1行で書くCSVの、ひな形と読み取り。画面や保存に依存しない
//
// 書いてある日の額と、家計簿にある記録から計算した額との差だけを、記録として足す。すでに入っている支払いや引き出しは、二重にならない。
// 作る記録のIDは yr-<種類>-<名前>:<first・y2017（年末）・d20170331（その日）・end><連番>。同じ行を読み直すと、同じ記録を作り直して比べる
import { findPath, nameKey } from './lib.js';
import * as M from './money.js';
import { EXAMPLE, INFO, catText, csvText, readDate, readYen, same, sig, signed, slash, table } from './bulk.js';

// up・down: 年末の額が前より増えた・減ったときに作る記録。value は、お金は動かず、額だけが変わったもの
export const KINDS = {
  nisa: { name: '株式（NISA）', also: ['NISA', '投資信託（NISA）'], type: 'stock', acct: 'nisa', year: '時価', first: '買った額', end: '売った額', note: '年末の額は、12月31日の時価です。買い足しや一部の売却があるときは、下の「日付ごとのCSV」か「入力」で別に入れます。', eg: ['みほん全世界株式', '2022/01/11', 100000, { 2022: 96000, 2023: 118000, 2024: 131000, 2025: 140000 }] },
  tokutei: { name: '株式（特定口座）', also: ['特定口座', '投資信託（特定口座）'], type: 'stock', acct: 'tokutei', year: '時価', first: '買った額', end: '売った額（税引き前）', note: 'NISAと同じです。売ったときの税金は、税率から計算します。', eg: ['みほん電機', '2022/06/01', 80000, { 2022: 78000, 2023: 90000 }, '2024/08/20', 95000] },
  teiki: { name: '定期預金', also: [], type: 'deposit', form: '定期預金', up: 'value', down: 'back', year: '残高', first: '預けた額', end: '戻った額', note: '増えた分は利息、減った分は引き出しとみなします。', eg: ['みほん銀行の定期', '2023/04/01', 300000, { 2023: 300000, 2024: 300000 }, '2025/04/01', 300240] },
  bond: { name: '債券', also: ['債権'], type: 'deposit', form: '債券', up: 'value', down: 'value', year: '評価額', first: '買った額', end: '戻った額', note: '増えた分も減った分も、値動きとみなします。預金・現金は動きません。', eg: ['みほん国債', '2023/01/16', 100000, { 2023: 99500, 2024: 100200, 2025: 100400 }] },
  lent: { name: '貸付金', also: ['人に貸したお金', '貸したお金', '貸付'], type: 'deposit', form: '人に貸したお金', up: 'value', down: 'back', year: '残りの額', first: '貸した額', end: '最後に戻った額', note: '減った分は、戻ってきたとみなします。', eg: ['友人Aへ', '2023/05/10', 50000, { 2023: 30000 }, '2024/09/30', 30000, '', [['2023/10/31', 30000]]] },
  // 前の版の種類。ひな形には出さず、すでに入っている記録を読み直すときだけ使う
  other: { name: '前の「そのほか」', also: ['そのほかの資産', 'その他の資産', 'そのほか', 'その他'], old: true, type: 'deposit', form: 'そのほか', up: 'value', down: 'value', year: '評価額', first: '払った額', end: '戻った額', note: '債券と同じです。' },
  due: { name: '未払い', also: ['未払'], type: 'due', up: 'add', down: 'pay', year: 'まだ払っていない額', first: '未払いの額', end: '最後に払った額', note: '減った分は、払ったとみなします。増えた分は、未払いが増えたとみなします。カテゴリは、支出のカテゴリを「大 > 中 > 小」の形で書きます。', eg: ['国民年金 2022年度分', '2023/03/31', 199080, { 2023: 199080, 2024: 100000 }, '2025/02/28', 100900, '税金・社会保険料 > 社会保険料 > 国民年金保険料', [['2024/09/30', 100000]]] },
  debt: { name: '借金', also: ['借入'], type: 'debt', up: 'more', down: 'repay', year: '残りの額', first: '借りた額', end: '最後に返した額', note: '減った分は返済、増えた分は追加の借入とみなします。', eg: ['みほん銀行ローン', '2022/02/01', 240000, { 2022: 180000, 2023: 90000 }, '2024/11/30', 90000] },
};
export const USED = Object.values(KINDS).filter((k) => !k.old);
export const YEARLY = ['種類', '名前', '最初の日', '最初の額'], TAIL = ['終わった日', '終わったときの額', 'カテゴリ', 'メモ'], GUESS = '年末の額から計算した分。日付は年末にしています';
const PAIR = ['変わった日', '変わった後の額'];
const KEYS = { kind: '種類', name: '名前', date: '最初の日', amount: '最初の額', endDate: '終わった日', endAmount: '終わったときの額', cat: 'カテゴリ', memo: 'メモ' }, FAR = '9999-12-31';
const nice = (n) => `¥${n.toLocaleString()}`, yearsTo = (ctx) => { const a = Number(ctx.start.date.slice(0, 4)), z = Number(ctx.today.slice(0, 4)) - (ctx.today.endsWith('-12-31') ? 0 : 1); return Array.from({ length: z - a + 1 }, (_, i) => a + i); };
const sheet = (ctx, rows) => { const ys = yearsTo(ctx), ns = Array.from({ length: Math.max(2, ...rows.map((r) => r.pairs?.length || 0)) }, (_, i) => i); return csvText([[...YEARLY, ...ys.map((y) => `${y}年末`), ...ns.flatMap((i) => PAIR.map((l) => `${l}${i + 1}`)), ...TAIL], ...rows.map((r) => [r.kind, r.name, r.date, r.amount, ...ys.map((y) => r.years?.[y] ?? r.each ?? ''), ...ns.flatMap((i) => (r.each ? ['日付が分かるときだけ', r.each] : r.pairs?.[i] || ['', ''])), r.endDate, r.endAmount, r.cat, r.memo])]); };
export const template = (ctx) => sheet(ctx, [
  ...USED.map((k) => ({ kind: `${INFO}: ${k.name}`, name: '必須', date: '必須', amount: `必須（${k.first}）`, each: k.year, endDate: '終わったときだけ', endAmount: `終わったときだけ（${k.end}）`, cat: k.type === 'due' ? '必須' : '', memo: '任意' })),
  ...USED.map(({ name, eg }) => ({ kind: `${EXAMPLE}: ${name}`, name: eg[0], date: eg[1], amount: eg[2], years: eg[3], endDate: eg[4], endAmount: eg[5], cat: eg[6], pairs: eg[7] })),
]);

// ---------- 読み取り ----------
// 見出しが「2024年末」や「2024/3/31」なら、その日付
const dayOf = (t) => { const y = /^(\d{4})年?(末|12月末)?$/.exec(nameKey(t))?.[1]; return y ? `${y}-12-31` : readDate(t); };
const dayText = (d) => (d.endsWith('-12-31') ? `${d.slice(0, 4)}年末` : slash(d)), partOf = (d) => (d.endsWith('-12-31') ? `y${d.slice(0, 4)}` : `d${d.replace(/-/g, '')}`);
export const isYearly = (text) => { try { return table(text, YEARLY).at >= 0; } catch { return false; } };
export function parse(text) {
  const { all, at: top } = table(text, YEARLY), heads = all[top], at = Object.fromEntries(Object.entries(KEYS).map(([k, l]) => [k, heads.findIndex((c) => same(c, l))])), ys = heads.map((c, i) => [dayOf(c), i]).filter(([y]) => y).sort(), [on, to] = PAIR.map((l) => heads.flatMap((c, i) => (new RegExp(`^${l}\\d*$`).test(nameKey(c)) ? [i] : []))), rows = []; let skipped = 0;
  const twice = ys.find(([y], i) => ys[i - 1]?.[0] === y); if (twice) throw new Error(`「${dayText(twice[0])}」の列が2つあります`);
  if (on.length !== to.length) throw new Error(`「${PAIR[0]}」と「${PAIR[1]}」の列の数が合いません`);
  all.slice(top + 1).forEach((r, i) => {
    const cell = (n) => (n < 0 ? '' : (r[n] || '').trim()), raw = Object.fromEntries(Object.entries(at).map(([k, n]) => [k, cell(n)])), years = ys.map(([y, n]) => [y, cell(n)]), pairs = on.map((n, k) => [cell(n), cell(to[k])]);
    if (![...Object.values(raw), ...years.map(([, c]) => c), ...pairs.flat()].some(Boolean)) return;
    if (new RegExp(`^(${INFO}|${EXAMPLE})[:：]`).test(raw.kind)) { skipped++; return; }
    const why = [], v = { years: new Map() }, kind = Object.keys(KINDS).find((k) => [KINDS[k].name, ...KINDS[k].also].some((n) => same(n, raw.kind))), num = (k, l) => { if (!raw[k]) return; const n = readYen(raw[k]); if (n === null) why.push(`${l}「${raw[k]}」を読めません。0以上の整数で入れてください`); else v[k] = n; }, day = (k, l) => { if (!raw[k]) return; const d = readDate(raw[k]); if (!d) why.push(`${l}「${raw[k]}」を読めません。「2025/4/1」の形で入れてください`); else v[k] = d; };
    if (!kind) why.push(!raw.kind ? '種類が空です' : /^(株|株式|投資信託)$/.test(nameKey(raw.kind)) ? '「株式（NISA）」か「株式（特定口座）」にしてください' : `種類「${raw.kind}」は使えません`);
    if (raw.name) v.name = raw.name.replace(/\s*\n\s*/g, ' '); else why.push('名前が空です');
    day('date', KEYS.date); num('amount', KEYS.amount); day('endDate', KEYS.endDate); num('endAmount', KEYS.endAmount);
    if (v.amount === 0) why.push('最初の額が0円です');
    for (const [y, c] of years) if (c) { const n = readYen(c); if (n === null) why.push(`${dayText(y)}の「${c}」を読めません。0以上の整数か、分からなければ空にしてください`); else v.years.set(y, n); } else v.years.set(y, null); // 列はあるが空
    for (const [a, b] of pairs) if (a || b) { const d = readDate(a), n = readYen(b), old = v.years.get(d); if (!a || !b) why.push(`「${PAIR[0]}」と「${PAIR[1]}」は、両方を入れてください（${a || b}）`); else if (!d) why.push(`${PAIR[0]}「${a}」を読めません。「2025/4/1」の形で入れてください`); else if (n === null) why.push(`${slash(d)}の「${b}」を読めません。0以上の整数で入れてください`); else if (old !== undefined && old !== null && old !== n) why.push(`${dayText(d)}の額が、2か所で違っています`); else v.years.set(d, n); }
    if (raw.cat) v.cat = raw.cat.split(/[>＞›]/).map((x) => x.trim()).filter(Boolean); if (raw.memo) v.memo = raw.memo.replace(/\r/g, '');
    if (v.endAmount !== undefined && !v.endDate && !why.length) why.push('終わったときの額があるのに、終わった日が空です');
    if (v.endDate && v.date && v.endDate < v.date) why.push('終わった日が、最初の日より前です');
    rows.push({ line: top + 2 + i, raw, kind, v, hasEnd: at.endDate >= 0, hasDays: on.length > 0, ...(why.length && { why }) });
  });
  return { rows, skipped };
}

// ---------- 今ある記録との照らし合わせ ----------
const stem = (kind, name) => `yr-${kind}-${nameKey(name).replace(/:/g, '_')}:`;
const dueName = (t, ctx) => t.item || t.place || ctx.catOf(t).at(-1) || '支出', live = (l) => new Map(l.map((x) => [x.id, x]));
const kindOfAsset = (a) => (a.type === 'stock' ? a.acct : a.type === 'debt' ? 'debt' : Object.keys(KINDS).find((k) => KINDS[k].form === a.form) || 'other');
// 種類と名前ごとに、今ある資産・未払い・借金を並べる
function things(ctx) {
  const buys = new Map(); for (const m of ctx.moves) if (m.type === 'buy' && (!buys.has(m.assetId) || m.date < buys.get(m.assetId).date)) buys.set(m.assetId, m);
  return [...ctx.assets.map((a) => { const b = a.type === 'stock' && !a.opening ? buys.get(a.id) : null; return { id: a.id, kind: kindOfAsset(a), name: a.name || a.lender, date: b?.date || a.date, amount: b ? b.amount : a.type === 'stock' ? a.opening?.cost || 0 : a.got ?? a.amount, first: b || a, a }; }), ...ctx.txs.filter((t) => t.due).map((t) => ({ id: t.id, kind: 'due', name: dueName(t, ctx), date: t.date, amount: t.amount, first: t, a: t }))];
}
const part = (id) => /:(first|y\d{4}|d\d{8}|end)\d*$/.exec(id)?.[1];
const bare = (d) => { const { id, createdAt, csv, ...r } = d; return JSON.stringify(Object.entries(r).filter(([, x]) => x !== undefined && x !== null && x !== '').sort()); };

// 前の版の「そのほかの資産」の行。同じ記録がもうあればそのまま読み、なければ本人に種類を選んでもらう
export function askForm(row, ctx, form) {
  if (row.kind !== 'other') return row; if (form) return { ...row, kind: Object.keys(KINDS).find((k) => KINDS[k].form === form), asked: form };
  return things(ctx).some((t) => t.kind === 'other' && same(t.name, row.v.name)) ? row : { ...row, ask: true, why: [...(row.why || []), `「${row.raw.kind}」という種類はなくしました。下で選んでください`] };
}
// st は bulk.js の plan と同じ。1行が1つの資産なので、行ごとに、足す・変える・消す記録をまとめて決める
export function plan(rows, ctx, picks = new Map()) {
  const own = things(ctx), pool = { asset: live(ctx.assets), move: live(ctx.moves), tx: live(ctx.txs) }, items = rows.map((r) => ({ ...r, st: r.why ? 'bad' : '' })), seen = new Map(), list = [];
  const byAsset = new Map(); for (const m of ctx.moves) byAsset.set(m.assetId, [...(byAsset.get(m.assetId) || []), m]);
  for (const it of items) if (!it.st) { const k = stem(it.kind, it.v.name), o = seen.get(k); if (o) { for (const x of [o, it]) Object.assign(x, { st: 'bad', why: [`同じ種類と名前の行が、${x === o ? it.line : o.line}行目にもあります。名前を変えて区別してください`] }); } else seen.set(k, it); }
  for (const it of items) {
    if (it.st) continue;
    const r = build(it, ctx, own, pool, byAsset); if (r.why) { Object.assign(it, { st: 'bad', why: [r.why] }); continue; }
    Object.assign(it, { made: r.fresh, steps: r.steps, gone: r.gone, note: r.note, guess: r.guess, st: !r.list.length ? 'same' : r.note ? 'check' : r.fresh ? 'new' : 'change' });
    if (it.st === 'same') continue; it.on = picks.get(it.line) ?? it.st !== 'check'; it.was = !r.fresh; if (it.on) list.push(...r.list);
  }
  return { items, list };
}
function build(it, ctx, own, pool, byAsset) {
  const v = { ...it.v, years: new Map(it.v.years) }, k = KINDS[it.kind], key = stem(it.kind, v.name), firstId = `${key}first`, isMine = (id) => id.startsWith(key) && !!part(id), stock = k.type === 'stock';
  // 1. 元になる記録を決める。前にCSVから入れたもの、家計簿にある同じ名前のもの、新しいもの
  const all = own.filter((t) => t.kind === it.kind && same(t.name, v.name) && !(isMine(t.id) && t.id !== firstId)), mine = (stock ? pool.move : k.type === 'due' ? pool.tx : pool.asset).get(firstId);
  const named = all.length > 1 && !mine && v.date ? all.filter((t) => t.date === v.date) : all; let base = mine && !stock ? own.find((t) => t.id === firstId) : named[0];
  if (!mine && named.length > 1) return { why: `同じ名前の記録が${named.length}件あります。最初の日で区別できないので、家計簿で名前を変えてください` };
  if (!mine && all.length > 1 && !named.length) return { why: `同じ名前の記録が${all.length}件ありますが、最初の日が${slash(v.date)}のものはありません` };
  if (!base || mine) for (const f of ['date', 'amount']) if (v[f] === undefined && !mine) return { why: `${KEYS[f]}が空です` };
  const date = v.date || mine?.date || base.date, amount = v.amount ?? mine?.amount ?? base.amount;
  if (date < ctx.start.date) return { why: `${slash(ctx.start.date)}より前の日付は入れられません` };
  if (base && !mine) { const no = (l, a, b) => ({ why: `家計簿にある「${v.name}」の${l}（${a}）と違います（CSVは${b}）。家計簿の記録か、CSVを直してください。別のものなら、名前を変えてください` }); if (v.date && v.date !== base.date) return no('最初の日', slash(base.date), slash(v.date)); if (v.amount !== undefined && v.amount !== base.amount && v.amount !== base.a.amount) return no('最初の額', nice(base.amount), nice(v.amount)); }
  const want = new Map(), at0 = ctx.now || 0, put = (id, kind, data) => want.set(id, { id, kind, data: signed({ createdAt: at0, ...data }) }); let assetId = base?.id, tags = base?.a.tags;
  if (!base || mine) {
    const b = { date, amount, ...((v.memo || mine?.memo) && { memo: v.memo ?? mine.memo }) };
    if (stock) { assetId = base?.id || `csv-stock-${k.acct}-${nameKey(v.name)}`; if (!base) put(assetId, 'asset', { type: 'stock', name: v.name, acct: k.acct, date }); put(firstId, 'move', { type: 'buy', assetId, ...b }); }
    else {
      assetId = firstId;
      if (k.type === 'due') {
        if (!v.cat && !mine) return { why: 'カテゴリが空です' };
        if (v.cat) { const { ids, missing } = findPath(ctx.cats, v.cat); if (missing.length) return { why: `カテゴリ「${catText(v.cat)}」が家計簿にありません` }; tags = nameKey(catText(v.cat)) === nameKey(mine ? ctx.catOf(mine).join(' > ') : '') ? mine.tags : ctx.pathOf(ids.at(-1)); }
        put(firstId, 'tx', { type: 'payment', place: '', excluded: false, memo: '', ...b, item: v.name, tags, due: true });
      } else put(firstId, 'asset', k.type === 'debt' ? { type: 'debt', loan: false, lender: v.name, monthly: 0, day: 1, payFrom: date, name: v.name, ...b } : { type: 'deposit', form: k.form, due: null, name: v.name, ...b });
    }
  }
  // 2. CSVに列がない日と、列のない「終わった日」は、前に入れた内容を残す。記録をそのまま残すと、間に日付の分かる支払いを足したときに二重になるので、そのときの残りの額から作り直す
  const olds = [...pool.move.values(), ...pool.tx.values()].filter((x) => (isMine(x.id) || (x.id.startsWith('fee-') && isMine(x.id.slice(4)))) && x.id !== firstId), vals = stock ? (byAsset.get(assetId) || []).filter((m) => m.type === 'value') : [];
  const kindIn = (id) => (pool.move.has(id) ? 'move' : 'tx'), stay = new Map();
  if (mine || olds.length) {
    const ids = new Set([assetId, ...olds.filter((o) => o.due).map((o) => o.id)]), was = { start: ctx.start, incomes: [], assets: pool.asset.has(assetId) ? [pool.asset.get(assetId)] : [], txs: [...ids].map((id) => pool.tx.get(id)).filter((t) => t?.due), moves: [...ids].flatMap((id) => byAsset.get(id) || []) };
    if (!stock) for (const o of olds) { const p = part(o.id), d = o.date; if (p && p !== 'end' && !v.years.has(d) && partOf(d) === p && (p[0] === 'y' || !it.hasDays)) stay.set(d, [...M.run(was, d).items.values()].reduce((n, x) => n + x.left, 0)); }
    const ends = olds.filter((o) => part(o.id) === 'end'); if (!it.hasEnd && ends.length) { v.endDate = ends[0].date; v.endAmount = ends.reduce((n, o) => n + o.amount, 0); }
  }
  for (const [d, x] of stay) v.years.set(d, x);
  // 3. この1つだけの、小さな帳簿で計算する
  const group = () => [assetId, ...[...want.values()].filter((w) => w.kind === 'tx' && w.data.due && w.id !== assetId).map((w) => w.id)], full = (w) => ({ id: w.id, ...w.data });
  const dropped = (d) => v.years.get(d) === null || (it.hasDays && !d.endsWith('-12-31') && !v.years.has(d)); // CSVで空にした日の時価
  const book = (only) => { const ids = new Set(only ? [assetId] : group()), w = [...want.values()], mineIds = new Set([firstId, ...olds.map((o) => o.id)]), pick = (kind, f) => [...f.filter((x) => !mineIds.has(x.id) && !want.has(x.id)), ...w.filter((x) => x.kind === kind).map(full)]; return { start: ctx.start, incomes: [], assets: pick('asset', pool.asset.has(assetId) ? [pool.asset.get(assetId)] : []), txs: pick('tx', pool.tx.has(assetId) ? [pool.tx.get(assetId)] : []).filter((t) => t.due), moves: pick('move', (byAsset.get(assetId) || []).filter((m) => !(m.type === 'value' && m.by === 'yr' && m.csv === sig(m) && dropped(m.date)))).filter((m) => ids.has(m.assetId)) }; };
  const state = (until) => { const items = M.run(book(), until).items; return stock ? items.get(assetId) : { left: group().reduce((n, id) => n + (items.get(id)?.left || 0), 0), of: (id) => items.get(id)?.left || 0 }; };
  const first0 = book(), closing = (d) => first0.moves.filter((m) => m.date === d && ['back', 'pay', 'repay', 'sell'].includes(m.type)).reduce((n, m) => n + m.amount + (pool.tx.get(`fee-${m.id}`)?.amount || 0), 0), calm = stock ? null : new Map(M.run(first0, FAR).log.map((e) => [e.r.id, e]));
  const steps = [], guess = []; let n = 0;
  // 減った分・増えた分を記録にする
  const less = (p, d, sum, over, data) => {
    const back = k.type === 'deposit', type = back ? 'back' : k.type === 'due' ? 'pay' : 'repay', s = state(d); let rest = sum; n = 0;
    for (const id of group()) { const have = s.of(id), off = Math.min(rest, have); if (!off) continue; rest -= off; const last = !rest, mid = `${key}${p}${n++ || ''}`; put(mid, 'move', { type, assetId: id, date: d, amount: off + (back && last ? over : 0), ...(type !== 'repay' && off < have && { part: true }), ...data }); if (last && over && !back) put(`fee-${mid}`, 'tx', { type: 'payment', place: '', item: k.type === 'due' ? '手数料・加算額' : '借入の利息', memo: v.name, excluded: false, tags: k.type === 'due' ? tags : ctx.pathOf('k19-1'), amount: over, date: d, createdAt: data.createdAt }); if (last) break; }
  };
  const marks = [...[...v.years].filter(([, x]) => x !== null).map(([d, x]) => ({ p: partOf(d), d, x })), ...(v.endDate ? [{ p: 'end', d: v.endDate }] : [])].sort((a, b) => (a.d !== b.d ? (a.d < b.d ? -1 : 1) : a.p === 'end' ? -1 : 1));
  for (const { p, d, x } of marks) {
    // 同じ日のほかの記録より後に計算する
    const now = book(), late = { createdAt: 1 + Math.max(Date.parse(`${d}T00:00:00Z`) + 2 * 864e5 - 1, ...[...now.assets, ...now.txs, ...now.moves].filter((r) => r.date === d).map((r) => r.createdAt || 0)) }, y = dayText(d), exact = p[0] === 'd', memo = exact ? {} : { memo: GUESS }, s = state(d), have = stock ? (s && (s.cost > 0 || s.book > 0) ? 1 : 0) : s.left;
    if (p !== 'end') {
      if (d > ctx.today) return { why: `${y}は、まだ来ていません` };
      if (d < date) { if (x) return { why: `${y}は、最初の日（${slash(date)}）より前です` }; continue; }
      if (v.endDate && v.endDate <= d) { if (x) return { why: `${y}は、終わった日（${slash(v.endDate)}）より後です` }; continue; }
      if (stock) {
        if (!have) { if (x) return { why: `${y}には、「${v.name}」を持っていません` }; continue; }
        const id = M.valueId(assetId, exact ? d : d.slice(0, 4)), was = pool.move.get(id); if (!x) guess.push(`${y}の時価が0円です。売ったのなら、「終わった日」と「終わったときの額」に入れてください`);
        if (was && was.amount === x) { const { id: _, ...o } = was; want.set(id, { id, kind: 'move', data: o }); } else put(id, 'move', { type: 'value', assetId, amount: x, rate: was?.rate ?? ctx.rate, date: d, by: 'yr', ...late });
        steps.push([`${y}の時価`, x]); continue;
      }
      const diff = x - have, when = exact ? y : `${d.slice(0, 4)}年`; if (!diff) continue;
      if (!have) return { why: `${y}より前に、残りが0円になっています` };
      const to = diff > 0 ? k.up : k.down;
      if (to === 'value') { put(`${key}${p}`, 'move', { type: 'value', assetId, amount: x, date: d, ...late }); steps.push([`${y}の${k.year.endsWith('額') ? k.year : '残高'}`, x]); }
      else if (to === 'more') { put(`${key}${p}`, 'move', { type: 'more', assetId, amount: diff, date: d, ...memo, ...late }); steps.push([`${when}に増えた借金`, diff]); }
      else if (to === 'add') { put(`${key}${p}`, 'tx', { type: 'payment', place: '', item: v.name, memo: '', ...memo, excluded: false, tags, amount: diff, date: d, due: true, ...late }); steps.push([`${when}に増えた未払い`, diff]); }
      else { less(p, d, -diff, 0, { ...memo, ...late }); steps.push([`${when}に${{ deposit: '戻った', due: '払った', debt: '返した' }[k.type]}分`, -diff]); if (!exact) guess.push(''); spent(-diff, d.slice(0, 4), exact ? d : undefined); }
      continue;
    }
    if (d > ctx.today) return { why: '終わった日が、今日より後です' };
    if (!have) { if (closing(d) && (v.endAmount === undefined || closing(d) === v.endAmount)) continue; return { why: `${slash(d)}には、もう残りがありません` }; }
    if (stock) { if (!v.endAmount) return { why: '終わったときの額（売った額）を入れてください' }; put(`${key}end`, 'move', { type: 'sell', assetId, amount: v.endAmount, tax: M.taxOn(k.acct, v.endAmount - s.cost, ctx.rate), date: d }); steps.push([`${slash(d)}に売却`, v.endAmount]); continue; }
    const e = v.endAmount ?? have, over = e - have; if (over < 0 && k.type !== 'deposit') return { why: `終わったときの額（${nice(e)}）が、残り（${nice(have)}）より少なくなっています。途中で${k.type === 'due' ? '払った' : '返した'}分は、「変わった日」と「変わった後の額」に入れてください` };
    if (!e) return { why: '終わったときの額が0円です' };
    if (k.type === 'deposit') put(`${key}end`, 'move', { type: 'back', assetId, amount: e, date: d }); else less('end', d, have, over, {});
    steps.push([`${slash(d)}に${{ deposit: '戻った', due: '払った', debt: '返した' }[k.type]}`, e]); if (over) steps.push([k.type === 'deposit' ? (over > 0 ? '　うち利息' : '　預けた額との差') : k.type === 'due' ? '　うち手数料' : '　うち利息', over]); spent(e, d.slice(0, 4), d);
  }
  // 同じ額の支出がすでにあれば、二重かもしれない
  function spent(sum, y, d) {
    if (k.type === 'deposit') return; const near = ctx.txs.filter((t) => !t.due && !t.refund && t.date.startsWith(y) && !t.id.startsWith('fee-') && (k.type === 'due' ? tags?.length && t.tags?.includes(tags.at(-1)) : t.tags?.includes('k19'))), all = near.reduce((a, t) => a + t.amount, 0);
    if (near.some((t) => t.amount === sum) || all === sum) guess.push(`${d ? slash(d) : `${y}年`}に${k.type === 'due' ? '払った' : '返した'}${nice(sum)}と同じ額の支出が、すでにあります。入れると二重になります`);
  }
  if (k.type === 'due' && !base) { const t = ctx.txs.find((x) => !x.due && x.date === date && x.amount === amount); if (t) guess.push('最初の日と同じ日・同じ額の支出が、すでにあります。入れると二重になるかもしれません'); }
  if (!stock) { const after = M.run(book(), FAR).log, bad = after.find((e) => !want.has(e.r.id) && ((e.kind === 'back' && steps.some(([l]) => l.includes('戻った分')) && (e.interest || 0) !== (calm.get(e.r.id)?.interest || 0)) || (e.kind === 'pay' && e.gain < 0) || (e.kind === 'repay' && e.paid < e.r.amount && calm.get(e.r.id)?.paid !== e.paid))); if (bad) return { why: `${slash(bad.date)}の記録と合わなくなります。前の日の額を確かめてください` }; }
  // 4. 今ある記録と比べ、違うものだけを書く
  const list = [], notes = guess.filter(Boolean); let touched = false;
  for (const w of want.values()) { const was = pool[w.kind].get(w.id), { id, ...d } = was || {}; if (was && bare(d) === bare(w.data)) continue; if (was && (isMine(w.id) || d.by === 'yr') && d.csv !== sig(d)) touched = true; list.push({ ...w, data: { ...w.data, ...(was && { createdAt: d.createdAt }) } }); }
  const gone = []; for (const o of [...olds, ...vals.filter((m) => m.by === 'yr' && m.csv === sig(m) && dropped(m.date))]) if (!want.has(o.id)) { const { id, ...d } = o; if (d.csv !== sig(d)) touched = true; const kind = kindIn(id); list.push({ id, kind, data: d, deleted: true }); if (!id.startsWith('fee-')) gone.push(`${dayText(d.date)}の${nice(d.amount)}`); }
  if (touched) notes.unshift('取り込んだあとに、家計簿で直した記録があります。チェックを付けると、CSVの内容に変えます');
  return { list, steps, gone, fresh: !base, guess: guess.includes(''), note: notes.join('。') };
}

// ---------- 今ある記録の書き出し ----------
export function listText(ctx) {
  const ys = yearsTo(ctx), moves = new Map(), group = (id) => /^(yr-due-.*:)(?:y\d{4}|d\d{8})\d*$/.exec(id)?.[1]; for (const m of ctx.moves) moves.set(m.assetId, [...(moves.get(m.assetId) || []), m]);
  const fees = new Map(ctx.txs.filter((t) => t.id.startsWith('fee-')).map((t) => [t.id.slice(4), t.amount])), own = things(ctx), ids = new Set(own.map((t) => t.id));
  return sheet(ctx, own.filter((t) => !(group(t.id) && ids.has(`${group(t.id)}first`))).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)).map((t) => {
    const stock = t.a.type === 'stock', due = t.kind === 'due', set = [t, ...own.filter((o) => group(o.id) && `${group(o.id)}first` === t.id)], mv = set.flatMap((o) => moves.get(o.id) || []), l = { start: ctx.start, incomes: [], assets: due ? [] : [t.a], txs: due ? set.map((o) => o.a) : [], moves: mv }, at = (d) => { const s = [...M.run(l, d).items.values()]; return stock ? (s[0] && (s[0].cost > 0 || s[0].book > 0) ? 1 : 0) : s.reduce((n, x) => n + x.left, 0); };
    const ends = mv.filter((m) => ['sell', 'back', 'pay', 'repay'].includes(m.type)).sort((a, b) => (a.date < b.date ? -1 : 1)), over = ends.length && !at(FAR), end = over && ends.at(-1).date, years = {};
    for (const y of ys) { const d = `${y}-12-31`; if (d < t.date || (end && end <= d)) continue; const val = stock && mv.find((m) => m.type === 'value' && m.date === d); if (stock ? val : true) years[y] = stock ? val.amount : at(d); }
    // 年の途中の額は、CSVで入れた日の分だけを書き出す。家計簿で入れた支払いなどは、日付ごとの記録がもうある
    const days = [...new Set([...mv, ...set.map((o) => o.a)].filter((m) => (stock ? m.type === 'value' && !m.date.endsWith('-12-31') : /^d/.test(part(m.id) || ''))).map((m) => m.date))].filter((d) => !(end && end <= d)).sort(), pairs = days.map((d) => [slash(d), stock ? mv.find((m) => m.type === 'value' && m.date === d).amount : at(d)]);
    return { pairs, kind: KINDS[t.kind].name, name: t.name, date: slash(t.date), amount: t.amount, years, ...(end && { endDate: slash(end), endAmount: ends.filter((m) => m.date === end).reduce((n, m) => n + m.amount + (fees.get(m.id) || 0), 0) }), cat: due ? ctx.catOf(t.a).join(' > ') : '', memo: (stock ? t.first : t.a).memo || '' };
  }));
}
