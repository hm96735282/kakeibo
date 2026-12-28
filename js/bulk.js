// 株式・年末の時価・定期預金・未払いをまとめて入れるCSVの、ひな形と読み取り。画面や保存に依存しない
import { FORMS, OLD_FORM, findPath, formOf, isDate, nameKey } from './lib.js';
import * as M from './money.js';
import { cells } from './passbook.js';

const FAR = '9999-12-31';
export const COLS = [['kind', '種類'], ['date', '日付'], ['name', '名前'], ['amount', '金額'], ['acct', '口座'], ['part', '全部・一部'], ['sold', '売った数'], ['held', '持っていた数'], ['tax', '税金・手数料'], ['from', 'もとの日付'], ['back', '戻る予定日'], ['cat', 'カテゴリ'], ['memo', 'メモ'], ['no', '番号']];
export const LABEL = Object.fromEntries(COLS);
// 種類ごとの、必ず入れる列（need）と任意の列（may）。名前は、入力画面の「区分」と同じにする
export const KINDS = {
  buy: { name: '株式購入', also: ['株式の購入', '投資信託の購入', '投資信託購入'], need: ['date', 'name', 'amount', 'acct'], may: ['memo'], note: '金額は、手数料も含めて払った額です。口座は「NISA」か「特定口座」です。', eg: { date: '2024/01/10', name: 'みほん全世界株式', amount: '100000', acct: 'NISA' } },
  sell: { name: '株式売却', also: ['株式の売却', '投資信託の売却', '投資信託売却'], need: ['date', 'name', 'amount'], may: ['acct', 'sold', 'held', 'tax', 'memo'], note: '金額は、手数料を引いた、税金を引く前の額です。一部だけ売ったときは、売った数と持っていた数を入れます。税金が空なら、税率から計算します。', eg: { date: '2025/06/20', name: 'みほん全世界株式', amount: '60000', acct: 'NISA', sold: '50', held: '100' } },
  value: { name: '年末時価', also: ['年末の時価', '時価'], need: ['date', 'name', 'amount'], may: ['acct'], note: '日付は「2024」のように年だけでかまいません。金額は、12月31日の評価額の合計です。すでに入れた時価も、同じ年と名前で書くと変えられます。', eg: { date: '2024', name: 'みほん全世界株式', amount: '115000', acct: 'NISA' } },
  lend: { form: '定期預金', name: '定期預金預け入れ', also: ['定期預金の預け入れ'], need: ['date', 'name', 'amount'], may: ['back', 'memo'], note: '戻る予定日には、満期の日を入れます。', eg: { date: '2024/04/01', name: 'みほん銀行の定期', amount: '300000', back: '2025/04/01' } },
  back: { form: '定期預金', name: '定期預金引き出し', also: ['定期預金の引き出し'], need: ['date', 'name', 'amount'], may: ['part', 'from', 'memo'], note: '名前は、定期預金預け入れと同じにします。全部引き出したときは、預けた額との差を利息にします。', eg: { date: '2025/04/01', name: 'みほん銀行の定期', amount: '300240' } },
  bond: { as: 'lend', form: '債券', name: '債券購入', also: ['債券の購入'], need: ['date', 'name', 'amount'], may: ['back', 'memo'], note: '戻る予定日には、満期の日を入れます。', eg: { date: '2023/01/16', name: 'みほん国債', amount: '100000', back: '2033/01/16' } },
  bondback: { as: 'back', form: '債券', name: '債券償還', also: ['債券の償還', '債券売却', '債券の売却'], need: ['date', 'name', 'amount'], may: ['part', 'from', 'memo'], note: '満期の前に売ったときも、ここに入れます。名前は、債券購入と同じにします。', eg: { date: '2026/01/15', name: 'みほん国債', amount: '100200' } },
  loan: { as: 'lend', form: '人に貸したお金', name: '貸付', also: ['貸したお金', '人に貸したお金'], need: ['date', 'name', 'amount'], may: ['back', 'memo'], note: '人に貸したお金です。', eg: { date: '2023/05/10', name: '友人Aへ', amount: '50000' } },
  loanback: { as: 'back', form: '人に貸したお金', name: '貸付回収', also: ['貸付の回収'], need: ['date', 'name', 'amount'], may: ['part', 'from', 'memo'], note: '貸したお金が戻ったときです。名前は、貸付と同じにします。', eg: { date: '2023/10/31', name: '友人Aへ', amount: '20000', part: '一部' } },
  due: { name: '未払い', also: [], need: ['date', 'name', 'amount', 'cat'], may: ['memo'], note: '実支出のうち、まだ払っていないものです。カテゴリは、支出のカテゴリを「大 > 中 > 小」の形で書きます。', eg: { date: '2024/05/31', name: '国民年金 5月分', amount: '16980', cat: '税金・社会保険料 > 社会保険料 > 国民年金保険料' } },
  pay: { name: '未払い精算', also: ['未払いの支払い', '未払い分の支払い'], need: ['date', 'name', 'amount'], may: ['part', 'tax', 'from', 'memo'], note: '実支出には未払いにした月に数えてあるので、手数料だけが新しい実支出になります。名前は、未払いと同じにします。金額は、手数料も含めて払った額です。全部払ったときは、元の額を超えた分を手数料にします。一部だけのときの手数料は「税金・手数料」に入れます。', eg: { date: '2026/02/10', name: '国民年金 5月分', amount: '17000' } },
};
// 前の版の、預け方の列で種類を分けていた書き方。どの種類か分からなければ、確かめる画面で選んでもらう
const OLD_KIND = { lend: ['定期預金・債権の預け入れ', '預け入れ', OLD_FORM.outName], back: ['定期預金・債権の引き出し', '引き出し', OLD_FORM.backName] }, OLD_HEAD = { 口座: '口座・預け方' };
// 種類の名前。預けたお金は、記録の form で名前が変わる
export const kindName = (kind, form) => (kind === 'lend' ? formOf(form).outName : kind === 'back' ? formOf(form).backName : KINDS[kind].name);
const ACCT = { nisa: 'NISA', tokutei: '特定口座' };
export const INFO = '説明', EXAMPLE = '例';

// ---------- 書き出し ----------
const quote = (v) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
export const slash = (d) => (d || '').replace(/-/g, '/');
export const csvText = (rows) => `\uFEFF${rows.map((r) => r.map((c) => quote(String(c ?? ''))).join(',')).join('\r\n')}\r\n`;
const toText = (rows) => csvText([COLS.map(([, l]) => l), ...rows.map((r) => COLS.map(([k]) => r[k]))]);
// 説明の行で、種類ごとに要る列を示し、記入例を続ける。どちらも、消さなくても読み込まない
export const template = () => toText([
  ...Object.values(KINDS).map((k) => ({ ...Object.fromEntries(COLS.map(([c]) => [c, k.need.includes(c) ? '必須' : k.may.includes(c) ? '任意' : ''])), kind: `${INFO}: ${k.name}` })),
  ...Object.values(KINDS).map((k) => ({ ...k.eg, kind: `${EXAMPLE}: ${k.name}` })),
]);
export const listText = (ctx) => toText(known(ctx).sort((a, b) => (a.v.date < b.v.date ? -1 : a.v.date > b.v.date ? 1 : 0)).map(({ id, kind, v }) => ({
  ...v, kind: kindName(kind, v.form || v.acct), date: kind === 'value' ? v.date.slice(0, 4) : slash(v.date), from: slash(v.from), back: slash(v.back), acct: ACCT[v.acct] || '', part: v.part ? '一部' : '', no: id })));

// ---------- 読み取り ----------
// Numbers と Excel が書き出す文字コード（UTF-8、UTF-16、シフトJIS）を見分ける
export function decode(buf) {
  const b = new Uint8Array(buf);
  if ((b[0] === 0x50 && b[1] === 0x4b) || (b[0] === 0xd0 && b[1] === 0xcf)) throw new Error('NumbersやExcelのファイルのままでは読めません。CSVで書き出してから選んでください');
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('shift_jis').decode(b); }
}
const flat = (v) => String(v ?? '').normalize('NFKC').trim();
export function readDate(text) {
  const t = flat(text).replace(/[(][^)]*[)]/g, '').replace(/[\sT]+\d{1,2}:\d{2}.*$/, '').trim(), era = /^(令和|平成|R|H)\s*(\d+|元)[年./-]\s*(\d+)[月./-]\s*(\d+)日?$/i.exec(t);
  const m = era ? [0, (/^(令和|R)$/i.test(era[1]) ? 2018 : 1988) + (era[2] === '元' ? 1 : Number(era[2])), era[3], era[4]] : /^(\d{4})\s*[年./-]\s*(\d{1,2})\s*[月./-]\s*(\d{1,2})日?$/.exec(t) || /^(\d{4})(\d{2})(\d{2})$/.exec(t) || (([, a, b, y] = []) => y && [0, y, a, b])(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t) || undefined);
  const d = m && `${m[1]}-${String(m[2]).padStart(2, '0')}-${String(m[3]).padStart(2, '0')}`; return d && isDate(d) ? d : null;
}
const readNum = (text) => { const t = flat(text).replace(/[,¥\\円\s]/g, ''); return /^\d+(\.\d+)?$/.test(t) ? Number(t) : null; };
export const readYen = (text) => { const n = readNum(text); return Number.isSafeInteger(n) ? n : null; };
export const same = (a, b) => nameKey(a) === nameKey(b);
const named = (t) => { const k = Object.keys(KINDS).find((n) => [KINDS[n].name, ...KINDS[n].also].some((x) => same(x, t))), old = !k && Object.keys(OLD_KIND).find((n) => OLD_KIND[n].some((x) => same(x, t))); return k ? { kind: KINDS[k].as || k, form: KINDS[k].form } : old ? { kind: old, old: true } : {}; };

// 表に分け、見出しの行を探す
export function table(text, heads) {
  const body = text.replace(/^\uFEFF/, ''), first = body.split('\n', 12).find((l) => l.includes(heads[0]) && l.includes(heads.at(-1))) || '', sep = [',', '\t', ';'].find((s) => first.includes(s)) || ',', all = cells(body, sep);
  const at = all.findIndex((r) => heads.every((n) => r.some((c) => same(c, n)))); if (at < 0) throw new Error(`見出しの行（${heads.join('、')}…）が見つかりません。ひな形を書き出して、その形に入れてください`);
  return { all, at };
}
// 行ごとの内容（v）か、読めない理由（why）を返す。説明と記入例の行は数えるだけ
export function parse(text) {
  const { all, at: top } = table(text, ['種類', '日付', '名前', '金額']);
  const at = Object.fromEntries(COLS.map(([k, l]) => [k, all[top].findIndex((c) => same(c, l) || (OLD_HEAD[l] && same(c, OLD_HEAD[l])))])), rows = []; let skipped = 0;
  all.slice(top + 1).forEach((r, i) => {
    const raw = Object.fromEntries(COLS.map(([k]) => [k, at[k] < 0 ? '' : (r[at[k]] || '').trim()])), line = top + 2 + i;
    if (!Object.values(raw).some(Boolean)) return;
    if (new RegExp(`^(${INFO}|${EXAMPLE})[:：]`).test(raw.kind)) { skipped++; return; }
    rows.push({ line, raw, ...readRow(raw) });
  });
  return { rows, skipped };
}
function readRow(raw) {
  const { kind, form, old } = named(raw.kind), why = [], v = {}; if (!kind) return { why: [raw.kind ? `種類「${raw.kind}」は使えません` : '種類が空です'] };
  const { need, may } = KINDS[kind], uses = (k) => need.includes(k) || may.includes(k), take = (k, f, bad) => { if (!uses(k) || !raw[k]) return; const x = f(raw[k]); if (x === null || x === undefined) why.push(`${LABEL[k]}「${raw[k]}」${bad}`); else v[k] = x; };
  for (const k of need) if (!raw[k]) why.push(`${LABEL[k]}が空です`);
  take('date', (t) => (kind === 'value' ? ((y) => (y ? `${y}-12-31` : ((d) => (d?.endsWith('-12-31') ? d : null))(readDate(t))))(/^(\d{4})(?:年|年末)?$/.exec(flat(t))?.[1]) : readDate(t)), kind === 'value' ? 'を読めません。「2024」のように年を入れてください' : 'を読めません。「2025/4/1」の形で入れてください');
  take('amount', (t) => { const n = readYen(t); return n === null || (!n && kind !== 'value') ? null : n; }, kind === 'value' ? 'を読めません。0以上の整数で入れてください' : 'を読めません。1以上の整数で入れてください');
  take('name', (t) => t.replace(/\s*\n\s*/g, ' '), '');
  if (kind === 'lend') { const f = raw.acct && [...FORMS, OLD_FORM].find((x) => same(x.form, raw.acct) || same(x.name, raw.acct)); if (raw.acct && !f) why.push(`預け方「${raw.acct}」は使えません`); else if (f || form) v.acct = f?.form || form; }
  if (kind === 'back' && form) v.form = form;
  if (kind !== 'lend') take('acct', (t) => (/^(新|旧|つみたて|積立)?nisa(口座)?$/.test(nameKey(t)) ? 'nisa' : /^特定(口座)?$/.test(nameKey(t)) ? 'tokutei' : null), 'は使えません。「NISA」か「特定口座」にしてください');
  take('part', (t) => (same(t, '一部') ? true : same(t, '全部') ? false : null), 'は使えません。「全部」か「一部」にしてください');
  for (const k of ['sold', 'held']) take(k, (t) => readNum(t) || null, 'を読めません。0より大きい数で入れてください');
  take('tax', readYen, 'を読めません。0以上の整数で入れてください');
  for (const k of ['from', 'back']) take(k, readDate, 'を読めません。「2025/4/1」の形で入れてください');
  take('cat', (t) => t.split(/[>＞›]/).map((x) => x.trim()).filter(Boolean), '');
  take('memo', (t) => t.replace(/\r/g, ''), '');
  if (!!v.sold !== !!v.held && !why.length) why.push('一部だけ売ったときは、売った数と持っていた数の両方を入れてください'); else if (v.sold > v.held) why.push('売った数が、持っていた数より多くなっています');
  if (raw.no) v.no = raw.no;
  // 使わない列に入っているもの。取り込みには影響しない
  const extra = COLS.map(([k]) => k).filter((k) => raw[k] && k !== 'kind' && k !== 'no' && !uses(k) && !(k === 'acct' && kind === 'lend') && !(k === 'part' && same(raw[k], '全部')));
  return { kind, v, ...(kind === 'lend' && old && (!v.acct || v.acct === OLD_FORM.form) && { vague: v.acct ? `「${OLD_FORM.form}」` : `「${raw.kind}」` }), ...(why.length && { why }), ...(extra.length && { extra: extra.map((k) => LABEL[k]) }) };
}

// ---------- 今ある記録との照らし合わせ ----------
// ctx: { start, today, rate, assets, moves, txs（どれも { id, … }）, cats: 支出のカテゴリ, pathOf: カテゴリのID → 記録に付けるタグ, catOf: 支出 → カテゴリの名前の並び }
const dueName = (t, ctx) => t.item || t.place || ctx.catOf(t).at(-1) || '支出';
// 今ある記録を、CSVの行と同じ形にする。前からある分（opening）は、結び付ける相手にはするが、書き出さない
function known(ctx) {
  const assets = new Map(ctx.assets.map((a) => [a.id, a])), dues = new Map(ctx.txs.filter((t) => t.due).map((t) => [t.id, t])), fees = new Map(ctx.txs.filter((t) => t.id.startsWith('fee-')).map((t) => [t.id, t.amount])), out = [];
  const add = (id, kind, data, v) => out.push({ id, kind, data, v: { ...v, date: data.date, ...(data.memo && { memo: data.memo }) } });
  for (const a of assets.values()) if (a.type === 'deposit' && !a.opening) add(a.id, 'lend', a, { name: a.name, amount: a.amount, acct: a.form, ...(a.due && { back: a.due }) });
  for (const t of dues.values()) add(t.id, 'due', t, { name: dueName(t, ctx), amount: t.amount, cat: ctx.catOf(t).join(' > ') });
  for (const m of ctx.moves) {
    const a = assets.get(m.assetId), t = dues.get(m.assetId);
    if (a?.type === 'stock' && (['buy', 'sell'].includes(m.type) || (m.type === 'value' && m.date.endsWith('-12-31')))) add(m.id, m.type, m, { name: a.name, acct: a.acct, amount: m.amount, ...(m.type === 'sell' && { tax: m.tax || 0, ...(m.held && { sold: m.sold, held: m.held }) }) });
    else if (a?.type === 'deposit' && m.type === 'back') add(m.id, 'back', m, { name: a.name, form: a.form, amount: m.amount, part: !!m.part, from: a.date });
    else if (t && m.type === 'pay') { const fee = fees.get(`fee-${m.id}`) || 0; add(m.id, 'pay', m, { name: dueName(t, ctx), amount: m.amount + fee, part: !!m.part, from: t.date, ...(m.part && fee && { tax: fee }) }); }
  }
  return out;
}
export const catText = (c) => (Array.isArray(c) ? c.join(' > ') : c || '');
// 行に書いてあって、今の記録と違う列。空の列は「変えない」とみなす。全部・一部だけは、空なら全部
function diff(kind, v, was) {
  const { need, may } = KINDS[kind];
  return [...need, ...may, ...(kind === 'lend' ? ['acct'] : [])].filter((k) => {
    if (k === 'part') return !!v.part !== !!was.part;
    if (k === 'sold' || k === 'held') return (v[k] || 0) !== (was[k] || 0);
    if (v[k] === undefined || (kind === 'pay' && k === 'tax' && !v.part)) return false;
    return k === 'name' ? !same(v.name, was.name) : k === 'cat' ? nameKey(catText(v.cat)) !== nameKey(was.cat) : v[k] !== was[k];
  });
}
// CSVから入れた記録が、そのあと家計簿で直されていないか。入れたときの内容を csv に残しておき、比べる（家計簿で直すと csv は消える）
export const sig = (d) => JSON.stringify(['type', 'assetId', 'date', 'amount', 'name', 'form', 'due', 'part', 'tax', 'sold', 'held', 'item', 'memo', 'tags'].map((k) => d[k] ?? null));
export const signed = (d) => ({ ...d, csv: sig(d) });
const spot = (kind, v) => `${kind}-${v.date}-${nameKey(v.name)}${kind === 'buy' || kind === 'sell' ? `-${v.acct || ''}` : ''}`;

// 行ごとの扱いを決める。st: new 新しく入る / change 変える / same すでにある / check 本人が選ぶまで入れない / bad 入れられない
// picks: 行番号 → 入れるかどうか（本人が選んだもの）
// 種類が書かれていない預け入れ。同じ記録がもうあればその種類に合わせ、なければ本人に選んでもらう
export function askForm(row, ctx, form) {
  if (!row.vague) return row; if (form) return { ...row, v: { ...row.v, acct: form }, asked: form };
  const twin = ctx.assets.find((a) => a.type === 'deposit' && a.date === row.v.date && same(a.name, row.v.name) && (!row.v.acct || a.form === row.v.acct));
  return twin ? { ...row, v: { ...row.v, acct: twin.form } } : { ...row, ask: true, why: [`${row.vague}だけでは種類が分かりません。下で選んでください`] };
}
export function plan(rows, ctx, picks = new Map(), banned = new Map()) {
  const list = known(ctx), byId = new Map(list.map((k) => [k.id, k])), items = rows.map((r) => ({ ...r, st: r.why ? 'bad' : '' })), used = new Set(), fail = (it, ...why) => { it.st = 'bad'; it.why = why; };
  const ok = items.filter((it) => !it.st), change = (it, k, st, note) => { used.add(k.id); Object.assign(it, { st, id: k.id, was: k, diff: diff(it.kind, it.v, k.v), ...(note && { note }) }); if (!it.diff.length) it.st = 'same'; };
  for (const it of ok) if (it.v.date < ctx.start.date) fail(it, `${slash(ctx.start.date)}より前の日付は入れられません`); else if (banned.has(it.line)) fail(it, banned.get(it.line)); else if (it.kind === 'value' && it.v.date > ctx.today) fail(it, 'まだ来ていない年末です');
  // 番号のある行は、その記録を直す
  const nums = new Set(); for (const it of ok) if (!it.st && it.v.no) { const k = byId.get(it.v.no); if (!k || k.kind !== it.kind) fail(it, '番号の記録が見つかりません。新しく入れる行なら、番号を空にしてください'); else if (nums.has(k.id)) fail(it, '同じ番号の行がほかにもあります'); else { nums.add(k.id); change(it, k, 'change'); } }
  const free = () => ok.filter((it) => !it.st), left = (kind) => list.filter((k) => k.kind === kind && !used.has(k.id));
  // まったく同じ内容の記録があれば、それを1件ずつ割り当てる。手で入れた記録も対象
  for (const it of free()) { const k = left(it.kind).find((x) => !diff(it.kind, it.v, x.v).length); if (k) change(it, k, 'same'); }
  const live = new Set([...ctx.assets, ...ctx.moves, ...ctx.txs].map((x) => x.id)), taken = new Set();
  for (const it of free()) {
    const { kind, v } = it, stem = `csv-${spot(kind, v)}-`, day = (x) => x.v.date === v.date && same(x.v.name, v.name) && (!v.acct || kind === 'lend' || x.v.acct === v.acct);
    if (kind === 'value') { const olds = left('value').filter(day); if (olds.length === 1) { change(it, olds[0], 'change'); continue; } if (items.some((o) => o !== it && o.kind === 'value' && o.st === 'new' && day({ v: o.v }))) { fail(it, '同じ年と名前の時価が、ほかの行にもあります'); continue; } it.st = 'new'; continue; }
    const own = left(kind).find((x) => x.id.startsWith(stem));
    if (own) { const clean = own.data.csv === sig(own.data); change(it, own, clean ? 'change' : 'check', clean ? '' : '取り込んだあとに、家計簿で直した記録です。チェックを付けると、CSVの内容に変えます'); if (it.st !== 'same') continue; continue; }
    let n = 1; while (live.has(stem + n) || taken.has(stem + n)) n++; taken.add(stem + n); it.id = stem + n; it.st = 'new';
    const near = left(kind).find(day), spent = kind === 'due' && ctx.txs.find((t) => !t.due && t.date === v.date && t.amount === v.amount);
    if (near) Object.assign(it, { st: 'check', fresh: true, note: `同じ日・同じ名前で、金額などが違う記録（¥${near.v.amount.toLocaleString()}）があります。別のものなら、チェックを付けてください` });
    else if (spent) Object.assign(it, { st: 'check', fresh: true, note: '同じ日・同じ額の支出があります。別のものなら、チェックを付けてください' });
  }
  for (const it of items) if (['new', 'change', 'check'].includes(it.st)) it.on = picks.get(it.line) ?? it.st !== 'check';
  // ---------- 記録を作る。先に買った銘柄・預け入れ・未払いをそろえ、そのあとで日付の順に、売却・引き出し・支払い・時価を結び付ける ----------
  const assets = new Map(ctx.assets.map((a) => [a.id, a])), moves = new Map(ctx.moves.map((m) => [m.id, m])), dues = new Map(ctx.txs.filter((t) => t.due).map((t) => [t.id, t])), out = new Map();
  const ledger = (skip) => ({ start: ctx.start, assets: [...assets.values()], moves: [...moves.values()].filter((m) => m.id !== skip), txs: [...dues.values()], incomes: [] });
  const before = faults(ledger()), going = items.filter((it) => it.on).sort((a, b) => (a.v.date !== b.v.date ? (a.v.date < b.v.date ? -1 : 1) : a.line - b.line)), make = (id, kind, data) => { out.set(id, { id, kind, data }); };
  let at = ctx.now || 0; const base = (it) => { const { id, ...d } = it.was?.data || {}; return { ...d, createdAt: d.createdAt || ++at, date: it.v.date, amount: it.v.amount, ...(it.v.memo !== undefined && it.kind !== 'value' && { memo: it.v.memo }) }; };
  for (const it of going) {
    const { kind, v } = it;
    if (kind === 'buy') {
      let a = [...assets.values()].find((s) => s.type === 'stock' && s.acct === v.acct && same(s.name, v.name));
      if (!a) { a = { id: `csv-stock-${v.acct}-${nameKey(v.name)}`, type: 'stock', name: v.name, acct: v.acct, date: v.date, createdAt: ++at }; assets.set(a.id, a); const { id, ...d } = a; make(id, 'asset', d); it.made = true; }
      const d = signed({ ...base(it), type: 'buy', assetId: a.id }); moves.set(it.id, { id: it.id, ...d }); make(it.id, 'move', d); it.to = a.id;
    } else if (kind === 'lend') {
      const b = base(it), d = signed({ ...b, type: 'deposit', name: v.name, form: v.acct || b.form || FORMS[0].form, due: v.back || b.due || null }); assets.set(it.id, { id: it.id, ...d }); make(it.id, 'asset', d); it.to = it.id;
    } else if (kind === 'due') {
      const { ids, missing } = findPath(ctx.cats, v.cat); if (missing.length) { fail(it, `カテゴリ「${catText(v.cat)}」が家計簿にありません`); continue; }
      const b = base(it), keepCat = it.was && !it.diff.includes('cat'), named = it.was && !it.diff.includes('name');
      const d = signed({ type: 'payment', place: '', excluded: false, memo: '', ...b, ...(!keepCat && { tags: ctx.pathOf(ids.at(-1)) }), ...(!named && { item: v.name }), due: true }); dues.set(it.id, { id: it.id, ...d }); make(it.id, 'tx', d); it.to = it.id;
    }
  }
  const target = (it, pool, word) => {
    const { v } = it, named = pool.filter((a) => same(a.name, v.name)), old = it.was && named.find((a) => a.id === it.was.data.assetId);
    if (!named.length) { fail(it, `「${v.name}」の${word}がありません。名前が同じか確かめてください`); return null; }
    if (it.kind === 'sell' || it.kind === 'value') { const l = named.filter((a) => !v.acct || a.acct === v.acct); if (l.length === 1) return l[0]; if (old && !v.acct) return old; fail(it, l.length ? 'NISAと特定口座の両方にあります。口座を入れてください' : `「${v.name}」は、${ACCT[v.acct]}にはありません`); return null; }
    if (old && !v.from) return old;
    const l = named.filter((a) => (v.from ? a.date === v.from : a.date <= v.date)); if (l.length === 1) return l[0];
    fail(it, l.length ? `「${v.name}」の${word}が${l.length}件あります。どれのことか、もとの日付（${l.slice(0, 3).map((a) => slash(a.date)).join('、')}${l.length > 3 ? ' など' : ''}）を入れてください` : v.from ? `もとの日付が${slash(v.from)}の、「${v.name}」の${word}がありません` : `${slash(v.date)}までに、「${v.name}」の${word}がありません`); return null;
  };
  for (const it of going) {
    const { kind, v } = it; if (it.st === 'bad' || !['sell', 'value', 'back', 'pay'].includes(kind)) continue;
    const pool = kind === 'pay' ? [...dues.values()].map((t) => ({ id: t.id, date: t.date, name: dueName(t, ctx), tags: t.tags })) : [...assets.values()].filter((a) => a.type === (kind === 'back' ? 'deposit' : 'stock') && (kind !== 'back' || !v.form || a.form === v.form)), a = target(it, pool, { sell: '買った記録', value: '買った記録', back: v.form ? kindName('lend', v.form) : '預け入れ', pay: '未払い' }[kind]); if (!a) continue;
    if (kind === 'value') it.id = M.valueId(a.id, v.date.slice(0, 4));
    const now = M.run(ledger(it.id), v.date).items.get(a.id), b = base(it), yen = (n) => `¥${n.toLocaleString()}`; let d;
    if (kind === 'value') {
      if (!M.heldAt(ledger(it.id), Number(v.date.slice(0, 4))).some((x) => x.id === a.id)) { fail(it, `${v.date.slice(0, 4)}年末には、「${v.name}」を持っていません`); continue; }
      const { per, unit, qty, ...rest } = b; d = signed({ ...rest, type: 'value', assetId: a.id, rate: rest.rate ?? ctx.rate, createdAt: Date.parse(`${Number(v.date.slice(0, 4)) + 1}-01-02T00:00:00Z`) });
    } else if (kind === 'sell') {
      if (!(now?.cost > 0 || now?.book > 0)) { fail(it, `${slash(v.date)}には、「${v.name}」が残っていません`); continue; }
      const { held, sold, ...rest } = b, cost = now.cost * (v.held ? v.sold / v.held : 1);
      d = signed({ ...rest, type: 'sell', assetId: a.id, tax: v.tax ?? it.was?.data.tax ?? M.taxOn(a.acct, v.amount - cost, ctx.rate), ...(v.held && { held: v.held, sold: v.sold }) });
      if (d.tax > v.amount) { fail(it, '税金が、売った額より多くなっています'); continue; }
    } else {
      const rest = now?.left || 0; if (!rest) { fail(it, `${slash(v.date)}には、「${v.name}」の残りがありません`); continue; }
      const { part, ...o } = b, fee = kind === 'pay' ? (v.part ? v.tax ?? it.was?.v.tax ?? 0 : v.amount - rest) : 0, off = v.amount - fee;
      if (fee < 0) { fail(it, `まだ払っていない額（${yen(rest)}）より少ない額です。一部だけ払ったのなら、「全部・一部」に「一部」と入れてください`); continue; }
      if (off <= 0) { fail(it, '手数料が、払った額以上になっています'); continue; }
      if (v.part && off > rest) { fail(it, `残り（${yen(rest)}）より多い額です`); continue; }
      d = signed({ ...o, type: kind, assetId: a.id, amount: off, ...(v.part && { part: true }) });
      const fid = `fee-${it.id}`, old = ctx.txs.find((t) => t.id === fid);
      if (fee || old) { const { id, ...f } = old || { type: 'payment', place: '', item: '手数料・加算額', memo: a.name, excluded: false, createdAt: d.createdAt }; make(fid, 'tx', { ...f, tags: a.tags, amount: fee || f.amount, date: v.date }); if (!fee) out.get(fid).deleted = true; }
      it.fee = fee;
      if (kind === 'back' && !v.part) it.gain = v.amount - rest;
    }
    it.to = a.id; it.target = a; moves.set(it.id, { id: it.id, ...d }); make(it.id, 'move', d);
  }
  // 入れると、前からある記録や後の日付の記録とつじつまが合わなくなるもの（先に全部引き出したことになる、など）は入れない
  const bad = [...faults(ledger())].filter((id) => !before.has(id)), hit = new Set(bad.map((id) => moves.get(id)?.assetId)), blame = going.filter((it) => it.st !== 'bad' && !banned.has(it.line) && hit.has(it.to));
  if (blame.length) return plan(rows, ctx, picks, new Map([...banned, ...blame.map((it) => [it.line, `「${it.v.name}」の、ほかの日の記録と合わなくなります。日付と金額を確かめてください`])]));
  // 入れられなくなった行が作った記録は外す
  for (const it of items) if (it.st === 'bad') { it.on = false; if (it.id && it.kind) { out.delete(it.id); out.delete(`fee-${it.id}`); } }
  return { items, list: [...out.values()] };
}
// 残りがないのに引き出した、残りより多く払った、持っていないのに売った、などの記録
function faults(l) {
  const log = new Map(M.run(l, FAR).log.map((e) => [e.r.id, e])), out = new Set();
  for (const m of l.moves) {
    const e = log.get(m.id); if (!['back', 'pay', 'sell', 'value'].includes(m.type) || m.date < l.start.date) continue;
    if (!e || (m.type === 'back' && (m.part ? e.interest > 0 : e.interest === m.amount)) || (m.type === 'pay' && e.gain < 0) || (m.type === 'sell' && !e.book && m.amount)) out.add(m.id);
  }
  return out;
}
