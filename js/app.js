import * as L from './lib.js';
import * as S from './store.js';
import { h, raw } from './html.js';
import { donut, columns } from './charts.js';
import { wealth } from './wealth.js';
import { csvView } from './csvview.js';

const $ = (s, r = document) => r.querySelector(s);
const main = $('#main'), nav = $('#nav'), sheet = $('#sheet');
const touch = matchMedia('(pointer:coarse)').matches;
const { yen, today } = L;
// 年の最初の月。暦年は1月、年度は4月
const firstMonth = () => (S.setting('yearType', 'calendar') === 'fiscal' ? 4 : 1);
const yearName = (y) => `${y}年${firstMonth() === 1 ? '' : '度'}`;
const curPeriod = () => L.periodOf(today());
const ui = { refund: '', mark: '', trendMark: '',
  period: null, year: null, hist: 'list', from: '', to: '', q: '', only: 'tx', sort: 'new', cat: '', day: null,
  an: 'cat', span: 'month', trend: 'month', trendCat: '', anCat: null, anGenre: null, anMark: null, limit: 300,
  tidy: { step: 'list', q: '', max: 100, copied: new Set(), view: null, paste: '', plan: null, off: new Set(), pmax: 200, undo: null },
};

// ---------- アイコン ----------
const P = {
  home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z', list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01', plus: 'M12 5v14M5 12h14',
  chart: 'M11 4.5a8 8 0 1 0 8.5 8.5H11zM15 3.5a7 7 0 0 1 5.5 5.5H15z', flow: 'M8 20V5M4 9l4-4 4 4M16 4v15M12.5 15l3.5 4 3.5-4', gear: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4',
  bank: 'M4 10l8-5 8 5M5 10v8M10 10v8M14 10v8M19 10v8M3.5 19.5h17', left: 'M15 5l-7 7 7 7', right: 'M9 5l7 7-7 7', swap: 'M5 9h13l-4-4M19 15H6l4 4', repeat: 'M4 11a7 7 0 0 1 12-4l3 3M19 5v5h-5M20 13a7 7 0 0 1-12 4l-3-3M5 19v-5h5',
  tag: 'M4 4h8l8 8-8 8-8-8zM8 8h.01', phone: 'M7 3h10v18H7zM11 18h2', save: 'M4 12a8 8 0 1 0 3-6.2L4 8M4 3v5h5', cal: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
};
const icon = (n) => h`<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${P[n]}"/></svg>`;
const color = (c) => `var(--c${c?.color ?? 0})`;
const catIcon = (c) => h`<span class="ico" style="--c:${color(c)}">${c?.icon || '❔'}</span>`;

// ---------- 共通 ----------
let toastT;
function toast(msg, action) {
  const t = $('#toast');
  t.innerHTML = h`<span>${msg}</span>${action && h`<button data-a="toast-act">${action.label}</button>`}`;
  toast.fn = action?.fn;
  // 開いている入力画面より手前に出す
  if (t.showPopover) { if (t.matches(':popover-open')) t.hidePopover(); t.showPopover(); }
  t.classList.add('on');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), action ? 6000 : 3000);
}
const mlabel = (ym) => { const [y, m] = ym.split('-'); return `${y}年${Number(m)}月`; };
const dlabel = (d) => `${Number(d.slice(5, 7))}月${Number(d.slice(8))}日（${'日月火水木金土'[L.weekday(d)]}）`;
const fulldate = (d) => `${d.slice(0, 4) !== today().slice(0, 4) ? `${d.slice(0, 4)}年` : ''}${dlabel(d)}`; // 今年以外は年も付ける
const dateText = (d, how) => (how === 'year' ? `${d.slice(0, 4)}年${dlabel(d)}` : fulldate(d)); // いろいろな年が混ざる一覧では、今年にも年を付ける
const when = (ms) => (ms ? new Date(ms).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'まだありません');
const head = (title, back) => h`<div class="head"><div class="left">${back && h`<a class="back" href="#/${back}" aria-label="戻る">${icon('left')}</a>`}<h1>${title}</h1></div><div class="right">${syncPill()}${!back && title !== '設定' ? h`<a class="gear" href="#/settings" aria-label="設定">${icon('gear')}</a>` : ''}</div></div>${banner()}`;
const FREQ = { daily: '毎日', weekly: '毎週', monthly: '毎月' };
const exportDue = () => !S.isMac && S.autoDue();
const EXPORT_NOTE = 'まだ保存していない変更があります。「AirDrop」か「“ファイル”に保存」（保存先は「このiPhone内」）を選んでください。';
function banner() {
  return h`<div id="banner">${!S.installed && !S.isMac ? h`<p class="note warn"><b>先にホーム画面へ追加してください。</b>共有ボタンから「ホーム画面に追加」を選び、そのアイコンから開いて記録を始めます。Safariで付けた記録は、アイコンの画面には出ません。</p>` : ''}${exportDue() && route() !== 'home' ? h`<div class="note ask"><span><b>${FREQ[S.freq()]}の書き出しの時期です。</b>${EXPORT_NOTE}</span><button class="btn pri sm" data-a="send">書き出す</button></div>` : ''}</div>`;
}
function syncPill() {
  const n = S.dirtyCount();
  return n ? h`<button class="sync ${S.isMac ? 'save' : 'pending'}" data-a="changes">未保存の変更あり</button>` : h`<button class="sync" data-a="go" data-v="transfer">${S.savedAt() ? '保存済み' : '未保存なし'}</button>`;
}
const periodNav = () => h`<div class="period"><button data-a="period" data-n="-1" aria-label="前の月">${icon('left')}</button><button class="lab" data-a="when" data-v="month" aria-label="${mlabel(ui.period)}。月を選ぶ">${mlabel(ui.period)}<i>▾</i></button><button data-a="period" data-n="1" aria-label="次の月">${icon('right')}</button></div>`;
const yearNav = () => h`<div class="period"><button data-a="year" data-n="-1" aria-label="前の年">${icon('left')}</button><button class="lab" data-a="when" data-v="year" aria-label="${yearName(ui.year)}。年を選ぶ">${yearName(ui.year)}<i>▾</i>${firstMonth() === 1 ? '' : h`<small>${ui.year}年4月〜${ui.year + 1}年3月</small>`}</button><button data-a="year" data-n="1" aria-label="次の年">${icon('right')}</button></div>`;
const seg = (key, cur, opts) => h`<div class="seg" role="group">${opts.map(([v, l]) => h`<button data-a="set" data-k="${key}" data-v="${v}" aria-pressed="${String(cur === v)}">${l}</button>`)}</div>`;

const groupName = (id) => S.groups().find((g) => g.id === id)?.name || '';
// 立替払いの印。以前の「立替払い」と同じ refund: 'wait' のまま使うので、記録の書き換えはいらない
const REFUND = { wait: '立替払い' };
const FORMS = [...L.FORMS, L.OLD_FORM];
// 履歴の絞り込みに使う、実支出・実収入のほかの区分。入力の区分と同じ分け方にする
const SPLITS = { tx: { pay: L.PAY, repay: '借金返済', ...REFUND, ...Object.fromEntries(FORMS.map((f) => [f.out, f.outName])), buy: '株式購入' }, income: { borrow: '借入', ...Object.fromEntries(FORMS.map((f) => [f.back, f.backName])), sell: '株式売却' } }, PAID = { due: L.PAID.due }, splitName = (v) => SPLITS.tx[v] || PAID[v] || SPLITS.income[v];
// 絞り込みの選択肢。前の「そのほか」は、その記録があるときだけ出し、件数を添える
const splitList = (side) => Object.entries(SPLITS[side]).map(([v, l]) => { const n = v.startsWith('old') ? W.entries().filter((e) => e.split === v).length : -1; return [v, n < 0 ? l : `${l}（${n}件）`, n]; }).filter(([, , n]) => n);
// 見方は2つ。どの画面でも同じものを使う
//   現金収支（cash）: 預金・現金が動いた分。返済、預け入れなども支出に数え、未払いは数えない
//   実収支（net）: 実収入と実支出。未払いも数え、返済などは数えない
// 立替払いは、あとで同じ額が戻るものとみなし、実収支には数えない。現金収支に数えるかは設定（lentCash）で選ぶ。初めは数えない
const cashView = () => (ui.basis || 'cash') === 'cash';
const lentIn = () => cashView() && S.setting('lentCash') === true;
const counts = (t) => (t.inc ? true : t.entry ? cashView() && t.side === 'tx' : !t.excluded && (t.refund ? lentIn() : cashView() ? !t.due : !t.flow));
const counted = (tx) => tx.filter(counts).map((t) => (t.entry ? { ...t, excluded: false } : t));
const spent = (tx) => L.spent(counted(tx)), groupSum = (tx, key) => L.groupSum(counted(tx), key);
const inName = () => (cashView() ? '収入' : '実収入'), outName = () => (cashView() ? '支出' : '実支出');
// 現金収支で、実支出のカテゴリと並べて出すもの
const FLOWS = Object.fromEntries([['x-lent', '立替払い', '🏢', 3], ['x-repay', '借金返済', '💳', 4], ...FORMS.map((f) => [`x-${f.out}`, f.outName, f.icon, f.color]), ['x-pay', L.PAY, '⏳', 5], ['x-flow', '実支出に入れない記録', '🔁', 0], ['y-borrow', '借入', '💳', 4], ...FORMS.map((f) => [`y-${f.back}`, f.backName, f.icon, f.color]), ['y-flow', '実収入に入れない記録', '🔁', 0]].map(([id, name, icon, color]) => [id, { id, name, icon, color, genres: [], kids: [] }]));
const flowId = (t) => (t.refund ? 'x-lent' : t.entry ? `x-${t.split}` : 'x-flow');
const catOf = (id) => S.catMap().get(id) || FLOWS[id];
// カテゴリごとの集計に使う支出。現金収支では、返済などを、カテゴリとは別のものとして足す
const flows = (tx, r) => { if (!cashView()) return tx; const es = W.entries().filter((e) => e.side === 'tx'); return [...tx.map((t) => ((t.refund ? lentIn() : t.flow) ? { ...t, orig: t, categoryId: flowId(t), genreId: null, subId: null } : t)), ...(r ? L.inRange(es, r) : es).map((e) => ({ ...e, orig: e, categoryId: flowId(e), genreId: null, subId: null, marks: [] }))]; };
// 分析に使う収入。引き出しは、利息の分だけを実収入のカテゴリに入れる。現金収支では、借入なども別に足す
const giftPick = () => ui.an === 'trend' && !!ui.trendCat && !!S.node(ui.trendCat)?.path.includes(S.giftNode()?.id);
const earnings = () => W.entries().flatMap((e) => {
  const one = (o) => ({ ...e, genreId: null, subId: null, marks: [], place: e.payer || (e.entry === 'income' ? '' : W.entryName(e)), ...o, orig: e, entry: null, inc: true, excluded: false }), cash = cashView();
  if (e.gift && !giftPick()) return []; // 設定で含めない仕送り。推移でそのカテゴリを選んだときだけ出す
  if (e.entry === 'income') return !e.flow || e.gift ? [one({ categoryId: e.categoryId, genreId: e.genreId, subId: e.subId })] : cash ? [one({ categoryId: 'y-flow' })] : [];
  if (e.side !== 'income') return [];
  if (e.moved === undefined) return cash ? [one({ categoryId: 'y-borrow' })] : [];
  return [...(e.amount !== e.moved ? [one({ ...S.interestIn(), amount: e.amount - e.moved })] : []), ...(cash ? [one({ categoryId: `y-${e.split}`, amount: e.moved })] : [])];
});
// 収入を支払元と名目で絞り込む。選んだ値は「=」の後ろに持ち、「=」だけなら記入のない収入を指す
const fits = (v, f) => !f || (v || '') === f.slice(1), incFit = (t, payer, about) => fits(t.payer, payer) && fits(t.about, about);
const BLANK = { payer: '支払元の記入なし', about: '名目なし' };
function incFilters(payer, about) {
  const all = S.incomes(); if (!all.length) return '';
  const sel = (key, name, list, k) => { const by = L.groupSum(list, (t) => t[k] || '').map((g) => [g.key, g.count]).sort((a, b) => !a[0] - !b[0] || b[1] - a[1]); if (ui[key] && !by.some(([v]) => `=${v}` === ui[key])) by.push([ui[key].slice(1), 0]); return h`<select data-i="inc" data-key="${key}" aria-label="${name}で絞り込む">${option('', `${name}: 指定なし`, ui[key] || '')}${by.map(([v, n]) => option(`=${v}`, `${v || BLANK[k]}（${n}件）`, ui[key] || ''))}</select>`; };
  return h`${sel(payer, '支払元', all, 'payer')}${sel(about, '名目', all.filter((t) => fits(t.payer, ui[payer])), 'about')}`;
}
// 分析の画面で、支出と収入のどちらを見ているか
const isIn = () => ui.side === 'in', sideName = () => (isIn() ? inName() : outName()), sideCats = () => (isIn() ? S.earns() : S.categories());
const sideAll = () => (isIn() ? earnings().filter((t) => !(ui.anPayer || ui.anAbout) || (t.orig.entry === 'income' && incFit(t, ui.anPayer, ui.anAbout))) : S.txs()), sideFlows = (tx, r) => (isIn() ? tx : flows(tx, r));
// 見方の切り替え。いまどちらで見ているかが、いつも分かるように、どの画面でも上に出す
const viewSeg = () => h`<div class="seg view-seg" role="group" aria-label="見方">${[['cash', '現金収支'], ['net', '実収支']].map(([v, l]) => h`<button data-a="basis" data-v="${v}" aria-pressed="${String((ui.basis || 'cash') === v)}">${l}</button>`)}</div>`;

// 履歴と「最近の記録」の合計。見方の切り替えに関係なく、実支出と実収入を出す
const isReal = (t) => !t.entry && !t.excluded && !t.refund && !t.flow;
const realOut = (list) => list.reduce((n, t) => (isReal(t) ? n + t.amount : n), 0), realIn = (list) => list.reduce((n, e) => (!e.entry ? n : e.entry === 'income' ? n + (e.flow ? 0 : e.amount) : e.moved === undefined ? n : n + e.amount - e.moved), 0);
const inOut = (list) => { const i = realIn(list), o = realOut(list); return h`${i ? h`<span class="amt plus">${L.signed(i)}</span>` : ''}${i && o ? '　' : ''}${o ? L.signed(-o) : ''}`; };
// 支出の金額。払った分は「−」、還付や値引きのようなマイナスの支出は「+」にして、支出のマイナスだと添える
const outText = (t) => h`${L.signed(-t.amount)}${t.amount < 0 ? h`<small>支出のマイナス</small>` : ''}`;
// date は、日付の見出しがない一覧で日付も出すとき true
function txRow(t, date) {
  const c = S.catMap().get(t.categoryId), g = S.node(t.genreId), u = S.node(t.subId);
  const title = c?.name || '未分類';
  return h`<button class="row ${t.excluded ? 'dim' : ''}" data-a="edit" data-id="${t.id}">${catIcon(c)}<span class="mid"><span class="t">${title}${g && ` › ${g.name}`}${u && ` › ${u.name}`}</span><span class="s">${[date && dateText(t.date, date), t.place, t.item, t.memo].filter(Boolean).join('・')}</span>${t.marks.length ? h`<span class="s tags">${L.markLabels(S.groups())(t.marks).map((x) => `#${x}`).join(' ')}</span>` : ''}</span><span class="amt num">${outText(t)}${t.excluded ? h`<small>集計外</small>` : ''}${t.refund ? h`<small class="refund ${t.refund}">${REFUND[t.refund]}</small>` : ''}${t.flow ? h`<small>実支出に入れない</small>` : ''}${t.due ? h`<small>${W.dueText(t)}</small>` : ''}</span></button>`;
}
const anyRow = (t, date) => (t.entry ? W.entryRow(t, date) : txRow(t, date));
// 支出とそれ以外の記録を、日付の新しい順に合わせる（どちらも並べ替え済み）
const mix = (a, b) => { const out = []; let i = 0, j = 0; const first = (p, q) => p.date > q.date || (p.date === q.date && (p.createdAt || 0) >= (q.createdAt || 0)); while (i < a.length || j < b.length) out.push(j >= b.length || (i < a.length && first(a[i], b[j])) ? a[i++] : b[j++]); return out; };
// 新しい順に8件。最後の日は、途中で切らずにその日の分をすべて出す
function latest(end) {
  const upTo = (l) => l.filter((t) => t.date <= end), txs = upTo(S.txs()), es = upTo(W.entries()), from = mix(txs.slice(0, 8), es.slice(0, 8)).slice(0, 8).at(-1)?.date;
  return from ? mix(txs.filter((t) => t.date >= from), es.filter((t) => t.date >= from)) : [];
}
const byDay = (list) => { const days = new Map(); for (const t of list) { if (!days.has(t.date)) days.set(t.date, []); days.get(t.date).push(t); } return [...days]; };
const txGroups = (list) => byDay(list).map(([d, ts]) => h`<div class="day"><span>${fulldate(d)}</span><span class="sub num">${inOut(ts)}</span></div><div class="card"><div class="rows">${ts.map((t) => anyRow(t))}</div></div>`);

let fuelDone = null;
const notice = (ic, title, text, buttons) => h`<div class="row notice"><span class="ico plain">${ic}</span><span class="mid"><span class="t">${title}</span>${text && h`<span class="s">${text}</span>`}</span><span class="acts">${buttons}</span></div>`;
const nbtn = (label, a, cls = '', attrs = '') => h`<button class="btn sm ${cls}" data-a="${a}" ${attrs}>${label}</button>`;
const UNDO_NOTE = '「元に戻す」は、この画面を開いている間だけ使えます。1件ずつなら、記録の編集画面でいつでも変えられます。';
// これまでの出張の記録を1件ずつ確かめる案内。すべて決めたら出さない
function tripNotice() {
  const n = S.tripTargets().length;
  return n ? notice('💼', `出張の記録を1件ずつ確かめる（残り${n.toLocaleString()}件）`, '「立替払い」にするか「実支出」のままにするかを選びます。途中でやめても、続きから始められます。', nbtn('確かめる', 'trip', 'pri')) : '';
}
// これまでのガソリンの記録を、集計タグを見て小カテゴリの「車」と「バイク」に分ける。決められない記録は1件ずつ選ぶ
function fuelNotice() {
  if (fuelDone) return notice('⛽', `ガソリンの記録${fuelDone.count.toLocaleString()}件を分けました`, UNDO_NOTE, h`${nbtn('元に戻す', 'fuel-undo')}${nbtn('閉じる', 'fuel-ok', 'pri')}`);
  const f = S.fuelTargets(); if (!f) return '';
  const sure = f.car.length + f.bike.length;
  return notice('⛽', sure ? 'これまでのガソリンの記録を、車とバイクに分ける' : '車かバイクか決まっていないガソリンの記録', `${sure ? `集計タグから分けられるのは${sure.toLocaleString()}件です。` : ''}${f.rest.length ? `${sure ? 'このほかに、' : ''}タグでは決められない記録が${f.rest.length.toLocaleString()}件あります。` : ''}`,
    h`${sure ? '' : nbtn('このままにする', 'fuel-leave')}${nbtn(sure ? '確認する' : '選ぶ', 'fuel', 'pri')}`);
}
// まだ入力していない毎月の支出。入力するか「なし」にするまで残す
function pendingNotices() {
  const list = S.pending(), tx = list.length ? S.txs() : [];
  return list.map((r) => {
    const last = tx.find((t) => t.id.startsWith(L.entryId(r.id, ''))), near = tx.find((t) => t.date.startsWith(r.ym) && t.categoryId === r.categoryId && t.genreId === r.genreId && t.subId === r.subId && (!r.place || t.place === r.place) && (!r.item || t.item === r.item) && !/^(rem|rec)-/.test(t.id));
    return h`<div class="row notice">${catIcon(S.catMap().get(r.categoryId))}<span class="mid"><span class="t">${r.name}</span><span class="s">${r.ym.slice(0, 4) === today().slice(0, 4) ? '' : `${r.ym.slice(0, 4)}年`}${Number(r.ym.slice(5))}月分（${Number(r.date.slice(8))}日）${last ? `　前回 ${yen(last.amount)}` : ''}</span>${near && h`<span class="s near">似た記録があります: ${Number(near.date.slice(5, 7))}月${Number(near.date.slice(8))}日 ${yen(near.amount)}</span>`}</span><span class="acts"><button class="btn sm" data-a="rem-skip" data-id="${r.id}" data-ym="${r.ym}" aria-label="${r.name}の${Number(r.ym.slice(5))}月分を${near ? '入力済みにする' : 'なしにする'}">${near ? '入力済み' : 'なし'}</button><button class="btn sm pri" data-a="rem-fill" data-id="${r.id}" data-ym="${r.ym}">入力</button></span></div>`;
  });
}
// ホームの「お知らせ」。入力や確認を促すものは、すべてここに並べる
function notices() {
  const other = S.isMac ? 'iPhone' : 'Mac', monthly = pendingNotices();
  const list = [
    exportDue() && notice('📤', `${FREQ[S.freq()]}の書き出しの時期です`, EXPORT_NOTE, nbtn('書き出す', 'send', 'pri')),
    ...monthly, ...W.notices(notice, nbtn),
    S.isOldSet() && notice('🏷️', 'カテゴリが以前の構成です', `${other}が新しい構成になっていれば、${other}の家計簿で作ったファイルを読み込むと、この${S.isMac ? 'Mac' : 'iPhone'}もカテゴリと記録がそろいます。`, nbtn('読み込む画面へ', 'go', 'pri', h`data-v="transfer"`)),
    tripNotice(), fuelNotice(),
  ].filter(Boolean);
  return h`<section id="notices" class="card ${list.length ? 'due' : 'calm'}"><header><h2>お知らせ${list.length ? h`<b class="count num">${list.length}</b>` : ''}</h2>${monthly.length ? h`<a href="#/recurring">毎月の項目を編集</a>` : ''}</header>${list.length ? h`<div class="rows">${list}</div>` : h`<p class="sub">今はありません。</p>`}</section>`;
}
// ---------- 画面 ----------
const views = {
  home() {
    // ホームはいつも今月を表示する。月を選ぶのは履歴と分析
    const now = curPeriod(), range = L.periodRange(now), recent = latest(range.end), tx = flows(L.inRange(S.txs(), range), range), s = spent(tx);
    const cats = groupSum(tx, (t) => t.categoryId);
    return h`${head('ホーム')}${notices()}${viewSeg()}<div class="grid2"><div>
      ${W.hero(mlabel(now), W.result(range), range)}
      <section class="card"><header><h2>${Number(now.slice(5))}月の${outName()}</h2><button class="link" data-a="home-go" data-v="analysis">分析</button></header>${cats.length ? h`${catDonut(cats, outName(), s)}<div class="legend-rows">${legendRows(cats)}</div>` : h`<p class="sub">今月の${outName()}はまだありません。</p>`}</section>
      </div><div>${W.worthCard()}${W.planCard()}
      <section class="card"><header><h2>最近の記録</h2><button class="link" data-a="home-go" data-v="history">履歴</button></header>${recent.length ? h`${byDay(recent).map(([d, ts]) => h`<div class="day in"><span>${fulldate(d)}</span><span class="sub num">${inOut(ts)}</span></div><div class="rows">${ts.map((t) => anyRow(t))}</div>`)}` : h`<div class="empty"><p>まだ記録がありません。</p><p style="margin-top:12px"><button class="btn pri" data-a="add">最初の記録を入力する</button></p></div>`}</section>
      </div></div>`;
  },
  history() {
    const opt = (v, l, cur) => h`<option value="${v}" ${v === cur && 'selected'}>${l}</option>`, side = ui.only;
    // 先に支出か収入を選び、その下に、選んだほうのカテゴリと絞り込みだけを出す
    return h`${head('履歴')}${seg('hist', ui.hist, [['list', '月ごと'], ['year', '年ごと'], ['all', '全期間'], ['cal', 'カレンダー']])}
      <div class="filters"><div class="search"><input type="search" data-i="q" value="${ui.q}" placeholder="${findHint()}" aria-label="検索"></div></div>
      ${seg('only', side, [['tx', '支出'], ['income', '収入']])}
      ${h`<div class="filters">${catFilters('cat', 'mark')}
      <select data-i="refund" aria-label="区分${side === 'tx' ? 'と支払い状況' : ''}で絞り込む">${opt('', '区分: 指定なし', ui.refund)}${side === 'tx' ? h`<optgroup label="区分">${splitList('tx').map(([v, l]) => opt(v, l, ui.refund))}</optgroup><optgroup label="支払い状況（実支出）">${Object.entries(PAID).map(([v, l]) => opt(v, l, ui.refund))}</optgroup>` : splitList(side).map(([v, l]) => opt(v, l, ui.refund))}</select>
      ${side === 'tx' ? '' : incFilters('payer', 'about')}</div>`}
      ${ui.hist === 'all' ? h`<div class="dates"><label>開始日<input type="date" data-i="from" value="${ui.from}"></label><label>終了日<input type="date" data-i="to" value="${ui.to}"></label></div>` : ''}
      <div id="hist">${histBody()}</div>`;
  },
  analysis() {
    if (ui.an === (isIn() ? 'mark' : 'about')) ui.an = 'cat';
    const tabs = h`<div class="seg" role="group" aria-label="分析するもの">${[['out', '支出'], ['in', '収入'], ['pl', '収支'], ['asset', '資産']].map(([v, l]) => h`<button data-a="side" data-v="${v}" aria-pressed="${String((ui.side || 'out') === v)}">${l}</button>`)}</div>${W.trends[ui.side] ? '' : seg('an', ui.an, [['cat', 'カテゴリ'], ['trend', '推移'], ['year', '年間表'], ['by', isIn() ? '支払元' : 'お店'], isIn() ? ['about', '名目'] : ['mark', 'タグ']])}`;
    // 上の2段（見方、分析するもの）は、何を選んでも同じ位置に出す
    return h`${head('分析')}${viewSeg()}${tabs}${W.trends[ui.side] ? W.trends[ui.side]() : h`${isIn() ? h`<div class="filters two in">${incFilters('anPayer', 'anAbout')}</div>` : ''}${analysis[ui.an]()}${isIn() && !giftPick() ? W.giftSum(ui.an === 'year' ? L.yearRange(ui.year, firstMonth()) : ui.an !== 'trend' ? spanRange() : ui.trend === 'year' ? null : { start: L.periodRange(months12()[0]).start, end: L.periodRange(ui.period).end }) : ''}`}`;
  },
  recurring() {
    const rs = S.recurring(), ms = S.reminders(), due = new Set(S.pending().map((r) => r.id)), place = (r) => { const n = S.node(r.subId || r.genreId || r.categoryId); return n ? n.path.map((x) => S.node(x).name).join(' › ') : '未分類'; };
    return h`${head('繰り返し', 'settings')}
      <section class="card"><header><h2>自動で記録する</h2><button class="btn sm" data-a="rec-new">追加</button></header><p class="sub">家賃や定額サービスなど、金額が決まっているもの。その日が来ると、自動で記録します。</p>${rs.length ? h`<div class="rows">${rs.map((r) => { const c = S.catMap().get(r.categoryId); return h`<button class="row ${r.active ? '' : 'dim'}" data-a="rec-edit" data-id="${r.id}">${catIcon(c)}<span class="mid"><span class="t">${r.item || r.place || c?.name || '未分類'}</span><span class="s">${freqLabel(r)}${r.active ? '' : '（停止中）'}</span></span><span class="amt num">${yen(r.amount)}</span></button>`; })}</div>` : ''}</section>
      <section class="card"><header><h2>入力を知らせる</h2><button class="btn sm" data-a="rem-new">追加</button></header><p class="sub">電気料金や携帯電話料金など、金額が毎月変わるもの。その日が来ると、入力するまでホームに表示します。自動では記録しません。家計簿を閉じている間の通知はできません。</p>${ms.length ? h`<div class="rows">${ms.map((r) => h`<button class="row ${r.active ? '' : 'dim'}" data-a="rem-edit" data-id="${r.id}">${catIcon(S.catMap().get(r.categoryId))}<span class="mid"><span class="t">${r.name}</span><span class="s">${place(r)}</span></span><span class="amt"><small>毎月${Number(r.day) === 31 ? '末日' : `${r.day}日`}</small>${!r.active ? h`<small>停止中</small>` : due.has(r.id) ? h`<small class="refund">未入力あり</small>` : ''}</span></button>`)}</div>` : ''}</section>`;
  },
  categories() {
    const earn = ui.catSide === 'earn', cats = earn ? S.earns() : S.categories();
    return h`${head('カテゴリ', 'settings')}${seg('catSide', ui.catSide || '', [['', '支出'], ['earn', '収入']])}<p class="note">大カテゴリを押すと、名前・アイコン・色・並び順と、中カテゴリ・小カテゴリを編集できます。名前や色を変えると、これまでの記録の表示にも反映されます。</p><section class="card"><header><h2>${earn ? '収入' : '支出'}の大カテゴリ</h2><button class="btn sm" data-a="cat-new">追加</button></header><div class="rows">${cats.map((c) => h`<button class="row ${c.hidden ? 'dim' : ''}" data-a="cat-edit" data-id="${c.id}">${catIcon(c)}<span class="mid"><span class="t">${c.name}${c.hidden ? '（非表示）' : ''}</span><span class="s">${(c.genres || []).map((g) => g.name).join('・') || '中カテゴリなし'}</span></span></button>`)}</div></section>`;
  },
  settings() {
    const item = (href, ic, t, s) => h`<a class="row" href="#/${href}"><span class="ico svg">${icon(ic)}</span><span class="mid"><span class="t">${t}</span><span class="s">${s}</span></span></a>`;
    return h`${head('設定')}<section class="card"><div class="rows">
      ${item('recurring', 'repeat', '繰り返し', '家賃などの自動記録と、毎月の入力のリマインド')}${item('categories', 'tag', 'カテゴリ', '支出と収入の、大・中・小カテゴリの編集')}${item('marks', 'tag', '集計タグ', 'カテゴリとは別に、横断して集計する')}</div></section>
      <section class="card"><div class="rows"><label class="row"><span class="ico svg">${icon('cal')}</span><span class="mid"><span class="t">年の区切り</span><span class="s">分析の年の範囲</span></span><select class="inp" style="width:auto" data-i="yearType">${[['calendar', '暦年（1月〜12月）'], ['fiscal', '年度（4月〜翌3月）']].map(([v, l]) => h`<option value="${v}" ${(firstMonth() === 4) === (v === 'fiscal') && 'selected'}>${l}</option>`)}</select></label></div></section>
      <section class="card"><h2>立替払いの数え方</h2><p class="sub" style="margin:6px 0 12px">立替払いを「現金収支」と「預金・現金」に含めるかどうかを選びます。「実収支」には、どちらでも含めません。</p><div class="seg" role="group" aria-label="立替払いの数え方" style="margin-bottom:10px">${[['', '含めない'], ['1', '含める']].map(([v, l]) => h`<button data-a="lent-cash" data-v="${v}" aria-pressed="${String((S.setting('lentCash') === true) === !!v)}">${l}</button>`)}</div><p class="sub">${S.setting('lentCash') === true ? '立替払いも支出として合計やグラフに出し、預金・現金から引きます。戻った分は記録しないので、預金・現金は、立替払いの分だけ実際より少なくなっていきます。' : '同じ額があとで戻るものとみなし、合計は別に出します。'}記録は変わらないので、いつでも切り替えられます。</p></section>
      <section class="card"><h2>${S.giftNode()?.name || '仕送り'}を含める</h2><p class="sub" style="margin:6px 0 12px">仕送りを、収入と収支だけでなく、預金・現金と純資産にも含めるかどうかを選びます。</p><div class="seg" role="group" aria-label="仕送りを含める" style="margin-bottom:10px">${[['', '含める'], ['1', '含めない']].map(([v, l]) => h`<button data-a="gift-out" data-v="${v}" aria-pressed="${String(S.giftOut() === !!v)}">${l}</button>`)}</div><p class="sub">${S.giftOut() ? '仕送りは、最初からなかったものとして計算します。預金・現金と純資産は、これまでの仕送りの合計だけ少なくなります。記録は消えず、「含める」に戻すと元の額に戻ります。' : 'ほかの収入と同じように数えます。'}</p></section>
      <section class="card"><div class="rows">${item('csv', 'flow', 'CSVで入れる', '収入、支出、資産、未払いをまとめて')}${item('tidy', 'tag', 'Claudeで過去の記録を整理', 'お店と品目の一覧をコピーし、整理案を読み込みます')}</div></section>
      <section class="card"><div class="rows">${item('transfer', 'swap', '保存と受け渡し', `ファイルへの保存・読み込みと、${S.isMac ? 'iPhone' : 'Mac'}との受け渡し`)}</div></section>`;
  },
  marks() {
    const n = new Map(); for (const t of S.txs()) for (const m of t.marks) n.set(m, (n.get(m) || 0) + 1);
    const at = (id) => [...S.categories().flatMap((c) => [c, ...c.genres, ...c.genres.flatMap((g) => g.subs)])].filter((x) => x.marks?.includes(id)).map((x) => x.name).join('・');
    return h`${head('集計タグ', 'settings')}<p class="note">カテゴリの分け方はそのままで、「税金」「旅行」のように横断して集計できます。カテゴリに付けると、その下のこれまでとこれからの記録すべてに付きます。記録1件ずつの付け外しは、記録の編集画面でできます。</p>
      <section class="card"><header><h2>集計タグ</h2><button class="btn sm" data-a="mk-new">追加</button></header>${S.groups().length ? h`<div class="rows">${S.groups().map((g) => h`<button class="row ${g.hidden ? 'dim' : ''} ${g.parent ? 'kid' : ''}" data-a="mk-edit" data-id="${g.id}"><span class="mid"><span class="t">#${g.name}${g.hidden ? '（入力に出さない）' : ''}</span>${g.parent && !at(g.id) ? '' : h`<span class="s">${at(g.id) || 'カテゴリには付いていません'}</span>`}</span><span class="amt num"><small>${n.get(g.id) || 0}件</small></span></button>`)}</div>` : h`<p class="sub">まだありません。</p>`}</section>`;
  },
  tidy() {
    const list = S.tidy(), u = ui.tidy, tabs = h`<div class="seg" role="group">${[['list', '1. 一覧を送る'], ['paste', '2. 整理案を反映']].map(([v, l]) => h`<button data-a="td-step" data-v="${v}" aria-pressed="${String(u.step === v)}">${l}</button>`)}</div>`;
    return h`${head('Claudeで整理', 'settings')}${tabs}${u.step === 'paste' ? tidyPaste(list) : tidyList(list)}`;
  },
  transfer() {
    const total = `いまの記録は${S.txs().length.toLocaleString()}件です。${S.dirtyCount() ? 'まだ保存していない変更があります（消した記録や、カテゴリの変更も含みます）。' : ''}`, sub = (t) => h`<p class="sub" style="margin:6px 0 12px">${t}</p>`;
    const pick = (i) => h`<label class="btn">ファイルを選ぶ<input type="file" accept=".json,application/json" data-i="${i}" hidden></label>`;
    const last = (t, l) => (t ? h`<br>${l}: ${when(t)}` : '');
    const note = h`<p class="sub">同じ記録を両方で直したときは、あとから直したほうが残ります。同じファイルを何度読み込んでも、二重にはなりません。</p>`;
    const auto = h`<section class="card"><h2>自動の書き出し</h2>${sub(S.isMac ? '選んだ間隔で、すべての記録を自動でファイルに書き出します。期限が来たあと、家計簿を開いたときに書き出します。変更がなければ書き出しません。' : '選んだ間隔で、家計簿を開いたときにお知らせを出します。「書き出す」を押すと、すべての記録をファイルにできます。変更がなければお知らせしません。')}${seg('freq', S.freq(), Object.entries(FREQ))}<p class="sub" style="margin-top:10px">この設定は、この${S.isMac ? 'Mac' : 'iPhone'}だけに使われます。</p></section>`;
    const old = S.backupTime() ? h`<section class="card"><h2>更新前の控え</h2>${sub(`${when(S.backupTime())}に、分類の持ち方をタグの形に変えました。その直前の記録を、控えとしてこの${S.isMac ? 'Mac' : 'iPhone'}のブラウザに残しています。`)}<button class="btn" data-a="save-old">控えをファイルにする</button></section>` : '';
    if (!S.isMac) return h`${head('保存と受け渡し', 'settings')}
      <section class="card"><h2>ファイルに書き出す</h2>${sub(h`${total}すべての記録を1つのファイルにします。Macへ送るときは「AirDrop」、iPhoneに控えを残すときは「“ファイル”に保存」を選んでください。保存先は「このiPhone内」にします。「iCloud Drive」を選ぶと、記録がiCloudに送られます。${last(S.savedAt(), '最後に書き出した日時')}`)}<button class="btn pri" data-a="send">書き出す</button></section>
      ${auto}
      <section class="card"><h2>ファイルを読み込む</h2>${sub('Macから届いたファイルも、このiPhoneで書き出したファイルも読み込めます。今の記録に合流します。AirDropで届いたファイルは「ファイル」アプリに保存してから選びます。')}${pick('pack')}</section>${old}${note}`;
    return h`${head('保存と受け渡し', 'settings')}
      <section class="card"><h2>ファイルに保存</h2>${sub(h`${total}すべての記録を1つのファイル（家計簿-Mac-….json）にします。「書類」→「家計簿」→「保存した記録」フォルダに置いてください。途中でキャンセルしたときは、もう一度押してください。${last(S.savedAt(), '最後に保存した日時')}`)}<button class="btn pri" data-a="save-file">保存する</button></section>
      ${auto}
      <section class="card"><h2>iPhoneへ送る</h2>${sub('共有の画面で「AirDrop」を選び、iPhoneに送ってください。保存したファイルをFinderからAirDropで送っても同じです。')}<button class="btn" data-a="send">iPhoneへ送る</button></section>
      <section class="card"><h2>ファイルを読み込む</h2>${sub('iPhoneから届いたファイルも、このMacで保存したファイルも読み込めます。今の記録に合流します。AirDropで届いたファイルは「ダウンロード」フォルダに入ります。')}${pick('pack')}</section>
      <section class="card"><h2>保存した時点に戻す</h2>${sub('間違えて消したり直したりしたときに、選んだファイルを作った時点の内容に戻します。そのあとに付けた記録は消えるので、先に「保存する」を押しておくと安心です。')}${pick('rollback')}</section>${old}${note}`;
  },
};
// 曜日の選択肢「月曜〜金曜」。記録には weekday: 1 と weekdays: true で残す（前の版で読んでも、月曜の繰り返しとして動く）
const WEEKDAYS = 'mon-fri';
const freqLabel = (r) => (r.freq === 'weekly' ? (r.weekdays ? '毎週月曜〜金曜' : `毎週${'日月火水木金土'[r.weekday]}曜日`) : `${r.freq === 'yearly' ? `毎年${r.month}月` : '毎月'}${Number(r.day) === 31 ? '末日' : `${r.day}日`}`);
function catBar(g, base, action = 'an-cat') {
  const c = catOf(g.key);
  return h`<button class="row" data-a="${action}" data-id="${g.key}">${catIcon(c)}<span class="mid"><span class="t">${c?.name || '未分類'}</span><span class="bar" style="display:block;--c:${color(c)}"><i style="width:${Math.max(0, L.percent(g.sum, base))}%"></i></span></span><span class="amt num">${yen(g.sum)}<small>${pctText(g.sum, base)}</small></span></button>`;
}

const pctText = (sum, base) => `${L.percent(sum, base).toFixed(1).replace('-', '−')}%`;
function catDonut(gs, label, total) {
  const pos = L.positiveSum(gs), top = gs.filter((g) => g.sum > 0);
  if (!pos) return h`<p class="sub">${label}</p><p class="num" style="font-size:1.5rem;font-weight:700">${yen(total)}</p>`;
  const parts = top.map((g) => { const c = catOf(g.key); return { value: g.sum, color: color(c), icon: c?.icon || '❔', tip: `${c?.name || '未分類'}\n${yen(g.sum)}（${pctText(g.sum, pos)}）` }; });
  return donut(parts, pos, label, yen(total));
}
// 円グラフの凡例。押すとそのカテゴリの分析を開く
function legendRows(gs) {
  const pos = L.positiveSum(gs);
  return h`${gs.map((g) => { const c = catOf(g.key); return h`<button class="row" data-a="an-cat" data-id="${g.key}"><i class="sw" style="--c:${color(c)}"></i><span class="mid"><span class="t">${c?.icon || '❔'} ${c?.name || '未分類'}</span></span><span class="amt num">${yen(g.sum)}<small>${pctText(g.sum, pos)}</small></span></button>`; })}`;
}

// カテゴリを大・中・小の順に選ぶ欄と、集計タグの欄。履歴の絞り込みと、分析の推移で使う。
// 履歴で支出も収入も出しているときは、大カテゴリを2つに分けて並べる。選ぶと、支出か収入のほうへ切り替わる（checkFilters）
// key は選んだいちばん下のカテゴリのIDを入れる ui の項目、mark は集計タグの項目
function catFilters(key, mark) {
  const path = S.node(ui[key])?.path || [], gs = S.groups();
  const hist = key === 'cat', opts = (kids, lv) => kids.map((n) => option(n.id, `${n.icon ? `${n.icon} ` : ''}${n.name}`, path[lv - 1] || ''));
  const tops = !hist ? sideCats() : onlyIn() ? S.earns() : S.categories();
  const sel = (lv, kids) => h`<select data-i="cat${lv}" data-key="${key}" aria-label="${LEVEL[lv]}で絞り込む" ${!kids.length && 'disabled'}>${option('', LEVEL[lv], path[lv - 1] || '')}${opts(kids, lv)}</select>`;
  return h`<div class="cat3" role="group" aria-label="カテゴリ">${sel(1, tops)}${sel(2, S.node(path[0])?.kids || [])}${sel(3, S.node(path[1])?.kids || [])}</div>${gs.length && !(hist ? onlyIn() : isIn()) ? h`<select data-i="mark" data-key="${mark}" aria-label="集計タグで絞り込む">${option('', '集計タグ: 指定なし', ui[mark])}${gs.map((g) => option(g.id, `${g.parent ? '　' : ''}#${g.name}`, ui[mark]))}</select>` : ''}`;
}
// 消したり統合したりしたカテゴリや集計タグの絞り込みは外す
const checkFilters = () => { for (const k of ['cat', 'trendCat']) if (ui[k] && S.node(ui[k])?.path.at(-1) !== ui[k]) ui[k] = ''; for (const k of ['mark', 'trendMark']) if (ui[k] && !groupName(ui[k])) ui[k] = ''; for (const [k, f] of [['payer', 'payer'], ['anPayer', 'payer'], ['about', 'about'], ['anAbout', 'about']]) if (ui[k] && !S.incomes().some((t) => fits(t[f], ui[k]))) ui[k] = ''; if (ui.cat) ui.only = S.isEarn(ui.cat) ? 'income' : 'tx'; else if (ui.payer || ui.about) ui.only = 'income'; if (ui.refund && !SPLITS[ui.only][ui.refund]) ui.refund = ''; };
// 支出・収入を選び直したら、選んだほうにない絞り込みを外す
function pickSide(v) {
  ui.only = v;
  if (S.isEarn(ui.cat) !== (v === 'income')) ui.cat = '';
  if (v !== 'income') ui.payer = ui.about = '';
  if (v === 'income') ui.mark = '';
  if (!SPLITS[v][ui.refund] && !(v === 'tx' && PAID[ui.refund])) ui.refund = '';
}
const belongs = (t, id) => [t.categoryId, t.genreId, t.subId, ...t.marks].includes(id);
// 履歴に出す期間。検索と絞り込みも、この中で行う。全期間は開始日と終了日を選べ、片方だけでもよい。どちらも空なら null
const histRange = () => (ui.hist === 'all' ? (ui.from || ui.to ? { start: ui.from || '0000-01-01', end: ui.to || '9999-12-31' } : null) : ui.hist === 'year' ? L.yearRange(ui.year, firstMonth()) : L.periodRange(ui.period));
const rangeName = () => { const d = (v) => v.replace(/-/g, '/'); return ui.hist === 'year' ? yearName(ui.year) : ui.hist !== 'all' ? mlabel(ui.period) : !ui.from && !ui.to ? '全期間' : `${ui.from ? `${d(ui.from)}から` : ''}${ui.to ? `${d(ui.to)}まで` : ''}`; };
// 検索欄の説明。選んだタブの、どの期間を探すかを先に書く
const findHint = () => `${ui.hist === 'year' ? 'この年' : ui.hist !== 'all' ? 'この月' : ui.from || ui.to ? '選んだ期間' : '全期間'}を検索（お店・支払元・名目・メモ・金額）`;
const narrowed = () => !!(ui.q.trim() || ui.refund || ui.cat || ui.mark || ui.payer || ui.about);
function filtered() {
  const q = ui.q.normalize('NFKC').trim().toLowerCase(), qn = q.replace(/[,¥]/g, '');
  const range = histRange();
  let tx = range ? L.inRange(S.txs(), range) : S.txs();
  if (ui.refund) tx = tx.filter((t) => (ui.refund === 'due' ? t.due : t.refund === ui.refund));
  for (const id of [ui.cat, ui.mark]) if (id) tx = tx.filter((t) => belongs(t, id));
  if (q) tx = tx.filter((t) => {
    const c = S.catMap().get(t.categoryId);
    return String(t.amount) === qn || [t.place, t.item, t.memo, c?.name, S.node(t.genreId)?.name, S.node(t.subId)?.name, ...t.marks.map((x) => `#${groupName(x)}`)].some((x) => x && x.normalize('NFKC').toLowerCase().includes(q));
  });
  return tx;
}
// 支出以外の記録。借入や株式の売却などは収入に、返済や預け入れなどは支出に並べる（sideOf）。時価のようにお金が動かないものは出さず、「資産」から見る。支出のカテゴリや集計タグでも、支出と同じように絞り込める。「奨学金 › 貸与型」で絞り込むと、返済も出す
const sideOf = (e) => (e.entry === 'income' || SPLITS.income[e.split] ? 'income' : SPLITS.tx[e.split] || PAID[e.split] ? 'tx' : '');
function others() {
  const q = ui.q.normalize('NFKC').trim().toLowerCase(), qn = q.replace(/[,¥]/g, ''), r = histRange();
  return W.entries().filter((e) => (!ui.refund || e.split === ui.refund) && (!(ui.payer || ui.about) || (e.entry === 'income' && incFit(e, ui.payer, ui.about))) && (!ui.mark || e.marks.includes(ui.mark)) && (!ui.cat || (e.cats || [e.categoryId, e.genreId, e.subId]).includes(ui.cat)) && (sideOf(e) === ui.only || (onlyIn() && S.isEarn(ui.cat))) && (!r || (e.date >= r.start && e.date <= r.end)) && (!q || String(e.amount) === qn || W.words(e).some((x) => x.normalize('NFKC').toLowerCase().includes(q))));
}
// せまい画面のカレンダーでは大きい金額を「56万」のように縮める
const calNum = (n) => (innerWidth < 820 && Math.abs(n) >= 100000 ? `${Math.round(n / 10000)}万` : n.toLocaleString());
// 収入だけに絞り込んでいるか。このときは、支出の合計の代わりに収入の合計を出す
const onlyIn = () => ui.only === 'income';
// 絞り込んだ収入の、名目ごとの合計。押すと、その名目だけにする
function aboutSums(tx) {
  const list = tx.filter((t) => t.entry === 'income'), by = L.groupSum(list.map((t) => ({ about: t.about, amount: t.amount })), (t) => t.about || ''); if (ui.about || !onlyIn() || !list.some((t) => t.about) || by.length < 2) return '';
  return h`<section class="card"><h2>名目ごとの収入</h2><div class="rows">${by.map((g) => h`<button class="row" data-a="hist-about" data-v="${`=${g.key}`}"><span class="mid"><span class="t">${g.key || BLANK.about}</span></span><span class="amt num">${yen(g.sum)}<small>${g.count.toLocaleString()}件</small></span></button>`)}</div></section>`;
}
const histList = () => mix(onlyIn() ? [] : filtered(), others());
// 並べ替え。金額は、支出では払った額、収入では入った額の大きさで比べる（還付などのマイナスの支出は、いちばん小さい）
const SORTS = [['new', '日付の新しい順'], ['old', '日付の古い順'], ['high', '金額の大きい順'], ['low', '金額の小さい順']], byAmount = () => ['high', 'low'].includes(ui.sort);
const sorted = (list) => (ui.sort === 'old' ? [...list].reverse() : byAmount() ? [...list].sort((a, b) => (ui.sort === 'high' ? b.amount - a.amount : a.amount - b.amount)) : list);
// 検索したとき、選んでいないほうに見つかった件数。押すと、そちらに切り替える
function elsewhere() {
  if (!ui.q.trim()) return '';
  const now = { ...ui }, other = onlyIn() ? 'tx' : 'income'; Object.assign(ui, { only: other, cat: '', mark: '', refund: '', payer: '', about: '' });
  const n = histList().length; Object.assign(ui, now);
  return n ? h`<button class="btn else" data-a="hist-side" data-v="${other}">「${other === 'tx' ? '支出' : '収入'}」にも${n.toLocaleString()}件あります</button>` : '';
}
// 絞り込んだとき、選んだ期間の外に見つかった件数。押すと、同じ条件のまま全期間で探す
function outside(count) {
  if (!narrowed() || !histRange()) return '';
  const now = { ...ui }; Object.assign(ui, { hist: 'all', from: '', to: '' });
  const n = histList().length - count; Object.assign(ui, now);
  return n > 0 ? h`<button class="btn else" data-a="hist-all">この期間のほかにも${n.toLocaleString()}件あります。全期間で探す</button>` : '';
}
function histBody() {
  if (ui.hist === 'all' && ui.from && ui.to && ui.from > ui.to) return h`<p class="empty">開始日が、終了日より後になっています。</p>`;
  const tx = histList(), narrow = narrowed(), search = !!ui.q.trim() || !!ui.refund, by = aboutSums(tx), list = sorted(tx), side = h`${elsewhere()}${outside(tx.length)}`, at = rangeName();
  // 実収入と実支出のほかに動いたお金は、名前を付けて別に出す
  const rest = new Map(), add = (name, v) => v && rest.set(name, (rest.get(name) || 0) + v);
  for (const t of tx) {
    if (!t.entry) { if (!t.excluded && (t.refund || t.flow)) add(t.refund ? REFUND.wait : '実支出に入れない記録', -t.amount); }
    else if (t.entry === 'income') { if (t.flow) add(t.gift ? S.giftNode()?.name || '仕送り' : '実収入に入れない記録', t.amount); } else if (sideOf(t)) add(t.sumName || splitName(t.split), sideOf(t) === 'tx' ? -t.amount : t.moved ?? t.amount);
  }
  const due = tx.reduce((n, t) => (isReal(t) && t.due ? n + t.amount : n), 0), rin = realIn(tx), out = realOut(tx);
  const sum = h`<div class="sum num">${ui.refund ? h`<p>${at}の「${splitName(ui.refund)}」 ${tx.length.toLocaleString()}件　合計 ${yen(tx.reduce((n, t) => n + t.amount, 0))}</p>` : h`<p>${narrow || ui.hist === 'all' ? h`<span>${at} ${tx.length.toLocaleString()}件</span>` : ''}${rin || onlyIn() ? h`<span>実収入 <b class="amt plus">${L.signed(rin)}</b></span>` : ''}${onlyIn() ? '' : h`<span>実支出 <b>${L.signed(-out)}</b>${due ? `（うち未払い ${yen(due)}）` : ''}</span>`}</p>${rest.size ? h`<p class="sub">ほかに${[...rest].map(([k, v]) => h` <span class="nb">${k} ${L.signed(v)}</span>`)}</p>` : ''}`}</div>`;
  if (ui.hist === 'cal' && !search) {
    const r = L.periodRange(ui.period), by = new Map();
    for (const t of tx) { if (!by.has(t.date)) by.set(t.date, []); by.get(t.date).push(t); }
    const cells = Array.from({ length: L.weekday(r.start) }, () => h`<span></span>`);
    for (let d = r.start; d <= r.end; d = L.addDays(d, 1)) {
      const ts = by.get(d) || [], x = realOut(ts), plus = realIn(ts), has = x || ts.some(isReal), w = L.weekday(d);
      cells.push(h`<button data-a="day" data-d="${d}" class="${d === today() ? 'today' : ''}" aria-pressed="${String(ui.day === d)}" aria-label="${dlabel(d)} 支出${x}円${plus ? ` 収入${plus}円` : ''}"><b class="${w === 0 ? 'sun' : w === 6 ? 'sat' : ''}">${Number(d.slice(8))}</b>${has ? h`<span class="num">${x > 0 ? '−' : x ? '+' : ''}${calNum(Math.abs(x))}</span>` : ''}${plus ? h`<span class="num plus">+${calNum(plus)}</span>` : ''}</button>`);
    }
    const day = ui.day && ui.day >= r.start && ui.day <= r.end ? ui.day : null, dt = day ? by.get(day) || [] : [];
    return h`${periodNav()}${sum}<section class="card"><div class="cal">${[...'日月火水木金土'].map((w) => h`<div class="wd">${w}</div>`)}${cells}</div></section>
      ${day ? h`${dt.length ? txGroups(dt) : h`<p class="sub" style="margin:0 4px 10px">${dlabel(day)}の記録はありません。</p>`}<button class="btn" data-a="add" data-d="${day}">${icon('plus')}この日に入力</button>` : h`<p class="sub">日付を選ぶと、その日の記録が出ます。</p>`}`;
  }
  const byYear = ui.hist === 'year', nav = ui.hist === 'all' ? '' : byYear ? yearNav() : periodNav();
  if ((ui.hist === 'all' || byYear) && tx.length && !byAmount()) return h`${nav}${side}${allBody(list, sum, by, byYear)}`;
  return h`${nav}${side}<div class="all-top">${sum}${sortPick(tx)}</div>${by}${tx.length ? byAmount() ? h`<div class="card"><div class="rows">${list.slice(0, ui.limit).map((t) => anyRow(t, 'year'))}</div></div>` : txGroups(list.slice(0, ui.limit)) : h`<p class="empty">${`${at}${narrow ? 'には、条件に合う' : 'の'}${onlyIn() ? '収入' : '支出'}の記録はありません。`}</p>`}${tx.length > ui.limit ? h`<button class="btn" data-a="more">さらに表示</button>` : ''}`;
}
// 全期間と1年の一覧。月ごとに見出しと合計を付け、1件を1行で並べる。
// 件数が多くても重くならないように、下まで進んだら続きの月を足す
let months = [], shownMonths = 0;
const slimRow = (t) => { if (t.entry) return W.entrySlim(t); const c = S.catMap().get(t.categoryId), low = S.node(t.subId || t.genreId)?.name || c?.name || '未分類', text = [t.place, t.item, t.memo].filter(Boolean).join('・'); return h`<button class="slim ${t.excluded ? 'dim' : ''}" data-a="edit" data-id="${t.id}"><span class="d num">${Number(t.date.slice(8))}日</span><span class="e" style="--c:${color(c)}">${c?.icon || '❔'}</span><span class="x">${text || low}${text && h`<small>${low}</small>`}</span><span class="amt num">${outText(t)}${t.refund && h`<small class="refund ${t.refund}">${REFUND[t.refund]}</small>`}${t.excluded && h`<small>集計外</small>`}${t.flow && h`<small>実支出に入れない</small>`}${t.due && h`<small>${W.dueText(t)}</small>`}</span></button>`; };
const monthHtml = (m) => h`<section class="mon" data-ym="${m.ym}"><h2><span>${mlabel(m.ym)}</span><small class="num">${m.list.length.toLocaleString()}件　${ui.refund ? yen(m.list.reduce((n, t) => n + t.amount, 0)) : inOut(m.list)}</small></h2><div class="card">${m.list.map(slimRow)}</div></section>`;
// 次に表示する月。表示した件数が ui.limit を超えるまで進める
function nextMonths() { const from = shownMonths; let n = months.slice(0, from).reduce((s, m) => s + m.list.length, 0); while (shownMonths < months.length && n < ui.limit) n += months[shownMonths++].list.length; return months.slice(from, shownMonths).map(monthHtml); }
const sortPick = (tx) => (tx.length > 1 ? h`<select data-i="sort" aria-label="並べ替え">${SORTS.map(([v, l]) => option(v, l, ui.sort))}</select>` : '');
function allBody(tx, sum, names, oneYear) {
  const by = new Map(); for (const t of tx) { const ym = t.date.slice(0, 7); if (!by.has(ym)) by.set(ym, []); by.get(ym).push(t); }
  months = [...by].map(([ym, list]) => ({ ym, list })); shownMonths = 0;
  // 移動先。全期間は年、1年なら月
  const to = oneYear ? months.map((m) => [m.ym, mlabel(m.ym)]) : [...new Set(months.map((m) => m.ym.slice(0, 4)))].map((y) => [y, `${y}年`]), unit = oneYear ? '月' : '年';
  return h`<div class="all-top">${sum}<div class="picks">${sortPick(tx)}${to.length > 1 ? h`<select data-i="jump" aria-label="${unit}を選んで移動">${option('', `${unit}へ移動`, '')}${to.map(([v, l]) => option(v, l, ''))}</select>` : ''}</div></div>${names}<div id="months">${nextMonths()}</div>`;
}
function growMonths() {
  const el = $('#months'); if (!el || shownMonths >= months.length || el.getBoundingClientRect().bottom > innerHeight * 3) return;
  ui.limit += 300; el.insertAdjacentHTML('beforeend', nextMonths().join(''));
}
addEventListener('scroll', growMonths, { passive: true });
function jumpTo(at) {
  const i = months.findLastIndex((m) => m.ym.startsWith(at));
  ui.limit = Math.max(ui.limit, months.slice(0, i + 1).reduce((s, m) => s + m.list.length, 0)); $('#months').insertAdjacentHTML('beforeend', nextMonths().join(''));
  $(`.mon[data-ym^="${at}"]`).scrollIntoView();
}
// せまい画面では、下のメニューの「収支」から支出の分析へ移る
const spanRange = () => (ui.span === 'year' ? L.yearRange(ui.year, firstMonth()) : L.periodRange(ui.period)), spanTx = () => L.inRange(sideAll(), spanRange());
const spanNav = () => h`${seg('span', ui.span, [['month', '月ごと'], ['year', '年ごと']])}${ui.span === 'year' ? yearNav() : periodNav()}`;
// 記録のある最初の年から今年までの、年ごとの支出。途中の年には、数えている期間（part）を付ける
function yearTrend(tx) {
  const all = sideAll(), first = all.at(-1)?.date || today(), last = [all[0]?.date || today(), today()].sort().at(-1), yearAt = (d) => L.yearOf(L.periodOf(d), firstMonth()), md = (d) => `${Number(d.slice(5, 7))}月${Number(d.slice(8))}日`;
  return Array.from({ length: yearAt(last) - yearAt(first) + 1 }, (_, i) => {
    const y = yearAt(first) + i, r = L.yearRange(y, firstMonth()), from = first > r.start ? `${md(first)}から` : '', to = today() < r.end ? `${md(today())}まで` : '';
    const list = L.inRange(tx, r);
    return { name: yearName(y), label: String(y), list, payment: spent(list), part: today() < r.start ? '今日より先の分' : from || to ? `${from}${to}の分` : '' };
  });
}
// 推移の棒を分ける内訳。大カテゴリなら中カテゴリごと、中カテゴリなら小カテゴリごと。
// 色は全期間の金額が多い7つに付け、残りは「上位7つ以外」にまとめる。月や年を変えても同じカテゴリは同じ色のまま
function trendParts(n) {
  // 収入は、下の階層がないカテゴリや、支払元だけを選んだときに、名目ごとに分ける
  const deep = n && n.path.length < 3 && n.kids.length, mine = sideAll().filter((t) => !n || belongs(t, n.id)), about = !deep && isIn() && (n || ui.anPayer) && mine.some((t) => t.about); if (!deep && !about) return null;
  const key = about ? 'about' : n.path.length === 1 ? 'genreId' : 'subId', none = about ? BLANK.about : `${n.path.length === 1 ? '中' : '小'}カテゴリなし`, of = (t) => t[key] || '';
  const size = new Map(L.groupSum(mine, of).map((g) => [g.key, Math.abs(g.sum)]));
  const used = [...(about ? [...size.keys()].filter(Boolean).map((v) => ({ id: v, name: v })) : n.kids), { id: '', name: none }].filter((k) => size.has(k.id)), top = used.length > 8 ? new Set([...used].sort((a, b) => size.get(b.id) - size.get(a.id)).slice(0, 7).map((k) => k.id)) : null;
  let i = 0; const items = used.map((k) => ({ id: k.id, name: k.name, color: !top || top.has(k.id) ? `var(--c${++i})` : '' }));
  const sums = (list) => new Map(groupSum(list, of).map((g) => [g.key, g]));
  // 棒の内訳。まとめた分は1つにする
  const split = (list) => { const m = sums(list), rest = items.filter((k) => !k.color); return [...items.filter((k) => k.color).map((k) => ({ ...k, value: m.get(k.id)?.sum || 0 })), ...(rest.length ? [{ name: '上位7つ以外', color: OTHER, value: rest.reduce((s, k) => s + (m.get(k.id)?.sum || 0), 0) }] : [])]; };
  return { items, sums, split };
}
const OTHER = 'var(--ink2)';
// 色の説明を兼ねた、表示している期間の内訳。まとめた分も1つずつ金額を出す
function trendLegend(parts, list, n) {
  const m = parts.sums(list), rows = parts.items.filter((k) => m.has(k.id)).sort((a, b) => !a.color - !b.color || m.get(b.id).sum - m.get(a.id).sum), folded = rows.some((k) => !k.color);
  return h`<div class="legend-rows" style="margin-top:8px">${rows.map((k) => {
    const inner = h`<i class="sw" style="--c:${k.color || OTHER}"></i><span class="mid"><span class="t">${k.name}</span></span><span class="amt num">${yen(m.get(k.id).sum)}<small>${m.get(k.id).count.toLocaleString()}件</small></span>`;
    return k.id && S.node(k.id)?.kids.length ? h`<button class="row" data-a="trend-cat" data-id="${k.id}">${inner}</button>` : h`<div class="row">${inner}</div>`;
  })}</div>${folded ? h`<p class="sub" style="margin-top:12px">灰色の印は、グラフでは「上位7つ以外」として1つにまとめています。</p>` : ''}`;
}
const months12 = () => Array.from({ length: 12 }, (_, i) => L.addMonths(ui.period, i - 11));

const analysis = {
  // 集計タグごとの集計。1つの記録に複数のタグが付くので、カテゴリの円グラフとは分ける
  mark() {
    const tx = spanTx(), gs = S.groups(), one = gs.find((g) => g.id === ui.anMark);
    if (!gs.length) return h`<p class="empty">集計タグがまだありません。</p><p style="text-align:center"><a class="btn pri" href="#/marks">集計タグを作る</a></p>`;
    const bar = (name, sum, count, base) => h`<span class="mid"><span class="t">${name}</span><span class="bar" style="display:block;--c:var(--c1)"><i style="width:${Math.max(0, L.percent(sum, base))}%"></i></span></span><span class="amt num">${yen(sum)}<small>${count}件</small></span>`;
    if (one) {
      const mine = tx.filter((t) => t.marks.includes(one.id)), by = groupSum(mine, (t) => t.subId || t.genreId || t.categoryId), base = L.positiveSum(by), all = S.txs().filter((t) => t.marks.includes(one.id));
      const kids = gs.filter((g) => g.parent === one.id), counted = mine.filter(counts), part = (list) => ({ sum: spent(list), count: list.length }), title = L.markLabels(gs)([one.id])[0];
      const each = kids.map((k) => ({ k, ...part(counted.filter((t) => t.marks.includes(k.id))) })).sort((a, b) => b.sum - a.sum), rest = part(counted.filter((t) => !kids.some((k) => t.marks.includes(k.id))));
      const ms = (ui.span === 'year' ? L.yearMonths(ui.year, firstMonth()) : months12()).map((ym) => ({ ym, payment: spent(L.inRange(all, L.periodRange(ym))) }));
      return h`${spanNav()}<section class="card"><header><h2>#${title}</h2><button class="btn sm" data-a="an-mark" data-id="">すべてのタグへ</button></header><p class="num" style="font-size:1.5rem;font-weight:700">${yen(spent(mine))}</p><div class="rows" style="margin-top:8px">${by.map((g) => { const n = S.node(g.key); return h`<div class="row">${bar(n ? `${S.node(n.path[0]).icon} ${n.path.map((x) => S.node(x).name).join(' › ')}` : '未分類', g.sum, g.count, base)}</div>`; })}</div>${mine.length ? '' : h`<p class="sub">この期間の記録はありません。</p>`}</section>
        ${kids.length ? h`<section class="card"><header><h2>個別のタグの内訳</h2></header><div class="rows">${each.map(({ k, sum, count }) => h`<button class="row" data-a="an-mark" data-id="${k.id}">${bar(`#${k.name}`, sum, count, spent(mine))}</button>`)}${rest.count ? h`<div class="row">${bar('個別の指定なし', rest.sum, rest.count, spent(mine))}</div>` : ''}</div></section>` : ''}
        <section class="card"><header><h2>#${one.name}の推移（12か月）</h2></header>${columns(ms.map((m) => ({ ...m, label: `${Number(m.ym.slice(5))}月`, tip: `${mlabel(m.ym)}\n#${one.name} ${yen(m.payment)}` })))}</section>
        ${txGroups(mine.slice(0, ui.limit))}${mine.length > ui.limit ? h`<button class="btn" data-a="more">さらに表示</button>` : ''}`;
    }
    const sums = gs.map((g) => { const m = tx.filter((t) => counts(t) && t.marks.includes(g.id)); return { ...g, sum: spent(m), count: m.length }; }), bySum = (a, b) => b.sum - a.sum, rows = sums.filter((g) => !g.parent).sort(bySum).flatMap((g) => [g, ...sums.filter((x) => x.parent === g.id).sort(bySum)]), total = spent(flows(tx, spanRange()));
    return h`${spanNav()}<section class="card"><header><h2>集計タグごとの${outName()}</h2><a href="#/marks">タグの編集</a></header><p class="sub">1つの記録に複数のタグが付いたり、タグのない記録があったりするため、合計は${outName()}の総額（${yen(total)}）と一致しません。棒の長さは、総額に対する割合です。</p><div class="rows" style="margin-top:8px">${rows.map((g) => h`<button class="row ${g.parent ? 'kid' : ''}" data-a="an-mark" data-id="${g.id}">${bar(`#${g.name}`, g.sum, g.count, total)}</button>`)}</div></section>`;
  },
  cat() {
    const tx = sideFlows(spanTx(), spanRange()), gs = groupSum(tx, (t) => t.categoryId), total = gs.reduce((s, g) => s + g.sum, 0);
    const flow = cashView() && FLOWS[ui.anCat], cat = ui.anCat && S.catMap().get(ui.anCat);
    // 立替払いは元のカテゴリごと、返済や預け入れは相手ごとに分ける
    if (flow) {
      const list = tx.filter((t) => t.categoryId === flow.id), by = groupSum(list, (t) => (t.inc ? t.place || '支払元の記入なし' : t.entry ? W.entryName(t) : catNames(t.orig))), base = L.positiveSum(by), rows = list.map((t) => t.orig).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
      return h`${spanNav()}<section class="card"><header><h2>${flow.icon} ${flow.name}</h2><button class="btn sm" data-a="an-cat" data-id="">すべてのカテゴリへ</button></header><p class="num" style="font-size:1.5rem;font-weight:700">${yen(spent(list))}</p><div class="rows" style="margin-top:8px">${by.map((g) => h`<div class="row"><span class="mid"><span class="t wrap">${g.key}</span><span class="bar" style="display:block;--c:${color(flow)}"><i style="width:${Math.max(0, L.percent(g.sum, base))}%"></i></span></span><span class="amt num">${yen(g.sum)}<small>${g.count}件</small></span></div>`)}</div></section>${txGroups(rows.slice(0, ui.limit))}${rows.length > ui.limit ? h`<button class="btn" data-a="more">さらに表示</button>` : ''}`;
    }
    if (cat) {
      // 大カテゴリ → 中カテゴリ → 小カテゴリの順に掘り下げる
      const mid = ui.anGenre && S.node(ui.anGenre)?.path[0] === cat.id ? S.node(ui.anGenre) : null, key = mid ? 'subId' : 'genreId';
      const inCat = tx.filter((t) => (mid ? t.genreId === mid.id : t.categoryId === cat.id)), gs = groupSum(inCat, (t) => t[key]), st = spent(inCat), base = L.positiveSum(gs), about = isIn() && inCat.some((t) => t.about) ? groupSum(inCat, (t) => t.about || '') : [];
      return h`${spanNav()}<section class="card"><header><h2>${cat.icon} ${cat.name}${mid && ` › ${mid.name}`}</h2>${mid ? h`<button class="btn sm" data-a="an-genre" data-id="">${cat.name}へ戻る</button>` : h`<button class="btn sm" data-a="an-cat" data-id="">すべてのカテゴリへ</button>`}</header><p class="num" style="font-size:1.5rem;font-weight:700">${yen(st)}</p>${mid && !mid.kids.length ? '' : h`<div class="rows" style="margin-top:8px">${gs.map((g) => {
        const n = S.node(g.key), open = !mid && n, inner = h`<span class="mid"><span class="t">${n?.name || `${mid ? '小' : '中'}カテゴリなし`}</span><span class="bar" style="display:block;--c:${color(cat)}"><i style="width:${Math.max(0, L.percent(g.sum, base))}%"></i></span></span><span class="amt num">${yen(g.sum)}<small>${g.count}件</small></span>`;
        return open ? h`<button class="row" data-a="an-genre" data-id="${n.id}">${inner}</button>` : h`<div class="row">${inner}</div>`;
      })}</div>`}${about.length ? h`<h2 style="margin-top:14px">名目ごと</h2><div class="rows">${about.map((g) => h`<div class="row"><span class="mid"><span class="t">${g.key || BLANK.about}</span><span class="bar" style="display:block;--c:${color(cat)}"><i style="width:${Math.max(0, L.percent(g.sum, L.positiveSum(about)))}%"></i></span></span><span class="amt num">${yen(g.sum)}<small>${g.count}件</small></span></div>`)}</div>` : ''}</section>${txGroups(inCat.slice(0, ui.limit).map((t) => t.orig || t))}${inCat.length > ui.limit ? h`<button class="btn" data-a="more">さらに表示</button>` : ''}`;
    }
    return h`${spanNav()}${gs.length ? h`<div class="grid2"><div><section class="card">${catDonut(gs, sideName(), total)}</section></div><div><section class="card"><div class="rows">${gs.map((g) => catBar(g, L.positiveSum(gs)))}</div></section></div></div>` : h`<p class="empty">この期間の${sideName()}はありません。</p>`}`;
  },
  trend() {
    const yearly = ui.trend === 'year', n = S.node(ui.trendCat), mark = ui.trendMark, all = n || mark ? sideAll() : sideFlows(sideAll()), tx = all.filter((t) => (!n || (belongs(t, n.id) && !t.refund && !t.flow)) && (!mark || belongs(t, mark))); // カテゴリを選んだときは、カテゴリの画面と同じく、立替払いを入れない
    const name = [n && n.path.map((x) => S.node(x).name).join(' › '), mark && `#${groupName(mark)}`, isIn() && ui.anPayer && (ui.anPayer.slice(1) || BLANK.payer), isIn() && ui.anAbout && (ui.anAbout.slice(1) || BLANK.about)].filter(Boolean).join(' ・ ') || sideName(), fill = n ? color(S.catMap().get(n.path[0])) : 'var(--c1)';
    const data = yearly ? yearTrend(tx) : months12().map((ym) => ({ name: mlabel(ym), label: `${Number(ym.slice(5))}月`, list: L.inRange(tx, L.periodRange(ym)) })).map((d) => ({ ...d, payment: spent(d.list) }));
    const parts = trendParts(n), bars = data.map((d) => ({ ...d, ...(parts && { stack: parts.split(d.list) }) }));
    // 途中の年を入れると平均が低く出るので、1年分そろった年だけで平均する
    const act = yearly ? data.filter((d) => !d.part) : data.filter((d) => d.payment), avg = act.length ? Math.round(act.reduce((s, d) => s + d.payment, 0) / act.length) : 0;
    return h`${seg('trend', ui.trend, [['month', '月ごと'], ['year', '年ごと']])}<div class="filters two">${catFilters('trendCat', 'trendMark')}</div>${yearly ? '' : periodNav()}
      <section class="card"><header><h2>${name}の推移（${yearly ? '全期間' : '12か月'}）</h2></header>
      ${columns(bars.map((d) => ({ ...d, tip: `${d.name}${d.part ? `（${d.part}）` : ''}\n${parts ? '合計 ' : ''}${yen(d.payment)}${parts ? d.stack.filter((p) => p.value).map((p) => `\n${p.name} ${yen(p.value)}`).join('') : ''}` })), fill)}${data.some((d) => d.part) ? h`<p class="sub">薄い色は、1年分そろっていない年です。</p>` : ''}${bars.some((d) => d.stack?.some((p) => p.value < 0)) ? h`<p class="sub">値引きや返金でマイナスになった分は、0より下に描いています。合計はその分を引いた金額です。</p>` : ''}${parts ? trendLegend(parts, data.flatMap((d) => d.list), n) : ''}</section>
      <section class="card hero"><p class="sub">${yearly ? `1年の平均（1年分そろった${act.length}年）` : `1か月の平均（記録がある${act.length}か月）`}</p><p class="big num">${act.length ? yen(avg) : '—'}</p></section>
      <section class="card"><div class="rows">${[...data].reverse().map((d) => h`<div class="row"><span class="mid"><span class="t">${d.name}</span>${d.part && h`<span class="s">${d.part}</span>`}</span><span class="amt num">${yen(d.payment)}</span></div>`)}</div></section>`;
  },
  year() {
    const ms = L.yearMonths(ui.year, firstMonth()), range = L.yearRange(ui.year, firstMonth()), tx = sideFlows(L.inRange(sideAll(), range), range);
    const rowOf = (name, arr, cls = '') => h`<tr class="${cls}"><th scope="row">${name}</th>${arr.map((v) => h`<td>${v ? v.toLocaleString() : '–'}</td>`)}<td class="sum">${arr.reduce((a, b) => a + b, 0).toLocaleString()}</td></tr>`;
    const per = ms.map(() => []); tx.forEach((t) => per[ms.indexOf(L.periodOf(t.date))].push(t));
    const tot = per.map((x) => spent(x));
    const maps = per.map((x) => new Map(groupSum(x, (t) => t.categoryId).map((g) => [g.key, g.sum])));
    const byCat = [...sideCats(), { id: '', name: '未分類' }, ...Object.values(FLOWS)].map((c) => [c.name, maps.map((m) => m.get(c.id) || 0)]).filter(([, a]) => a.some(Boolean)).map(([n, a]) => rowOf(n, a));
    return h`${yearNav()}<section class="card"><div class="scroll"><table><thead><tr><th>円</th>${ms.map((m) => h`<th scope="col">${Number(m.slice(5))}月</th>`)}<th scope="col">合計</th></tr></thead><tbody>${rowOf(sideName(), tot, 'sum')}${byCat}</tbody></table></div></section>`;
  },
  about() { return analysis.by('about'); },
  by(k = 'place') {
    const tx = spanTx(), none = k === 'about' ? BLANK.about : isIn() ? BLANK.payer : 'お店の記入なし', gs = groupSum(tx, (t) => t[k] || ''), base = L.positiveSum(gs);
    // 収入は、支払元の下に名目ごと、名目の下に支払元ごとの内訳を出す
    const other = k === 'about' ? 'place' : 'about', inner = (key) => { const list = isIn() ? tx.filter((t) => (t[k] || '') === key) : []; return list.some((t) => t[other]) ? groupSum(list, (t) => t[other] || '') : []; };
    return h`${spanNav()}${gs.length ? h`<section class="card"><div class="rows">${gs.map((g) => h`<div class="row"><span class="mid"><span class="t">${g.key || none}</span><span class="bar" style="display:block;--c:var(--c1)"><i style="width:${Math.max(0, L.percent(g.sum, base))}%"></i></span>${inner(g.key).map((n) => h`<span class="s wrap num">${n.key || (other === 'about' ? BLANK.about : BLANK.payer)} ${yen(n.sum)}（${n.count}件）</span>`)}</span><span class="amt num">${yen(g.sum)}<small>${g.count}件</small></span></div>`)}</div></section>` : h`<p class="empty">この期間の記録はありません。</p>`}`;
  },
};

// ---------- Claudeで過去の記録を整理する ----------
const tidyRow = (r) => [r.place, r.item].filter(Boolean).join('・');
const tidyPath = (r) => S.pathOf(r.leaf).map((id) => S.node(id).name);
const tidyShown = (list) => { const q = ui.tidy.q.trim().normalize('NFKC').toLowerCase(); return q ? list.rows.filter((r) => [r.place, r.item, ...tidyPath(r)].some((x) => x.normalize('NFKC').toLowerCase().includes(q))) : list.rows; };
const tidyParts = (list) => { const out = new Set(list.out), rows = list.rows.filter((r) => !out.has(r.id)), n = list.size; return Array.from({ length: Math.ceil(rows.length / n) }, (_, i) => rows.slice(i * n, (i + 1) * n)); };
const tidyPart = (list, i) => { const ps = tidyParts(list); return L.tidyText(ps[i], S.categories(), tidyPath, i + 1, ps.length); };
function tidyList(list) {
  const u = ui.tidy, sub = (t) => h`<p class="sub" style="margin:6px 0 12px">${t}</p>`;
  const intro = h`<section class="card"><h2>一覧を作る</h2>${sub('お店・品目・今のカテゴリの組み合わせを、重複をまとめて一覧にします。金額・日付・メモは入れません。このアプリから自動で送ることはなく、内容を確かめてからご自分でコピーして貼り付けます。')}<button class="btn ${list ? '' : 'pri'}" data-a="td-make">${list ? '今の記録で作り直す' : '一覧を作る'}</button>${list ? h`<p class="sub" style="margin-top:10px">${when(list.time)}に作成。作り直すと、前の一覧への整理案は読み込めなくなります。</p>` : ''}</section>`;
  if (!list) return intro;
  if (!list.rows.length) return h`${intro}<p class="empty">お店か品目を書いた記録がありません。</p>`;
  const out = new Set(list.out), rows = tidyShown(list), parts = tidyParts(list), on = rows.some((r) => !out.has(r.id));
  return h`${intro}
    <section class="card"><h2>送る内容を確かめる</h2>${sub(`${list.rows.length}行のうち${list.rows.length - out.size}行を送ります。知られたくない行は、押してチェックを外してください。`)}
      <div class="filters"><input type="search" data-i="td-q" value="${u.q}" placeholder="お店・品目・カテゴリで探す" aria-label="一覧を探す"></div>
      <div id="td-rows">${tidyRowsHtml(list, rows, out, on)}</div></section>
    <section class="card"><h2>コピーして送る</h2>${sub('claude.aiで新しいチャットを開き、右上のおばけのアイコンでシークレットチャットにしてから、貼り付けて送ってください。シークレットチャットの内容も、Claude側に30日ほど保管されます。')}
      ${field('1回の行数', h`<select data-i="td-size">${[100, 300, 500].map((n) => option(n, `${n}行ずつ`, list.size))}</select>`)}
      ${parts.length ? h`<div class="rows">${parts.map((p, i) => h`<div class="row td-part"><span class="mid"><span class="t">${parts.length > 1 ? `${i + 1}回目` : '全部'}（${p.length}行）</span><span class="s">${p[0].id}〜${p.at(-1).id}${u.copied.has(i) ? '　コピー済み' : ''}</span></span><button class="btn sm" data-a="td-view" data-i="${i}">${u.view === i ? '閉じる' : '全文を見る'}</button><button class="btn sm pri" data-a="td-copy" data-i="${i}">コピー</button></div>${u.view === i ? h`<pre class="td-text" tabindex="0">${tidyPart(list, i)}</pre>` : ''}`)}</div>` : h`<p class="sub">送る行がありません。</p>`}</section>`;
}
const tidyRowsHtml = (list, rows, out, on) => h`<div class="pick-bar"><button class="btn sm" data-a="td-all">${`${ui.tidy.q.trim() ? '見つかった' : 'すべての'}${rows.length}行を${on ? '外す' : '入れる'}`}</button></div>
  <div class="rows">${rows.slice(0, ui.tidy.max).map((r) => h`<button class="row pick" data-a="td-row" data-id="${r.id}" role="checkbox" aria-checked="${String(!out.has(r.id))}"><span class="ck" aria-hidden="true"></span><span class="mid"><span class="t">${tidyRow(r)}</span><span class="s">${r.id}　${tidyPath(r).join(' › ') || '未分類'}</span></span></button>`)}</div>
  ${rows.length > ui.tidy.max ? h`<button class="btn sm" style="margin-top:10px" data-a="td-more">さらに表示（残り${rows.length - ui.tidy.max}行）</button>` : ''}`;
function drawTidyRows() { const list = S.tidy(), rows = tidyShown(list), out = new Set(list.out); $('#td-rows').innerHTML = tidyRowsHtml(list, rows, out, rows.some((r) => !out.has(r.id))); }
// 貼り付けた整理案を、今の記録と突き合わせる
function tidyPlan(list, text) {
  const { rows, bad } = L.parseTidy(text), by = new Map(list.rows.map((r) => [r.id, r])), out = new Set(list.out), match = S.tidyMatches(), plan = []; let same = 0;
  for (const [id, path] of rows) {
    const r = by.get(id), line = `${id} | ${path.join(' | ')}`;
    if (!r || out.has(id)) { bad.push([line, r ? '送る内容から外した行です' : 'この一覧にない番号です']); continue; }
    const to = L.findPath(S.categories(), path), now = S.pathOf(r.leaf), ids = match(r);
    if (!to.missing.length && to.ids.join() === now.join()) { same++; continue; }
    if (!ids.length) { bad.push([line, '当てはまる記録が今はありません']); continue; }
    plan.push({ id, r, ids, from: tidyPath(r), names: [...to.names, ...to.missing], fresh: to.missing.length });
  }
  return { rows: plan, bad, same };
}
function tidyPaste(list) {
  const u = ui.tidy, p = u.plan, sub = (t) => h`<p class="sub" style="margin:6px 0 12px">${t}</p>`;
  const undo = u.undo ? h`<section class="card"><h2>直前の反映</h2>${sub(`${u.undo.count}件の記録のカテゴリを変えました。この画面を閉じたり読み込み直したりすると、元に戻せなくなります。`)}<button class="btn" data-a="td-undo">元に戻す</button></section>` : '';
  if (!list) return h`${undo}<p class="empty">先に「1. 一覧を送る」で一覧を作ってください。</p>`;
  const box = h`<section class="card"><h2>返ってきた整理案を貼り付ける</h2>${sub('何回かに分けたときは、1回分ずつでも、続けて貼り付けてもかまいません。まだ何も変わりません。')}<textarea class="td-in" data-i="td-paste" rows="7" placeholder="${`${list.rows[0]?.id || 'A1'} | 食費 | カフェ | -`}" aria-label="整理案">${u.paste}</textarea><button class="btn pri" data-a="td-read" style="margin-top:12px">内容を確かめる</button></section>`;
  if (!p) return h`${undo}${box}`;
  const on = p.rows.filter((x) => !u.off.has(x.id)), count = on.reduce((n, x) => n + x.ids.length, 0), fresh = [...new Set(on.filter((x) => x.fresh).map((x) => x.names.join(' › ')))];
  return h`${undo}${box}<section class="card"><h2>変更の確認</h2>${sub(`${p.rows.length}行の変更があります。${p.same ? `今と同じ${p.same}行は省きました。` : ''}反映しない行は、押してチェックを外してください。`)}
    ${fresh.length ? h`<p class="note">新しく作るカテゴリ: ${fresh.join('、')}</p>` : ''}
    ${p.bad.length ? h`<details class="td-bad"><summary>読み込めなかった${p.bad.length}行</summary>${p.bad.slice(0, 200).map(([l, why]) => h`<p><b>${why}</b><br>${l.slice(0, 120)}</p>`)}</details>` : ''}
    ${p.rows.length ? h`<div class="pick-bar"><button class="btn sm" data-a="td-planall">${on.length ? 'すべて外す' : 'すべて入れる'}</button></div><div class="rows">${p.rows.slice(0, u.pmax).map((x) => h`<button class="row pick" data-a="td-plan" data-id="${x.id}" role="checkbox" aria-checked="${String(!u.off.has(x.id))}"><span class="ck" aria-hidden="true"></span><span class="mid"><span class="t">${tidyRow(x.r)}</span><span class="s">${x.from.join(' › ') || '未分類'}</span><span class="to">→ ${x.names.join(' › ')}${x.fresh ? '（新規）' : ''}</span></span><span class="amt num"><small>${x.ids.length}件</small></span></button>`)}</div>
    ${p.rows.length > u.pmax ? h`<button class="btn sm" style="margin-top:10px" data-a="td-pmore">さらに表示（残り${p.rows.length - u.pmax}行）</button>` : ''}
    <button class="btn pri" style="margin-top:14px" data-a="td-apply" ${!count && 'disabled'}>選んだ${on.length}行（記録${count}件）を反映する</button>` : ''}</section>`;
}

// ---------- 保存していない変更 ----------
const HOW = { add: '追加', edit: '変更', del: '削除', join: '統合' };
function changeGroups() {
  // 設定は最初に選んだときも「変更」と呼ぶ
  const all = S.changes().map((x) => (x.kind === 'setting' && x.how === 'add' ? { ...x, how: 'edit' } : x)), kindOf = (x) => (x.kind === 'tag' ? (x.now.group ? 'mark' : 'cat') : x.kind);
  const groups = [['tx', '記録'], ['recurring', '繰り返し'], ['reminder', 'リマインド'], ['income', '収入'], ['asset', '資産・借金'], ['move', '資産・借金の動き'], ['cat', 'カテゴリ'], ['mark', '集計タグ'], ['setting', '設定']].flatMap(([k, name]) => Object.entries(HOW).map(([how, label]) => ({
    name: `${name}の${label}`, max: 30, list: all.filter((x) => x.how === how && kindOf(x) === k) })))
    .filter((g) => g.list.length);
  groups.filter((g) => g.list[0].kind === 'tx').forEach((g) => g.list.sort((a, b) => (a.now.date < b.now.date ? 1 : a.now.date > b.now.date ? -1 : 0)));
  return { groups, same: all.filter((x) => x.how === 'same').length };
}
const catNames = (t) => [t.categoryId, t.genreId, t.subId].filter(Boolean).map((id) => S.node(id)?.name).filter(Boolean).join(' › ') || '未分類';
// 見比べる項目。[項目名, 表示する文字] を同じ順で返す
const FACTS = {
  tx: (d) => { const t = S.describe(d); return [['日付', d.date?.replace(/-/g, '/')], ['金額', yen(d.amount)], ['カテゴリ', catNames(t)], ['集計タグ', L.markLabels(S.groups())(t.marks).join('、')], ['お店', d.place], ['品目', d.item], ['メモ', d.memo], ['区分', d.refund ? REFUND.wait : d.flow ? '実支出に入れない' : '実支出'], ...(d.refund || d.flow ? [] : [['支払い状況', d.due ? '未払い' : '支払済']]), ['集計', d.excluded ? '含めない' : '含める']]; },
  recurring: (d) => { const { 0: date, ...t } = FACTS.tx(d); return [...Object.values(t), ['頻度', freqLabel(d)], ['開始日', d.start], ['終了日', d.end], ['自動記録', d.active ? '有効' : '無効']]; },
  reminder: (d) => { const { 0: date, 1: amount, ...t } = FACTS.tx(d); return [['名前', d.name], ['毎月の日', d.day === 31 ? '末日' : `${d.day}日`], ...Object.values(t).slice(0, 4), ['いつから', d.start && mlabel(d.start)], ['知らせる', d.active ? '有効' : '無効']]; },
  tag: (d) => [['名前', d.name], ['アイコン', d.icon], ['場所', S.node(d.parent)?.name || groupName(d.parent)], ['並び順', String((d.order ?? 0) + 1)], ['入力画面', d.hidden ? '出さない' : '出す'], ['集計タグ', (d.marks || []).map(groupName).filter(Boolean).join('、')]],
  setting: (d) => [['年の区切り', d.value === 'fiscal' ? '年度' : '暦年']],
};
function changeRow({ id, kind, how, now, was }) {
  if (W.facts[kind]) { const f = W.facts[kind], was0 = how === 'edit' && was ? f(was) : null; return h`<div class="row"><span class="mid"><span class="t">${W.changeTitle(kind, now)}</span><span class="s">${now.date?.replace(/-/g, '/')}</span>${was0 ? f(now).map(([k, v], i) => ((was0[i][1] || '') !== (v || '') ? h`<span class="diff"><b>${k}</b> <del>${was0[i][1] || 'なし'}</del> → <ins>${v || 'なし'}</ins></span>` : '')) : ''}</span>${now.amount !== undefined ? h`<span class="amt num">${yen(now.amount)}</span>` : ''}</div>`; }
  if (id === 'setting-start') return h`<div class="row"><span class="mid"><span class="t">預金・現金のはじめの設定</span></span><span class="amt num">${yen(now.value.cash)}</span></div>`;
  if (id.startsWith('setting-slip-')) return h`<div class="row"><span class="mid"><span class="t">${id.slice(13)}年の源泉徴収票の額（今は使いません）</span></span><span class="amt num">${yen(now.value.pay)}</span></div>`;
  if (id === 'setting-rate') return h`<div class="row"><span class="mid"><span class="t">見込みの税率: ${now.value}%</span></span></div>`;
  if (now.skip) return h`<div class="row"><span class="mid"><span class="t">${S.reminders().find((r) => r.id === now.of)?.name || '削除したリマインド'}</span><span class="s">${mlabel(now.ym)}分を「なし」か「入力済み」にする印</span></span></div>`;
  const facts = FACTS[kind] || (() => []), old = how === 'edit' && was ? facts(was) : [];
  const lines = facts(now).map(([k, v], i) => (old.length && (old[i][1] || '') !== (v || '') ? h`<span class="diff"><b>${k}</b> <del>${old[i][1] || 'なし'}</del> → <ins>${v || 'なし'}</ins></span>` : '')).filter(Boolean);
  if (kind === 'tag' && old.length && L.colorOf(id, was.color) !== L.colorOf(id, now.color)) lines.push(h`<span class="diff"><b>色</b> <i class="sw" style="--c:var(--c${L.colorOf(id, was.color)})"></i> → <i class="sw" style="--c:var(--c${L.colorOf(id, now.color)})"></i></span>`);
  if (id === 'setting-refundOnce') return h`<div class="row"><span class="mid"><span class="t">出張の記録をまとめて「立替払い」にした印</span></span></div>`;
  if (id.startsWith('setting-trip-')) { const t = S.txs().find((x) => x.id === id.slice(13)); return h`<div class="row"><span class="mid"><span class="t wrap">出張の記録を「${now.value === 'lent' ? '立替払い' : '実支出のまま'}」に決めた印</span>${t ? h`<span class="s">${t.date.replace(/-/g, '/')}　${catNames(t)}</span>` : ''}</span>${t ? h`<span class="amt num">${yen(t.amount)}</span>` : ''}</div>`; }
  if (id === 'setting-lentCash') return h`<div class="row"><span class="mid"><span class="t">立替払いの数え方: 現金収支に${now.value ? '含める' : '含めない'}</span></span></div>`;
  if (id === 'setting-giftOut') return h`<div class="row"><span class="mid"><span class="t">仕送り: ${now.value ? '含めない' : '含める'}</span></span></div>`;
  if (id === 'setting-refundFee') return h`<div class="row"><span class="mid"><span class="t">参加費の記録をまとめて「立替払い」にした印</span></span></div>`;
  if (id === 'setting-loanSeen' || id === 'setting-loanKeep') return h`<div class="row"><span class="mid"><span class="t wrap">${id === 'setting-loanSeen' ? '借入を「奨学金 › 貸与型」に移した知らせを確認した印' : '奨学金の返済と思われる支出を、支出のまま残すことにした印'}</span></span></div>`;
  if (id === 'setting-slipKeep') return h`<div class="row"><span class="mid"><span class="t wrap">源泉徴収票との差として足した給与を残すことにした印</span></span></div>`;
  if (id === 'setting-backKeep') return h`<div class="row"><span class="mid"><span class="t">以前の「立替の戻り」を残すことにした印</span></span></div>`;
  if (id === 'setting-fuelOnce') return h`<div class="row"><span class="mid"><span class="t">ガソリンの記録を車とバイクに分け終えた印</span></span></div>`;
  if (kind === 'setting') return h`<div class="row"><span class="mid"><span class="t">年の区切り: ${facts(now)[0][1]}</span></span></div>`;
  if (kind === 'tag') { const up = S.node(now.parent)?.name || groupName(now.parent); return h`<div class="row"><span class="mid"><span class="t">${now.group ? '#' : now.icon ? `${now.icon} ` : ''}${now.name}</span>${up && h`<span class="s">${now.group ? '#' : ''}${up}の中</span>`}${lines}</span></div>`; }
  const t = S.describe(now);
  return h`<div class="row">${catIcon(S.catMap().get(t.categoryId))}<span class="mid"><span class="t">${now.name || [now.place, now.item, now.memo].filter(Boolean).join('・') || catNames(t)}</span><span class="s">${kind === 'tx' ? now.date.replace(/-/g, '/') : kind === 'reminder' ? `毎月${now.day === 31 ? '末日' : `${now.day}日`}` : freqLabel(now)}　${catNames(t)}</span>${lines}</span>${kind === 'reminder' ? '' : h`<span class="amt num">${yen(now.amount)}</span>`}</div>`;
}

// ---------- シート（入力・編集） ----------
let form = null; // { kind, ... }
function openSheet(f) { form = f; autoRefund(f); drawSheet(); if (!sheet.open) sheet.showModal(); fitMemo(); $('.sh-body', sheet).scrollTop = 0; if (!touch) $('[autofocus]', sheet)?.focus(); }
function closeSheet() { form = null; if (sheet.open) sheet.close(); }
function drawSheet() {
  const top = $('.sh-body', sheet)?.scrollTop || 0;
  sheet.innerHTML = sheets[form.kind](form);
  fitMemo(); $('.sh-body', sheet).scrollTop = top;
}
const shell = (title, body, foot, submit = '保存') => h`<div class="sh-head"><button data-a="close">閉じる</button><h2>${title}</h2>${submit ? h`<button data-a="submit">${submit}</button>` : h`<span></span>`}</div><div class="sh-body">${body}</div>${foot || ''}`;
// メモは改行して何行でも書ける。書いた分だけ欄を広げる
const memoInput = (v) => h`<textarea data-f="memo" rows="1" placeholder="任意（改行できます）" autocomplete="off">${raw(`\n${h`${v}`}`)}</textarea>`;
const fitMemo = () => { const el = $('textarea[data-f=memo]', sheet); if (el) { el.style.height = 'auto'; el.style.height = `${el.scrollHeight}px`; } };
const field = (label, inner) => h`<label class="field"><span>${label}</span>${inner}</label>`;
function amountBox(f) {
  return h`<div class="amount ${f.pad ? 'on' : ''}"><span>¥</span><input data-f="expr" data-amount value="${f.expr}" placeholder="0" aria-label="金額" autocomplete="off" ${touch ? raw('readonly inputmode="none"') : raw('inputmode="decimal" autofocus')}></div><p class="amount-calc sub num" id="calc">${calcText(f)}</p>`;
}
const calcText = (f) => { const v = L.calc(f.expr); return /[+\-*/×÷−xX]/.test(f.expr.replace(/^[-−]/, '')) && v !== null ? `= ${yen(v)}` : ''; };
const padKeys = () => h`<div class="pad">${[...'789÷456×123−'].map((k) => key(k))}${key('0')}${key('00')}${key('⌫')}${key('+')}<button class="ok" style="grid-column:1/-1" data-a="pad" data-v="ok">金額を決定</button></div>`;
const key = (k) => h`<button data-a="pad" data-v="${k}" class="${'÷×−+'.includes(k) ? 'op' : ''}" aria-label="${k === '⌫' ? '1文字消す' : k}">${k}</button>`;
function catPicker(f) {
  const cats = (f.kind === 'income' ? S.earns() : S.categories()).filter((c) => !c.hidden || c.id === f.categoryId), c = S.catMap().get(f.categoryId), subs = S.node(f.genreId)?.kids || [];
  return h`<div class="cats">${cats.map((x) => h`<button data-a="pick-cat" data-id="${x.id}" aria-pressed="${String(x.id === f.categoryId)}">${catIcon(x)}<span>${x.name}</span></button>`)}</div>${c?.genres?.length ? h`<div class="chips">${c.genres.map((g) => h`<button data-a="pick-genre" data-id="${g.id}" aria-pressed="${String(g.id === f.genreId)}">${g.name}</button>`)}</div>` : ''}${subs.length ? h`<div class="chips subs" role="group" aria-label="小カテゴリ">${subs.map((x) => h`<button data-a="pick-sub" data-id="${x.id}" aria-pressed="${String(x.id === f.subId)}">${x.name}</button>`)}</div>` : ''}`;
}
const recent = (k) => [...new Set(S.txs().slice(0, 1500).map((t) => t[k]).filter(Boolean))].slice(0, 60);
// 記録に付く集計タグ。カテゴリから付いている分は、はじめから選ばれている
const catMarks = (f) => S.marksOn([f.categoryId, f.genreId, f.subId]);
const marksNow = (f) => S.effective([f.categoryId, f.genreId, f.subId], f.own, f.off);
const markOn = (f, id) => marksNow(f).includes(id);
// 親のタグが付いているときだけ、その下の個別のタグを並べる
const markPicker = (f) => {
  const on = marksNow(f), gs = S.groups().filter((g) => !g.hidden || on.includes(g.id)), chip = (g) => h`<button data-a="mk-toggle" data-id="${g.id}" aria-pressed="${String(on.includes(g.id))}">#${g.name}</button>`;
  const kids = (g) => gs.filter((x) => x.parent === g.id), tops = gs.filter((g) => !g.parent);
  return gs.length ? h`<div class="field marks"><span>集計タグ</span><div><div class="chips" role="group" aria-label="集計タグ">${tops.map(chip)}</div>${tops.filter((g) => on.includes(g.id) && kids(g).length).map((g) => h`<div class="chips subs" role="group" aria-label="${g.name}の個別のタグ">${kids(g).map(chip)}</div>`)}</div></div>` : '';
};
// 税金や社会保険料の還付は、支出のマイナスとして記録する。金額の前に−を付けるだけ
const minus = (f) => /^[-−]/.test(f.expr) && (L.calc(f.expr) ?? -1) < 0;
const taxBack = (f) => (f.categoryId === 'k16' ? h`<div class="field marks"><span>払った・還付</span><div class="chips" role="group" aria-label="払った・還付">${[['', '払った'], ['1', '還付（戻ってきた）']].map(([v, l]) => h`<button data-a="tax-back" data-v="${v}" aria-pressed="${String(minus(f) === !!v)}">${l}</button>`)}</div></div>` : '');
const goods = (f, where = 'お店') => h`${field(where, h`<input data-f="place" value="${f.place || ''}" list="places" placeholder="任意" autocomplete="off"><datalist id="places">${recent('place').map((p) => h`<option value="${p}">`)}</datalist>`)}${field('品目', h`<input data-f="item" value="${f.item || ''}" list="items" placeholder="任意" autocomplete="off"><datalist id="items">${recent('item').map((p) => h`<option value="${p}">`)}</datalist>`)}`;

const common = (f) => h`${catPicker(f)}${markPicker(f)}
  ${goods(f)}`;
const LEVEL = ['', '大カテゴリ', '中カテゴリ', '小カテゴリ'], KEYS = ['', 'categoryId', 'genreId', 'subId'];
const option = (v, l, cur) => h`<option value="${v}" ${v === cur && 'selected'}>${l}</option>`;
// カテゴリを移すときに影響する記録。絞り込んで選び、記録ごとに別の移し先を付けられる
// そのカテゴリと同じ側（支出か収入）の、大カテゴリと記録
const catsOf = (id) => (S.isEarn(id) ? S.earns() : S.categories());
const recsOf = (id) => (S.isEarn(id) ? S.incomes().map((t) => ({ ...t, place: t.payer || '', item: t.about || '' })) : S.txs());
const affected = (f) => recsOf(f.id).filter((t) => t[KEYS[f.level]] === f.id);
const shown = (f) => affected(f).filter((t) => !f.by || (f.by[0] === 'p' ? t.place : t[KEYS[f.level + 1]]) === f.by.slice(1));
const pathName = (ids) => { const p = ids.filter(Boolean).map((id) => S.node(id)); return `${p[0].icon} ${p.map((n) => n.name).join(' › ')}`; };
function pickList(f) {
  const all = affected(f), list = shown(f), low = KEYS[f.level + 1];
  if (!all.length) return '';
  const count = (key) => [...all.reduce((m, t) => (key(t) ? m.set(key(t), (m.get(key(t)) || 0) + 1) : m), new Map())].sort((a, b) => b[1] - a[1]);
  const opts = (kids) => kids.filter((n) => n.id !== f.id && !S.isLoan(n.id)).map((n) => [n.id, n.name]), cat = S.node(f.pickCat), mid = S.node(f.pickGenre), lows = low ? count((t) => t[low]) : [];
  const sel = (k, label, list) => h`<select data-f="${k}" data-redraw aria-label="${label}">${option('', k === 'pickCat' ? '大カテゴリを選ぶ' : `${label}なし`, f[k])}${list.map(([v, l]) => option(v, l, f[k]))}</select>`;
  return h`<h2 style="margin:22px 0 4px">記録ごとに移し先を選ぶ</h2><p class="sub">選ばなかった記録は、上の移し先になります。${f.picks.size ? `いま${f.picks.size}件に別の移し先を付けています。` : ''}</p>
    ${field('絞り込み', h`<select data-f="by" data-redraw>${option('', `すべて（${all.length}件）`, f.by)}${lows.length ? h`<optgroup label="${LEVEL[f.level + 1]}">${lows.map(([g, n]) => option(`g${g}`, `${S.node(g).name}（${n}件）`, f.by))}</optgroup>` : ''}<optgroup label="${S.isEarn(f.id) ? '支払元' : 'お店'}">${count((t) => t.place).map(([p, n]) => option(`p${p}`, `${p}（${n}件）`, f.by))}</optgroup></select>`)}
    <div class="pick-bar"><button class="btn sm" data-a="pick-all">${list.length && list.every((t) => f.sel.has(t.id)) ? '選択を外す' : `${f.by ? 'この' : 'すべての'}${list.length}件を選ぶ`}</button></div>
    <div class="rows">${list.slice(0, f.max).map((t) => { const g = low && S.node(t[low]), p = f.picks.get(t.id); return h`<button class="row pick" data-a="pick" data-id="${t.id}" role="checkbox" aria-checked="${String(f.sel.has(t.id))}"><span class="ck" aria-hidden="true"></span><span class="mid"><span class="t">${[t.place, t.item, t.memo].filter(Boolean).join('・') || '記入なし'}</span><span class="s">${t.date.replace(/-/g, '/')}${g ? `　${g.name}` : ''}</span>${p ? h`<span class="to">→ ${pathName(p)}</span>` : ''}</span><span class="amt num">${yen(t.amount)}</span></button>`; })}</div>
    ${list.length > f.max ? h`<button class="btn sm" style="margin-top:10px" data-a="pick-more">さらに表示（残り${list.length - f.max}件）</button>` : ''}
    ${f.sel.size ? h`<div class="pick-to"><b>選んだ${f.sel.size}件の移し先</b><div>${sel('pickCat', '大カテゴリ', catsOf(f.id).filter((c) => c.id !== f.id).map((c) => [c.id, `${c.icon} ${c.name}`]))}${cat ? sel('pickGenre', '中カテゴリ', opts(cat.kids)) : ''}</div>${mid && opts(mid.kids).length ? h`<div>${sel('pickSub', '小カテゴリ', opts(mid.kids))}</div>` : ''}
      <div>${[...f.sel].some((id) => f.picks.has(id)) ? h`<button class="btn sm" data-a="pick-clear">上の移し先に戻す</button>` : ''}<button class="btn sm pri" data-a="pick-set" ${!cat && 'disabled'}>この移し先にする</button></div></div>` : ''}`;
}
// 移し先の初期値。別の親へは名前のまま移し、同じ親の中ではまとめて削除する
const KEEP = 'keep', NONE = 'none';
function destDefaults(f, changed) {
  const n = S.node(f.id), [, m0] = n.path;
  if (changed === 'toCat') f.toGenre = f.level === 1 || (f.level === 2 && f.toCat !== n.path[0]) ? KEEP : NONE;
  if (changed !== 'toSub') f.toSub = f.level === 2 && ![KEEP, NONE].includes(f.toGenre) ? KEEP : f.level === 3 && ![m0, NONE].includes(f.toGenre) ? KEEP : NONE;
}
// 選んだ移し先を、保存の処理に渡す形にする
function destOf(f) {
  const mid = ![KEEP, NONE].includes(f.toGenre) && f.toGenre, sub = mid && ![KEEP, NONE].includes(f.toSub) && f.toSub;
  if (!f.toCat) return {};
  if (sub) return { into: sub };
  if (mid) return f.toSub === KEEP ? (f.level === 3 ? { under: mid } : { into: mid, keepKids: true }) : { into: mid };
  if (f.toGenre === KEEP) return f.level === 1 ? { into: f.toCat, keepKids: true } : { under: f.toCat };
  return { into: f.toCat };
}
function openShift(id, count) {
  const n = S.node(id), level = n.path.length, first = catsOf(id).find((c) => c.id !== id);
  const f = { kind: 'shift', id, level, count, by: '', max: 50, picks: new Map(), sel: new Set(), pickCat: '', pickGenre: '', pickSub: '', toCat: level > 1 ? n.path[0] : count ? first.id : '', toGenre: level === 1 ? KEEP : level === 3 ? n.path[1] : NONE };
  destDefaults(f); openSheet(f);
}

const EMOJI = [...new Intl.Segmenter('ja').segment('🍚🍞🥬🍱☕🍰🍻🧻🧴🧹🐶👶🚃🚌🚗✈️⛽🅿️👕💄💇👟💊🏥📱💻🌐📮💡🚰🔥🏠🛋️🔧📚🎓✏️🎮🎬🎵🎨⚽🎁💐🙏🧾🏦💴💰💼🤝📥📦🏷️')].map((x) => x.segment);
// 下の階層のカテゴリの一覧（名前の変更・並べ替え・追加）
const kidRows = (f, level) => h`<h2 style="margin:18px 0 4px">${LEVEL[level]}</h2>${f.genres.map((g, i) => h`<div class="g-row"><input data-g="${i}" value="${g.name}" placeholder="名前" aria-label="${LEVEL[level]}の名前"><button class="mv" data-a="g-move" data-i="${i}" data-n="-1" aria-label="上へ" ${i === 0 && 'disabled'}>↑</button><button class="mv" data-a="g-move" data-i="${i}" data-n="1" aria-label="下へ" ${i === f.genres.length - 1 && 'disabled'}>↓</button><button class="btn sm" data-a="g-open" data-i="${i}">${level === 2 ? `編集${g.subs?.length ? `（小${g.subs.length}）` : ''}` : '移動・削除'}</button></div>`)}<button class="btn sm" style="margin-top:12px" data-a="g-add">${LEVEL[level]}を追加</button>`;
// 次に確かめる出張の記録。「1つ前に戻す」の直後は、その記録に戻る
const tripNow = (f) => { const left = S.tripTargets(); return left.find((t) => t.id === f.at) || left.find((t) => !f.skip.has(t.id)); };
const sheets = {
  tx(f) {
    return shell(f.title || (f.id || f.over ? '記録を編集' : '入力'), h`${f.id || f.newId || f.over ? '' : W.kindSeg('tx')}${amountBox(f)}${dateInput(f)}${W.splitPick(f)}${common(f)}${taxBack(f)}
      ${field('メモ', memoInput(f.memo))}`,
    f.pad ? padKeys() : h`<div class="sh-foot">${f.id ? h`<button class="btn danger" data-a="del-tx">削除</button><button class="btn" data-a="dup-tx">複製</button>` : f.newId || f.over ? '' : h`<button class="btn" data-a="submit" data-next="1">保存して続ける</button>`}<button class="btn pri" data-a="submit">保存</button></div>`);
  },
  rec(f) {
    return shell(f.id ? '繰り返しを編集' : '繰り返しを追加', h`${amountBox(f)}
      ${field('頻度', h`<select data-f="freq" data-redraw>${[['monthly', '毎月'], ['weekly', '毎週'], ['yearly', '毎年']].map(([v, l]) => h`<option value="${v}" ${v === f.freq && 'selected'}>${l}</option>`)}</select>`)}
      ${f.freq === 'yearly' ? field('月', h`<select data-f="month">${Array.from({ length: 12 }, (_, i) => h`<option value="${i + 1}" ${Number(f.month) === i + 1 && 'selected'}>${i + 1}月</option>`)}</select>`) : ''}
      ${f.freq === 'weekly' ? field('曜日', h`<select data-f="weekday"><option value="${WEEKDAYS}" ${f.weekday === WEEKDAYS && 'selected'}>月曜〜金曜</option>${[...'日月火水木金土'].map((w, i) => h`<option value="${i}" ${Number(f.weekday) === i && 'selected'}>${w}曜日</option>`)}</select>`) : field('日', h`<select data-f="day">${Array.from({ length: 31 }, (_, i) => h`<option value="${i + 1}" ${Number(f.day) === i + 1 && 'selected'}>${i === 30 ? '末日' : `${i + 1}日`}</option>`)}</select>`)}
      ${field('開始日', h`<input type="date" data-f="start" value="${f.start}">`)}${field('終了日', h`<input type="date" data-f="end" value="${f.end || ''}">`)}${common(f)}${field('メモ', memoInput(f.memo))}
      ${field('自動記録', h`<span style="display:flex;align-items:center;gap:10px"><input type="checkbox" data-f="active" ${f.active && 'checked'}>有効にする</span>`)}<p class="sub" style="margin-top:10px">開始日が過去のときは、今日までの分もまとめて記録します。変更はこれから記録する分に反映されます。</p>`,
    f.pad ? padKeys() : f.id && h`<div class="sh-foot"><button class="btn danger" data-a="del-rec">削除</button></div>`);
  },
  cat(f) {
    return shell(f.id ? '大カテゴリを編集' : '大カテゴリを追加', h`${field('名前', h`<input data-f="name" value="${f.name}" ${f.id ? '' : raw('autofocus')}>`)}${field('アイコン', h`<input data-f="icon" value="${f.icon}" placeholder="絵文字を1つ">`)}
      <div class="emojis">${EMOJI.map((e) => h`<button data-a="emoji" data-v="${e}" aria-label="アイコン ${e}" aria-pressed="${String(f.icon === e)}">${e}</button>`)}</div>
      <div class="field"><span>色</span><div class="swatches">${[...(L.COLORS.includes(f.color) ? [] : [f.color]), ...L.COLORS].map((n) => h`<button data-a="color" data-v="${n}" style="--c:var(--c${n})" aria-label="色${n}" aria-pressed="${String(f.color === n)}"></button>`)}</div></div>
      ${field('表示', h`<span style="display:flex;align-items:center;gap:10px"><input type="checkbox" data-f="hidden" ${f.hidden && 'checked'}>入力画面に出さない</span>`)}
      ${kidRows(f, 2)}`,
    f.id ? h`<div class="sh-foot"><button class="btn" data-a="move" data-n="-1">上へ</button><button class="btn" data-a="move" data-n="1">下へ</button><button class="btn danger" data-a="del-cat">統合・削除</button></div>` : '');
  },
  mid(f) {
    return shell('中カテゴリを編集', h`${field('大カテゴリ', h`<span>${S.node(f.catId).icon} ${S.node(f.catId).name}</span>`)}${field('名前', h`<input data-f="name" value="${f.name}">`)}${kidRows(f, 3)}`,
      h`<div class="sh-foot"><button class="btn" data-a="mid-back">大カテゴリへ戻る</button><button class="btn danger" data-a="mid-shift">移動・削除</button></div>`);
  },
  // 集計タグの名前と、付けるカテゴリ
  group(f) {
    const tops = S.groups().filter((g) => !g.parent && g.id !== f.id), kids = S.groups().filter((g) => f.id && g.parent === f.id);
    const row = (n, level, up) => { const on = f.cats.has(n.id), kids = n.kids.length > 0, open = f.open.has(n.id); return h`<div class="mk-row" style="--lv:${level}"><button class="row pick" data-a="mk-cat" data-id="${n.id}" role="checkbox" aria-checked="${String(on || up)}" ${up && 'disabled'}><span class="ck" aria-hidden="true"></span><span class="mid"><span class="t">${level ? '' : `${n.icon} `}${n.name}</span></span></button>${kids ? h`<button class="btn sm" data-a="mk-open" data-id="${n.id}" aria-expanded="${String(open)}">${open ? '閉じる' : '中を見る'}</button>` : ''}</div>${open ? n.kids.map((k) => row(k, level + 1, up || on)) : ''}`; };
    return shell(`${f.parent ? '個別のタグ' : '集計タグ'}を${f.id ? '編集' : '追加'}`, h`${field('名前', h`<input data-f="name" value="${f.name}" placeholder="${f.parent ? '例: 1号車、京都旅行' : '例: 税金'}" ${f.id ? '' : raw('autofocus')}>`)}${tops.length && !kids.length ? field('親のタグ', h`<select data-f="parent" data-redraw>${option('', 'なし', f.parent)}${tops.map((g) => option(g.id, `#${g.name}`, f.parent))}</select>`) : ''}${field('表示', h`<span style="display:flex;align-items:center;gap:10px"><input type="checkbox" data-f="hidden" ${f.hidden && 'checked'}>入力画面に出さない</span>`)}${f.parent ? h`<p class="sub" style="margin-top:10px">この個別のタグを付けた記録は、「#${groupName(f.parent)}」にも自動で数えます。削除すると、「#${groupName(f.parent)}」だけが付いた記録になります。</p>` : ''}${f.id && !f.parent ? h`<h2 style="margin:18px 0 4px">個別のタグ</h2><p class="sub">車1台ずつ、旅行1回ずつのように、「#${f.name}」の中を分けて集計できます。${kids.length ? `今は${kids.map((k) => k.name).join('・')}があります。` : ''}</p><button class="btn sm" style="margin-top:10px" data-a="mk-new" data-id="${f.id}">個別のタグを追加</button>` : ''}<h2 style="margin:18px 0 4px">付けるカテゴリ</h2><p class="sub">選んだカテゴリの下にある、これまでとこれからの記録すべてに付きます。選ばずに、記録1件ずつに付けることもできます。</p><div class="rows">${S.categories().map((c) => row(S.node(c.id), 0, false))}</div>`,
      f.id && h`<div class="sh-foot"><button class="btn danger" data-a="mk-del">削除</button><button class="btn pri" data-a="submit">保存</button></div>`);
  },
  // 出張の記録を1件ずつ見て、立替払いか実支出かを決める
  trip(f) {
    const left = S.tripTargets(), t = tripNow(f), back = f.done.length ? h`<button class="btn" data-a="trip-undo">1つ前に戻す</button>` : '';
    f.shown = performance.now();
    if (!t) return shell('出張の記録を確かめる', left.length ? h`<p style="margin:24px 0 8px"><b>「あとで決める」にした記録が${left.length.toLocaleString()}件あります。</b></p><p class="sub">今は実支出のまま変わっていません。閉じても、ホームのお知らせから続けられます。</p>` : h`<p style="margin:24px 0 8px"><b>すべて決めました。</b></p><p class="sub">あとから変えるときは、記録の編集画面で区分を選び直してください。</p>`,
      h`<div class="sh-foot">${back}${left.length ? h`<button class="btn pri" data-a="trip-again">続けて決める</button>` : h`<button class="btn pri" data-a="close">閉じる</button>`}</div>`, '');
    const marks = L.markLabels(S.groups())(t.marks), line = (k, v) => v && h`<div class="tr"><dt>${k}</dt><dd>${v}</dd></div>`;
    return shell('出張の記録を確かめる', h`<p class="sub num" style="margin:10px 0 0">残り${left.length.toLocaleString()}件${f.count ? `（今回${f.count.toLocaleString()}件を決めました）` : ''}</p>
      <p class="trip-amt num">${yen(t.amount)}</p>
      <dl class="trip">${line('日付', `${t.date.slice(0, 4)}年${fulldate(t.date).replace(/^\d+年/, '')}`)}${line('カテゴリ', catNames(t))}${line('お店', t.place || 'なし')}${line('品目', t.item)}${line('メモ', t.memo || 'なし')}${line('集計タグ', marks.map((x) => `#${x}`).join(' '))}${line('集計', t.excluded ? '集計に含めない' : '')}</dl>
      <p class="sub" style="margin-top:14px">会社などからあとで戻る支出は「立替払い」です。選ぶまでは、今のまま変わりません。</p>`,
      h`<div class="sh-foot wrap"><button class="btn" data-a="trip-pick" data-v="real" data-id="${t.id}">実支出のまま</button><button class="btn pri" data-a="trip-pick" data-v="lent" data-id="${t.id}">立替払いにする</button>${back}<button class="btn" data-a="trip-pick" data-v="later" data-id="${t.id}">あとで決める</button></div>`, '');
  },
  fuel(f) {
    const n = f.car.length + f.bike.length + f.picks.size, line = (name, list) => h`<div class="row"><span class="mid"><span class="t">ガソリン › ${name}</span></span><span class="amt num">${yen(list.reduce((s, t) => s + t.amount, 0))}<small>${list.length.toLocaleString()}件</small></span></div>`;
    return shell('ガソリンを車とバイクに分ける', h`${f.car.length + f.bike.length ? h`<h2 style="margin:14px 0 4px">集計タグから分ける記録</h2><div class="rows">${line('車', f.car)}${line('バイク', f.bike)}</div>` : ''}
      ${f.rest.length ? h`<h2 style="margin:18px 0 4px">タグでは決められない記録（${f.rest.length.toLocaleString()}件）</h2><p class="sub">「車」と「バイク」のどちらのタグもないか、両方が付いています。選ばなかった記録は、小カテゴリなしのまま残ります。</p><div class="rows">${f.rest.slice(0, f.max).map((t) => h`<div class="row fuel"><span class="mid"><span class="t">${fulldate(t.date)}　<b class="num">${yen(t.amount)}</b></span><span class="s">${[t.place, t.item, t.memo].filter(Boolean).join('・')}</span>${t.marks.length ? h`<span class="s tags">${L.markLabels(S.groups())(t.marks).map((x) => `#${x}`).join(' ')}</span>` : ''}</span><span class="chips">${[['car', '車'], ['bike', 'バイク']].map(([v, l]) => h`<button data-a="fuel-pick" data-id="${t.id}" data-v="${v}" aria-pressed="${String(f.picks.get(t.id) === v)}">${l}</button>`)}</span></div>`)}</div>${f.rest.length > f.max ? h`<button class="btn sm" data-a="fuel-more">さらに表示（残り${(f.rest.length - f.max).toLocaleString()}件）</button>` : ''}` : ''}
      <p class="sub" style="margin-top:14px">金額・日付・個別のタグは変わりません。もう一方の端末には、ファイルの受け渡しで反映されます。</p>`,
      h`<div class="sh-foot"><button class="btn pri" data-a="submit" ${!n && 'disabled'}>${n.toLocaleString()}件を分ける</button></div>`, '');
  },
  // カテゴリの移動・統合・削除
  shift(f) {
    const n = S.node(f.id), lv = LEVEL[f.level], to = S.node(f.toCat), mid = S.node(f.toGenre), same = (id) => (n.path.includes(id) ? '（今と同じ）' : '');
    const d = destOf(f), stays = !!d.under, kids = n.kids.length > 0, down = LEVEL.slice(f.level + 1).join('・');
    const mids = to ? [f.level === 1 || (f.level === 2 && f.toCat !== n.path[0]) ? [KEEP, f.level === 1 ? '中・小カテゴリごと移す' : `「${n.name}」のまま移す`] : '', [NONE, '中カテゴリなし'], ...to.kids.filter((x) => x.id !== n.id).map((x) => [x.id, `${x.name}${f.level === 3 ? same(x.id) : ''}`])].filter(Boolean) : [];
    const subs = mid ? [f.level === 2 && kids ? [KEEP, '小カテゴリごと移す'] : f.level === 3 && mid.id !== n.path[1] ? [KEEP, `「${n.name}」のまま移す`] : '', [NONE, '小カテゴリなし'], ...mid.kids.filter((x) => x.id !== n.id).map((x) => [x.id, x.name])].filter(Boolean) : [];
    const keeps = d.under || d.keepKids;
    return shell(`${lv}の${f.level === 1 ? '統合' : '移動'}・削除`, h`<p style="margin:14px 0"><b>${n.name}</b>${f.count ? `の記録${f.count}件を、次のカテゴリに移します。記録は消えません。` : 'を使っている記録はありません。'}</p>
      ${field('大カテゴリ', h`<select data-f="toCat" data-redraw>${f.level > 1 || f.count ? '' : option('', '移さずに削除', f.toCat)}${catsOf(n.id).filter((c) => c.id !== n.id).map((c) => option(c.id, `${c.icon} ${c.name}${same(c.id)}`, f.toCat))}</select>`)}
      ${to ? field('中カテゴリ', h`<select data-f="toGenre" data-redraw>${mids.map(([v, l]) => option(v, l, f.toGenre))}</select>`) : ''}
      ${subs.length > 1 || (mid && f.level === 3) ? field('小カテゴリ', h`<select data-f="toSub" data-redraw>${subs.map(([v, l]) => option(v, l, f.toSub === KEEP && !subs.some(([x]) => x === KEEP) ? NONE : f.toSub))}</select>`) : ''}
      <p class="sub" style="margin-top:12px">${keeps ? '移し先に同じ名前のカテゴリがあるときは、1つにまとめます。' : ''}${stays ? 'これまでの記録も、新しい場所で表示・集計します。' : `「${n.name}」はカテゴリの一覧から消えます。`}${kids && !keeps ? `中にある${down}も消えます。` : ''}</p>${f.count ? pickList(f) : ''}`,
    h`<div class="sh-foot"><button class="btn" data-a="close">やめる</button><button class="btn pri" data-a="shift-do">${stays ? '移動する' : f.level === 1 && to ? '統合して削除' : f.count ? 'まとめて削除' : '削除する'}</button></div>`, '');
  },
  // 離れた月や年へ移る。記録のない月は薄く出す
  when(f) {
    const all = [...S.txs(), ...S.incomes()], months = new Set(all.map((t) => t.date.slice(0, 7))), yearly = f.mode === 'year', cur = yearly ? ui.year : ui.period, now = yearly ? L.yearOf(curPeriod(), firstMonth()) : curPeriod();
    const yearAt = (ym) => (yearly ? L.yearOf(ym, firstMonth()) : Number(ym.slice(0, 4))), has = new Set([...months].map(yearAt)), low = Math.min(yearAt(curPeriod()), f.year, ...has), high = Math.max(yearAt(curPeriod()), f.year, ...has);
    const years = Array.from({ length: high - low + 1 }, (_, i) => high - i), cell = (v, l, on) => h`<button data-a="when-go" data-v="${v}" class="${on ? '' : 'none'} ${v === now ? 'now' : ''}" aria-pressed="${String(v === cur)}">${l}</button>`;
    return shell(yearly ? '年を選ぶ' : '月を選ぶ', yearly ? h`<div class="when">${years.map((y) => cell(y, yearName(y), has.has(y)))}</div>` : h`<div class="period"><button data-a="when-year" data-v="${f.year - 1}" aria-label="前の年">${icon('left')}</button><select data-f="year" data-redraw aria-label="年">${years.map((y) => h`<option value="${y}" ${y === Number(f.year) && 'selected'}>${y}年</option>`)}</select><button data-a="when-year" data-v="${f.year + 1}" aria-label="次の年">${icon('right')}</button></div>
      <div class="when">${Array.from({ length: 12 }, (_, i) => { const ym = `${f.year}-${String(i + 1).padStart(2, '0')}`; return cell(ym, `${i + 1}月`, months.has(ym)); })}</div>`,
    h`<div class="sh-foot"><button class="btn" data-a="when-go" data-v="${now}">${yearly ? `今年${firstMonth() === 1 ? '' : '度'}` : '今月'}へ</button></div>`, '');
  },
  // 毎月の入力のリマインド
  rem(f) {
    const cur = curPeriod(), next = L.addMonths(cur, 1), starts = [...new Set([f.start0, cur, next].filter(Boolean))].sort();
    return shell(f.id ? 'リマインドを編集' : 'リマインドを追加', h`${field('名前', h`<input data-f="name" value="${f.name}" placeholder="例: 電気料金" autocomplete="off" ${f.id ? '' : raw('autofocus')}>`)}
      ${field('毎月の日', h`<select data-f="day">${Array.from({ length: 31 }, (_, i) => option(String(i + 1), i === 30 ? '末日' : `${i + 1}日`, String(f.day)))}</select>`)}
      ${field('いつから', h`<select data-f="start">${starts.map((ym) => option(ym, `${mlabel(ym)}分から${ym === cur ? '（今月）' : ym === next ? '（来月）' : ''}`, f.start))}</select>`)}${common(f)}
      ${field('知らせる', h`<span style="display:flex;align-items:center;gap:10px"><input type="checkbox" data-f="active" ${f.active && 'checked'}>有効にする</span>`)}
      <p class="sub" style="margin-top:10px">その日が来ると、金額を入力するまでホームに表示します。ここで選んだカテゴリやお店は、入力画面にはじめから入ります。</p>`,
    f.id && h`<div class="sh-foot"><button class="btn danger" data-a="del-rem">削除</button><button class="btn pri" data-a="submit">保存</button></div>`);
  },
  // 保存していない変更の一覧。確かめてから保存に進む
  changes(f) {
    const count = f.groups.map((g) => `${g.name}${g.list.length.toLocaleString()}件`), all = f.groups.flatMap((g) => g.list);
    return shell('保存していない変更', h`<p style="margin:10px 0 6px">${count.length ? count.join('、') : '前に保存した内容から変わったものはありません。'}</p>
      <p class="sub">${f.same ? `このほかに、変えたあとで元に戻したものが${f.same.toLocaleString()}件あります。` : ''}${all.some((x) => x.how === 'edit' && !x.was) ? '変わる前の内容が残っていない変更は、今の内容だけを表示します。' : ''}</p>
      ${f.groups.map((g, i) => h`<section class="chg"><h2>${g.name}<small>${g.list.length.toLocaleString()}件</small></h2><div class="rows">${g.list.slice(0, g.max).map(changeRow)}</div>${g.list.length > g.max ? h`<button class="btn sm" data-a="changes-more" data-i="${i}">さらに表示（残り${(g.list.length - g.max).toLocaleString()}件）</button>` : ''}</section>`)}`,
    h`<div class="sh-foot col"><p class="sub">${S.isMac ? 'すべての記録を1つのファイルに保存します。' : '「AirDrop」か「“ファイル”に保存」（保存先は「このiPhone内」）を選んでください。'}</p><button class="btn pri" data-a="changes-save">${S.isMac ? '保存する' : '書き出す'}</button></div>`, '');
  },
  confirm(f) { return h`<div class="sh-body" style="padding-top:calc(env(safe-area-inset-top) + 24px)"><h2 style="font-size:1.1rem">${f.title}</h2><div style="margin-top:10px">${f.text}</div></div><div class="sh-foot"><button class="btn" data-a="close">${f.yes ? 'やめる' : '閉じる'}</button>${f.yes ? h`<button class="btn pri" data-a="confirm-yes">${f.yes}</button>` : ''}</div>`; },
};
// カテゴリを使っている記録と繰り返しの数
const uses = (id) => { const k = KEYS[S.node(id).path.length]; return [...S.txs(), ...S.incomes(), ...S.recurring(), ...S.reminders()].filter((t) => t[k] === id).length; };
const confirmSheet = (title, text, yes, fn) => openSheet({ kind: 'confirm', title, text, yes, fn });
// 新しい入力の最初の日付。直前に入力した記録の日付から始める。保存はしないので、開き直した1回目は今日になる
let lastDate = '';
const inputDate = () => lastDate || today();
const entered = (f) => { if (!f.id && L.isDate(f.date)) lastDate = f.date; };
// 新しい入力の日付の欄。今日でないときは色を変え、今日に戻すボタンを出す
const notToday = (f) => (L.isDate(f.date) && f.date !== today() ? 'off' : '');
const dateInput = (f, label = '日付') => (f.id || f.newId || f.over || (f.kind === 'mv' && (f.from?.id || f.from?.over)) ? field(label, h`<input type="date" data-f="date" data-live value="${f.date || ''}" required>`) : h`<div class="dt ${notToday(f)}">${field(label, h`<input type="date" data-f="date" data-live value="${f.date || ''}" required>`)}<button data-a="date-today">今日に戻す</button></div>`);
const blankTx = (o = {}) => ({ kind: 'tx', type: 'payment', expr: '', date: inputDate(), categoryId: null, genreId: null, subId: null, own: [], off: [], place: '', item: '', memo: '', excluded: false, refund: '', pad: touch, ...o });
// 出張の交通費・宿泊費・参加費は、新しく付けるときだけ、はじめから「立替払い」にする。区分を手で変えたあとは触らない
function autoRefund(f) {
  if (f.kind !== 'tx' || f.id || f.refundSet) return;
  if (L.refundByDefault(f)) { if (!f.refund) { f.refund = 'wait'; f.refundAuto = true; } } else if (f.refundAuto) { f.refund = ''; f.refundAuto = false; }
}
const toForm = (kind, o) => ({ place: '', item: '', memo: '', ...o, kind, expr: String(o.amount ?? ''), pad: false });

// 下の階層の名前を確かめる。問題があれば null
function checkKids(f, label) {
  const list = f.genres.map((g) => ({ ...g, name: g.name.trim() }));
  if (list.some((g) => !g.name && f.old?.has(g.id))) { toast(`${label}の名前を入力してください。消すときは「移動・削除」をお使いください`); return null; }
  const named = list.filter((g) => g.name), names = named.map((g) => g.name), keys = names.map(L.nameKey), same = names.find((x, i) => keys.indexOf(keys[i]) !== i);
  if (same) { toast(`${label}「${same}」が2つあります`); return null; }
  return named;
}
async function saveGroupForm(f) {
  const name = f.name.replace(/[;#＃>＞]/g, '').trim();
  if (!name) { toast('名前を入力してください'); return false; }
  if (S.groups().some((g) => g.id !== f.id && L.nameKey(g.name) === L.nameKey(name))) { toast(`「${name}」はすでにあります`); return false; }
  await S.saveGroup({ id: f.id, name, parent: f.parent || null, hidden: f.hidden, cats: f.cats });
  return true;
}
async function saveMid(f) {
  const name = f.name.trim(), cat = S.catMap().get(f.catId), subs = checkKids(f, '小カテゴリ');
  if (!subs) return false;
  if (!name) { toast('名前を入力してください'); return false; }
  if (cat.genres.some((g) => g.id !== f.id && L.nameKey(g.name) === L.nameKey(name))) { toast(`「${name}」はすでにあります。1つにするときは「移動・削除」をお使いください`); return false; }
  await S.save('category', { ...cat, genres: cat.genres.map((g) => (g.id === f.id ? { ...g, name, subs } : g)) });
  return true;
}
const openCat = (id) => { const c = S.catMap().get(id); openSheet({ kind: 'cat', ...c, genres: c.genres.map((g) => ({ ...g })), old: new Set(c.genres.map((g) => g.id)) }); };
const openMid = (id) => { const n = S.node(id); openSheet({ kind: 'mid', id, catId: n.path[0], name: n.name, genres: n.kids.map((x) => ({ id: x.id, name: x.name, ...(x.marks && { marks: x.marks }) })), old: new Set(n.kids.map((x) => x.id)) }); };
async function saveCat(f) {
  const name = f.name.trim();
  if (!name) { toast('名前を入力してください'); return false; }
  if ((f.type === 'earn' ? S.earns() : S.categories()).some((c) => c.id !== f.id && L.nameKey(c.name) === L.nameKey(name))) { toast(`「${name}」はすでにあります。1つにするときは「統合・削除」をお使いください`); return false; }
  const list = checkKids(f, '中カテゴリ');
  if (!list) return false;
  const { kind, old, ...o } = f;
  await S.save('category', { ...o, name, icon: o.icon.trim() || '🏷️', genres: list });
  return true;
}
async function submit(next) {
  const f = form;
  if (f.kind === 'shift') return actions['shift-do']();
  if (W.submits[f.kind]) { if (!await W.submits[f.kind](f)) return; if (f.kind === 'income' || (f.kind === 'mv' && !f.undo)) entered(f); if (next && f.kind === 'mv') openSheet(blankTx({ date: f.date })); else if (next) { f.expr = f.memo = ''; actions.kind({ v: 'income' }); } else closeSheet(); render(true); return; }
  if (f.kind === 'tx' || f.kind === 'rec') {
    const amount = L.calc(f.expr);
    if (amount === null) return toast(f.expr ? '金額の式を読み取れません' : '金額を入力してください');
    if (!f.categoryId) return toast('カテゴリを選んでください');
    const base = { type: f.type, amount, categoryId: f.categoryId, genreId: f.genreId || null, subId: f.subId || null, own: f.own, off: f.off.filter((x) => catMarks(f).includes(x)), place: f.place.trim(), item: f.item.trim(), memo: f.memo.trim() };
    if (f.kind === 'tx') {
      if (!L.isDate(f.date)) return toast('日付を入力してください');
      const paid = f.id ? W.duePays(f.id) : [], due = f.due && !f.refund && !f.flow;
      if (due && amount <= 0) return toast('「未払い」の支出は、0より大きい金額にしてください');
      if (paid.length && !due) return toast('未払い精算の記録があるので、支払い状況は「未払い」のままにしてください。変えるときは、先に履歴からその記録を削除します');
      if (paid.length && amount < paid.reduce((n, m) => n + m.amount, 0)) return toast('すでに払った額より少なくはできません');
      if (paid.some((m) => m.date < f.date)) return toast('支払いの記録より後の日付にはできません');
      const save = async (o) => { if (!f.over) return S.save('tx', o); const { id, ...data } = o; f.undo = await W.toTx(f.over, data); };
      await save({ ...base, id: f.id || f.newId, date: f.date, excluded: !!f.excluded, ...(f.refund ? { refund: f.refund } : f.flow ? { flow: true } : f.due && { due: true }), createdAt: f.createdAt || Date.now(), ...(f.recurringId && { recurringId: f.recurringId }), ...(f.incomeId && { incomeId: f.incomeId }), ...(f.importId && { importId: f.importId }) });
      if (f.over) { closeSheet(); render(true); toast(`「${f.refund ? REFUND.wait : due ? L.PAID.due : '実支出'}」に変えました`, { label: '元に戻す', fn: async () => { await f.undo(); render(true); } }); return; }
      entered(f);
      if (!f.id && !f.newId) { ui.period = L.periodOf(f.date); ui.year = L.yearOf(ui.period, firstMonth()); }
      toast(`${yen(amount)}を${f.id ? '更新' : '記録'}しました`);
      if (next) { openSheet(blankTx({ date: f.date, place: f.place, categoryId: f.categoryId })); render(); return; }
    } else {
      if (!L.isDate(f.start)) return toast('開始日を入力してください');
      if (f.end && f.end < f.start) return toast('終了日は開始日より後にしてください');
      const old = f.id && S.recurring().find((r) => r.id === f.id);
      let start = f.start;
      // 日程を変えたり再開したりしたとき、過去の分をさかのぼって作らない
      if (old && old.start === f.start && start < today() && (['freq', 'day', 'weekday', 'month'].some((k) => String(k === 'weekday' && old.weekdays ? WEEKDAYS : old[k]) !== String(f[k])) || (!old.active && f.active))) start = today();
      await S.save('recurring', { ...base, id: f.id, freq: f.freq, day: Number(f.day), weekday: f.weekday === WEEKDAYS ? 1 : Number(f.weekday), ...(f.weekday === WEEKDAYS && { weekdays: true }), month: Number(f.month), start, end: f.end || null, active: !!f.active });
      const n = await S.runRecurring();
      toast(n ? `保存し、${n}件を記録しました` : '保存しました');
    }
  } else if (f.kind === 'rem') {
    const name = f.name.trim(), old = f.id && S.reminders().find((x) => x.id === f.id);
    if (!name) return toast('名前を入力してください');
    if (!f.categoryId) return toast('カテゴリを選んでください');
    // 止めていた間の分は、再開してもさかのぼって知らせない
    const start = old && !old.active && f.active && f.start < curPeriod() ? curPeriod() : f.start;
    await S.save('reminder', { id: f.id, name, day: Number(f.day), start, active: !!f.active, categoryId: f.categoryId, genreId: f.genreId || null, subId: f.subId || null, own: f.own, off: f.off.filter((x) => catMarks(f).includes(x)), place: f.place.trim(), item: f.item.trim() });
    toast('保存しました');
  } else if (f.kind === 'fuel') {
    const sides = new Map([...f.car.map((t) => [t.id, 'car']), ...f.bike.map((t) => [t.id, 'bike']), ...f.picks]);
    fuelDone = { count: sides.size, undo: await S.splitFuel(sides) };
  } else if (f.kind === 'group') {
    if (!await saveGroupForm(f)) return;
    if (f.back) { render(true); return actions['mk-edit']({ id: f.back }); }
  } else if (f.kind === 'mid') { if (!await saveMid(f)) return; render(true); return openCat(f.catId);
  } else if (f.kind === 'cat') { if (!await saveCat(f)) return; }
  // 直したときは、見ていた場所に戻る
  closeSheet(); render(!!f.id || !!f.newId || f.kind === 'rem');
}

// ---------- 操作 ----------
const download = (file) => { const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
// 保存とは別に、ファイルを渡す。iPhoneでは共有の画面から「ファイルに保存」できる
const giveFile = async (file) => { if (touch && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] }).catch(() => {}); else download(file); };
const packFile = () => {
  const pack = S.makePack(), t = new Date(), two = (x) => String(x).padStart(2, '0');
  return { pack, file: new File([pack.text], `家計簿-${S.isMac ? 'Mac' : 'iPhone'}-${today()}-${two(t.getHours())}${two(t.getMinutes())}.json`, { type: 'application/json' }) };
};
const toNow = () => { ui.period = curPeriod(); ui.year = L.yearOf(ui.period, firstMonth()); ui.day = null; };
const go = (p) => { if (location.hash === `#/${p}`) render(); else location.hash = `#/${p}`; };
// 送る行を変えたら、分け方も変わるのでコピー済みの印を消す
async function tidyOut(list, out) { await S.setTidy({ ...list, out: [...out] }); ui.tidy.copied.clear(); ui.tidy.view = null; render(true); }
const actions = {
  'trend-cat': (d) => { ui.trendCat = d.id; render(true); },
  'tax-back': (d) => {
    const v = L.calc(form.expr), on = !!d.v; form.expr = v === null ? (on ? '−' : '') : String(on ? -Math.abs(v) : Math.abs(v));
    if (on && !form.item) form.item = '還付'; else if (!on && form.item === '還付') form.item = '';
    drawSheet();
  },
  trip: () => { openSheet({ kind: 'trip', skip: new Set(), done: [], count: 0 }); },
  // 決める・あとにする・戻す。続けて押したときに次の記録まで決めてしまわないよう、表示してすぐの操作は受け付けない
  'trip-pick': async (d) => {
    const f = form, t = tripNow(f); if (f.busy || !t || t.id !== d.id || performance.now() - f.shown < 250) return;
    f.busy = true;
    try {
      if (d.v === 'later') { f.skip.add(t.id); f.done.push({ id: t.id }); }
      else { const undo = await S.decideTrip(t.id, d.v === 'lent'); f.count++; f.done.push({ id: t.id, undo }); }
      f.at = null;
    } finally { f.busy = false; }
    render(true); if (form === f) { drawSheet(); $('.sh-body', sheet).scrollTop = 0; }
  },
  'trip-undo': async () => {
    const f = form, last = f.done.at(-1); if (f.busy || !last) return;
    f.busy = true;
    try { if (last.undo) { await last.undo(); f.count--; } f.done.pop(); f.skip.delete(last.id); f.at = last.id; } finally { f.busy = false; }
    render(true); if (form === f) { drawSheet(); $('.sh-body', sheet).scrollTop = 0; }
  },
  'trip-again': () => { form.skip.clear(); drawSheet(); },
  'gift-out': async (d) => { await S.setSetting('giftOut', !!d.v); render(true); },
  'lent-cash': async (d) => { await S.setSetting('lentCash', !!d.v); render(true); },
  fuel: () => openSheet({ kind: 'fuel', ...S.fuelTargets(), picks: new Map(), max: 100 }),
  'fuel-pick': (d) => { form.picks.get(d.id) === d.v ? form.picks.delete(d.id) : form.picks.set(d.id, d.v); drawSheet(); },
  'fuel-more': () => { form.max += 200; drawSheet(); },
  'fuel-leave': async () => { const undo = await S.leaveFuel(); render(true); toast('ガソリンの記録をこのままにしました', { label: '元に戻す', fn: async () => { await undo(); render(true); } }); },
  'fuel-undo': async () => { const { undo } = fuelDone; fuelDone = null; await undo(); render(true); toast('元に戻しました'); },
  'fuel-ok': () => { fuelDone = null; render(true); },
  when: (d) => openSheet({ kind: 'when', mode: d.v, year: Number(ui.period.slice(0, 4)) }),
  'when-year': (d) => { form.year = Number(d.v); drawSheet(); },
  'when-go': (d) => {
    if (form.mode === 'year') ui.year = Number(d.v); else { ui.period = d.v; ui.year = L.yearOf(ui.period, firstMonth()); ui.day = null; }
    ui.limit = 300; closeSheet(); render(true);
  },
  // 毎月の入力のリマインド
  'rem-new': () => openSheet({ ...blankTx(), kind: 'rem', pad: false, name: '', day: String(Number(today().slice(8))), start: curPeriod(), active: true }),
  'rem-edit': (d) => { const r = S.reminders().find((x) => x.id === d.id); openSheet({ ...toForm('rem', r), start0: r.start }); },
  'del-rem': () => { const { id, name } = form; confirmSheet(`「${name}」のリマインドを削除しますか？`, 'これまでに入力した記録は残ります。', '削除する', async () => { await S.remove([id]); render(true); }); },
  'rem-fill': (d) => { const r = S.pending().find((x) => x.id === d.id && x.ym === d.ym); if (r) openSheet(blankTx({ newId: L.entryId(r.id, r.ym), title: `${r.name}（${Number(r.ym.slice(5))}月分）`, date: r.date, categoryId: r.categoryId, genreId: r.genreId, subId: r.subId, own: r.own, off: r.off, place: r.place || '', item: r.item || '' })); },
  'rem-skip': async (d) => { const r = S.reminders().find((x) => x.id === d.id), undo = await S.skipReminder(d.id, d.ym); render(true); toast(`${r.name}の${Number(d.ym.slice(5))}月分を消しました`, { label: '元に戻す', fn: async () => { await undo(); render(true); } }); },
  add: (d) => { openSheet(blankTx({ ...(d.d && { date: d.d }) })); if (d.d && onlyIn()) actions.kind({ v: 'income' }); },
  'hist-all': () => { ui.hist = 'all'; ui.from = ui.to = ''; ui.limit = 300; render(true); },
  'hist-side': (d) => { pickSide(d.v); ui.limit = 300; render(true); },
  edit: (d) => { const t = S.txs().find((x) => x.id === d.id); if (t) openSheet(toForm('tx', t)); },
  close: closeSheet,
  submit: (d) => submit(!!d.next),
  period: (d) => { ui.period = L.addMonths(ui.period, Number(d.n)); ui.year = L.yearOf(ui.period, firstMonth()); ui.day = null; ui.limit = 300; render(true); },
  year: (d) => { ui.year += Number(d.n); ui.limit = 300; render(true); },
  set: async (d) => { if (d.k === 'freq') { await S.setFreq(d.v); render(true); autoExport(); return; } if (d.k === 'only') pickSide(d.v); else ui[d.k] = d.v; if (d.k === 'hist' || d.k === 'only') ui.limit = 300; if (d.k === 'an') ui.anCat = ui.anGenre = ui.anMark = null; render(true); },
  day: (d) => { ui.day = ui.day === d.d ? null : d.d; render(true); },
  more: () => { ui.limit += 300; render(true); },
  'an-mark': (d) => { ui.anMark = d.id || null; ui.limit = 300; render(true); },
  'an-genre': (d) => { ui.anGenre = d.id || null; ui.limit = 300; render(true); },
  'an-cat': (d) => { ui.anCat = d.id || null; ui.anGenre = null; ui.an = 'cat'; if (route() !== 'analysis') { ui.side = 'out'; ui.span = 'month'; toNow(); } go('analysis'); },
  go: (d) => go(d.v),
  // ホームの表示は今月なので、そこから開く履歴や分析も今月にする
  'home-go': (d) => { toNow(); go(d.v); },
  send: async () => {
    // 共有の画面はボタンを押した直後しか開けないので、ここで待ち時間を作らない
    const { pack, file } = packFile();
    if (!navigator.canShare?.({ files: [file] })) throw new Error(S.isMac ? '共有の画面を開けません。「保存する」で作ったファイルを、FinderからAirDropで送ってください' : '共有の画面を開けません。Safariで開き直してください');
    try { await navigator.share({ files: [file] }); } catch (e) { if (e.name === 'AbortError') return; throw new Error('共有の画面を開けませんでした'); }
    // MacからiPhoneへ送っただけでは、Macにファイルは残らない
    if (!S.isMac) await S.markPacked(pack);
    render(true); toast(S.isMac ? '送りました。iPhoneで読み込んでください' : '書き出しました');
  },
  'save-old': async () => {
    const file = new File([S.backupText()], '家計簿-更新前の控え.json', { type: 'application/json' });
    await giveFile(file);
  },
  'save-file': async () => {
    const { pack, file } = packFile();
    download(file); await S.markPacked(pack); render(true);
    toast(`${file.name} を書き出しました`);
  },
  changes: () => openSheet({ kind: 'changes', ...changeGroups() }),
  'changes-more': (d) => { form.groups[d.i].max += 200; drawSheet(); },
  // 共有の画面を途中で閉じたときは、一覧に戻れるように開いたままにする
  'changes-save': async () => { await actions[S.isMac ? 'save-file' : 'send'](); if (form?.kind === 'changes' && (S.isMac || !S.dirtyCount())) closeSheet(); },
  'toast-act': () => { $('#toast').classList.remove('on'); toast.fn?.(); },
  'confirm-yes': async () => { const fn = form.fn; closeSheet(); await fn(); },
  // 入力シート
  pad: (d) => {
    if (d.v === 'ok') { form.pad = false; const v = L.calc(form.expr); if (v !== null) form.expr = String(v); return drawSheet(); }
    let e = form.expr;
    if (d.v === '⌫') e = e.slice(0, -1);
    else if ('÷×−+'.includes(d.v)) e = e.replace(/[÷×−+]$/, '') + (e || d.v === '−' ? d.v : '');
    else if (e.length < 40) e = (e + d.v).replace(/(^|[÷×−+])0+(?=\d)/g, '$1');
    form.expr = e; $('[data-amount]', sheet).value = e; $('#calc').textContent = calcText(form);
  },
  'pick-cat': (d) => { if (form.kind === 'mv' && !W.isOut(form)) return form.categoryId !== d.id && W.leaveLoan(d.id); if (form.kind === 'mv' && form.categoryId === d.id) { form.categoryId = form.genreId = form.subId = null; return drawSheet(); } if (form.categoryId !== d.id) form.genreId = form.subId = null; form.categoryId = d.id; form.pad = false; autoRefund(form); drawSheet(); },
  'pick-genre': (d) => { if (form.kind === 'mv' && !W.isOut(form)) return W.leaveLoan(form.categoryId, S.isLoan(d.id) ? null : d.id); if (form.kind === 'income' && S.isLoan(d.id)) return W.toLoan(); form.genreId = form.genreId === d.id ? null : d.id; form.subId = null; autoRefund(form); drawSheet(); },
  'pick-sub': (d) => { form.subId = form.subId === d.id ? null : d.id; drawSheet(); },
  'del-tx': () => {
    const pays = W.duePays(form.id), ids = [form.id, ...W.dueTrail(form.id)];
    const go = async () => { closeSheet(); await S.remove(ids); render(true); toast('削除しました', { label: '元に戻す', fn: async () => { await S.restoreDeleted(ids); render(true); } }); };
    if (pays.length) confirmSheet('この支出を削除しますか？', `この支出の支払いなどの記録${pays.length}件と、その手数料も消えます。ほかの未払いとまとめて払っていたときは、ほかの分と手数料は残ります。`, '削除する', go); else return go();
  },
  'date-today': () => { form.date = today(); drawSheet(); },
  'dup-tx': () => { const { id, createdAt, recurringId, importId, incomeId, refundSet, ...o } = form; openSheet({ ...o, refundSet: !!o.refund, date: inputDate() }); toast('複製しました。内容を確認して保存してください'); },
  // カテゴリ
  'mk-toggle': (d) => {
    const f = form, g = S.groups().find((x) => x.id === d.id);
    if (markOn(f, g.id)) {
      const ids = [g.id, ...S.groups().filter((x) => x.parent === g.id).map((x) => x.id)], cat = catMarks(f);
      f.own = f.own.filter((x) => !ids.includes(x)); f.off = [...new Set([...f.off, ...ids.filter((x) => cat.includes(x))])];
    } else {
      f.off = f.off.filter((x) => x !== g.id && x !== g.parent);
      if (!markOn(f, g.id)) f.own = [...f.own, g.id];
    }
    drawSheet();
  },
  // 個別のタグを足すときは、開いている親のタグの変更を先に保存し、足したあとに親の画面へ戻る
  'mk-new': async (d) => { if (d.id && !await saveGroupForm(form)) return; openSheet({ kind: 'group', name: '', back: d.id, parent: d.id || '', hidden: false, cats: new Set(), open: new Set() }); },
  'mk-edit': (d) => {
    const has = (n) => !!n.marks?.includes(d.id), cats = new Set(), open = new Set();
    const walk = (n) => { if (has(n)) { cats.add(n.id); n.path.slice(0, -1).forEach((x) => open.add(x)); } n.kids.forEach(walk); };
    S.categories().forEach((c) => walk(S.node(c.id))); const g = S.groups().find((x) => x.id === d.id); openSheet({ kind: 'group', id: d.id, name: g.name, parent: g.parent || '', hidden: !!g.hidden, cats, open });
  },
  'mk-cat': (d) => { form.cats.has(d.id) ? form.cats.delete(d.id) : form.cats.add(d.id); drawSheet(); },
  'mk-open': (d) => { form.open.has(d.id) ? form.open.delete(d.id) : form.open.add(d.id); drawSheet(); },
  'mk-del': async () => {
    const { id } = form, name = groupName(id), undo = await S.removeGroup(id);
    closeSheet(); render(true); toast(`集計タグ「${name}」を削除しました。記録は残っています`, { label: '元に戻す', fn: async () => { await undo(); render(true); } });
  },
  'cat-new': () => { const earn = ui.catSide === 'earn', cs = earn ? S.earns() : S.categories(), n = Math.max(-1, ...cs.map((c) => c.order ?? 0)) + 1; openSheet({ kind: 'cat', type: earn ? 'earn' : 'payment', name: '', icon: '', color: L.freeColor(cs), order: n, genres: [] }); },
  'cat-edit': (d) => openCat(d.id),
  emoji: (d) => { form.icon = d.v; drawSheet(); },
  color: (d) => { form.color = Number(d.v); drawSheet(); },
  'g-add': () => { form.genres.push({ id: `g-${S.uid()}`, name: '' }); drawSheet(); [...sheet.querySelectorAll('[data-g]')].at(-1).focus(); },
  'g-move': (d) => { const i = Number(d.i), j = i + Number(d.n), g = form.genres; [g[i], g[j]] = [g[j], g[i]]; drawSheet(); },
  // 編集中の内容を保存してから、下の階層の画面を開く
  'g-open': async (d) => {
    const f = form, g = f.genres[d.i];
    if (!f.old?.has(g.id) && (f.kind === 'mid' || !g.name.trim())) { f.genres.splice(d.i, 1); drawSheet(); return; }
    f.id ||= S.uid();
    if (!await (f.kind === 'mid' ? saveMid(f) : saveCat(f))) return;
    render(true);
    if (f.kind === 'mid') openShift(g.id, uses(g.id)); else openMid(g.id);
  },
  'mid-back': async () => { const f = form; if (await saveMid(f)) { render(true); openCat(f.catId); } },
  'mid-shift': async () => { const f = form; if (await saveMid(f)) { render(true); openShift(f.id, uses(f.id)); } },
  'del-cat': () => {
    const id = form.id, count = uses(id);
    if (count && catsOf(id).length < 2) return toast('移し先の大カテゴリがありません。先に別の大カテゴリを追加してください');
    openShift(id, count);
  },
  pick: (d) => { form.sel.has(d.id) ? form.sel.delete(d.id) : form.sel.add(d.id); drawSheet(); },
  'pick-all': () => { const ids = shown(form).map((t) => t.id), on = !ids.every((id) => form.sel.has(id)); ids.forEach((id) => (on ? form.sel.add(id) : form.sel.delete(id))); drawSheet(); },
  'pick-more': () => { form.max += 200; drawSheet(); },
  'pick-set': () => { for (const id of form.sel) form.picks.set(id, [form.pickCat, form.pickGenre || null, form.pickSub || null]); form.sel.clear(); drawSheet(); },
  'pick-clear': () => { for (const id of form.sel) form.picks.delete(id); form.sel.clear(); drawSheet(); },
  'shift-do': async () => {
    const f = form, name = S.node(f.id).name, d = destOf(f), to = S.node(d.under || d.into), undo = await S.relocate(f.id, d, f.picks);
    closeSheet(); render(true);
    toast(f.picks.size ? `「${name}」の記録を、選んだ移し先に移しました` : to && (d.under || f.count) ? `「${name}」を「${to.name}」に移しました` : `「${name}」を削除しました`, { label: '元に戻す', fn: async () => { await undo(); render(true); } });
  },
  move: async (d) => {
    const list = [...catsOf(form.id)], i = list.findIndex((x) => x.id === form.id), j = i + Number(d.n);
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    await S.put(list.map((x, k) => ({ x, k })).filter(({ x, k }) => x.order !== k).map(({ x: { id, ...data }, k }) => ({ id, kind: 'category', data: { ...data, order: k } })));
    form.order = j; render(); toast(`${j + 1}番目に移動しました`);
  },
  // 繰り返し
  'rec-new': () => openSheet({ ...blankTx(), kind: 'rec', freq: 'monthly', day: Number(today().slice(8)), weekday: L.weekday(today()), month: Number(today().slice(5, 7)), start: today(), end: '', active: true }),
  'rec-edit': (d) => { const r = S.recurring().find((x) => x.id === d.id); openSheet(toForm('rec', r.weekdays ? { ...r, weekday: WEEKDAYS } : r)); },
  'del-rec': () => { const id = form.id; confirmSheet('繰り返しを削除しますか？', 'これまでに記録された分は残ります。', '削除する', async () => { await S.remove([id]); render(); }); },
  // Claudeで過去の記録を整理する
  'td-step': (d) => { ui.tidy.step = d.v; render(true); },
  'td-make': async () => {
    const old = S.tidy(), make = async () => {
      const serial = String.fromCharCode(65 + ((old ? old.serial.charCodeAt(0) - 64 : 0) % 26));
      await S.setTidy({ serial, time: Date.now(), size: old?.size || 300, rows: L.tidyRows(S.txs(), serial), out: [] });
      Object.assign(ui.tidy, { copied: new Set(), view: null, plan: null, max: 100, q: '' }); render(true);
    };
    if (old) confirmSheet('一覧を作り直しますか？', '前の一覧への整理案は読み込めなくなります。外した行の選択も元に戻ります。', '作り直す', make); else await make();
  },
  'td-row': async (d) => { const l = S.tidy(), out = new Set(l.out); out.has(d.id) ? out.delete(d.id) : out.add(d.id); await tidyOut(l, out); },
  'td-all': async () => { const l = S.tidy(), out = new Set(l.out), rows = tidyShown(l), on = rows.some((r) => !out.has(r.id)); rows.forEach((r) => (on ? out.add(r.id) : out.delete(r.id))); await tidyOut(l, out); },
  'td-more': () => { ui.tidy.max += 500; drawTidyRows(); },
  'td-view': (d) => { ui.tidy.view = ui.tidy.view === Number(d.i) ? null : Number(d.i); render(true); },
  'td-copy': async (d) => {
    try { await navigator.clipboard.writeText(tidyPart(S.tidy(), Number(d.i))); } catch { ui.tidy.view = Number(d.i); render(true); return toast('コピーできませんでした。表示した全文を選んでコピーしてください'); }
    ui.tidy.copied.add(Number(d.i)); render(true); toast('コピーしました。シークレットチャットに貼り付けてください');
  },
  'td-read': () => {
    const u = ui.tidy; if (!u.paste.trim()) return toast('整理案を貼り付けてください');
    u.plan = tidyPlan(S.tidy(), u.paste); u.off = new Set(); u.pmax = 200; render(true);
    if (!u.plan.rows.length) toast(u.plan.same ? '今のカテゴリと同じで、変更はありません' : '読み込める行がありません');
  },
  'td-plan': (d) => { const o = ui.tidy.off; o.has(d.id) ? o.delete(d.id) : o.add(d.id); render(true); },
  'td-planall': () => { const { off, plan } = ui.tidy, on = plan.rows.some((x) => !off.has(x.id)); plan.rows.forEach((x) => (on ? off.add(x.id) : off.delete(x.id))); render(true); },
  'td-pmore': () => { ui.tidy.pmax += 500; render(true); },
  'td-apply': async () => {
    // 確かめたあとに記録が変わっていることがあるので、今の記録で突き合わせ直す
    const u = ui.tidy, rows = tidyPlan(S.tidy(), u.paste).rows.filter((x) => !u.off.has(x.id)), count = rows.reduce((n, x) => n + x.ids.length, 0);
    if (!count) return toast('反映する行がありません');
    const fn = await S.applyTidy(rows.map((x) => ({ ids: x.ids, path: x.names })));
    Object.assign(u, { undo: { fn, count }, plan: null, paste: '' }); render(); toast(`${count}件の記録のカテゴリを変えました`);
  },
  'td-undo': async () => { const { fn } = ui.tidy.undo; ui.tidy.undo = null; await fn(); render(true); toast('元に戻しました'); },
};
const W = wealth({ ui, form: () => form, field, option, seg, head, icon, shell, toast, render, openSheet, closeSheet, drawSheet, confirmSheet, spanNav, periodNav, viewSeg, spent, catBar, groupSum, mlabel, fulldate, memoInput, yearName, firstMonth, dateText, blankTx, inputDate, dateInput, catPicker, txRow, amountBox, padKeys, markPicker, goods, catIcon, color, touch, editTx: (id) => actions.edit({ id }) });
const K = csvView({ ui, head, toast, render, giveFile });
for (const M of [W, K]) { Object.assign(views, M.views); Object.assign(sheets, M.sheets); Object.assign(actions, M.actions); }
actions.side = (d) => { Object.assign(ui, { side: d.v, anCat: null, anGenre: null, trendCat: '', trendMark: '', anPayer: '', anAbout: '' }); render(true); };
actions['hist-about'] = (d) => { ui.about = d.v; ui.limit = 300; render(true); };
actions['pl-in'] = (d) => { actions['pl-cat'](d); ui.side = 'in'; };
actions['pl-cat'] = (d) => { ui.side = 'out'; ui.anCat = d.id || null; ui.anGenre = null; ui.an = 'cat'; go('analysis'); };
async function run(name, data) { try { await actions[name]?.(data); } catch (e) { console.error(e); toast(e.message || '処理できませんでした'); } }
document.addEventListener('click', (e) => { const el = e.target.closest('[data-a]'); if (el) { e.preventDefault(); run(el.dataset.a, el.dataset); } else if (e.target.closest('[data-amount]') && touch && form && !form.pad) { form.pad = true; drawSheet(); } });
sheet.addEventListener('cancel', () => { form = null; });
sheet.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229 && e.target.matches('input:not([type=checkbox])') && ['tx', 'rec', 'rem', 'cat', ...Object.keys(W.submits)].includes(form?.kind)) { e.preventDefault(); if (touch) e.target.blur(); else submit(); } });
sheet.addEventListener('input', (e) => {
  const el = e.target, k = el.dataset.f;
  if (el.dataset.g) form.genres[el.dataset.g].name = el.value;
  if (!k) return W.input(el);
  form[k] = el.type === 'checkbox' ? el.checked : form.kind === 'when' ? Number(el.value) : el.value;
  W.input(el);
  if (k === 'memo') fitMemo();
  if (k === 'date') el.closest('.dt')?.classList.toggle('off', !!notToday(form));
  if (k === 'expr') $('#calc').textContent = calcText(form);
  if (k === 'pickCat') form.pickGenre = form.pickSub = '';
  if (k === 'pickGenre') form.pickSub = '';
  if (k === 'by') form.max = 50;
  if (form?.kind === 'shift' && (k === 'toCat' || k === 'toGenre')) destDefaults(form, k);
  if ('redraw' in el.dataset) drawSheet();
});
// 前に使ったお店なら、カテゴリを自動で選ぶ
sheet.addEventListener('change', (e) => {
  if (e.target.matches('.money input')) W.tidyNumber(e.target);
  if (e.target.dataset.f !== 'place' || form?.kind !== 'tx' || form.id || form.categoryId) return;
  const t = S.txs().find((x) => x.place === e.target.value.trim());
  if (t) { form.categoryId = t.categoryId; form.genreId = t.genreId; form.subId = t.subId; autoRefund(form); drawSheet(); }
});
main.addEventListener('input', (e) => { if (e.target.dataset.i === 'q') { ui.q = e.target.value; ui.limit = 300; $('#hist').innerHTML = histBody(); }
  if (e.target.dataset.i === 'td-q') { ui.tidy.q = e.target.value; ui.tidy.max = 100; drawTidyRows(); }
  if (e.target.dataset.i === 'td-paste') { ui.tidy.paste = e.target.value; } if (e.target.dataset.i === 'csv-paste') K.typed(e.target.value); });
main.addEventListener('change', async (e) => {
  const el = e.target, k = el.dataset.i;
  if (k === 'inc') { ui[el.dataset.key] = el.value; ui.limit = 300; render(true); return; }
  if (k === 'refund' || k === 'from' || k === 'to') { ui[k] = el.value; ui.limit = 300; $('#hist').innerHTML = histBody(); $('[data-i=q]').placeholder = findHint(); return; }
  try {
    // 上の階層を選び直すと、下の階層は選び直しになる。空に戻すと、1つ上の階層までで絞り込む
    if (/^cat[123]$/.test(k)) { const lv = Number(k[3]); ui[el.dataset.key] = el.value || S.node(ui[el.dataset.key])?.path[lv - 2] || ''; ui.limit = 300; render(true); $(`[data-i=${k}]`)?.focus(); }
    if (k === 'mark') { ui[el.dataset.key] = el.value; ui.limit = 300; render(true); }
    if (k === 'sort') { ui.sort = el.value; ui.limit = 300; $('#hist').innerHTML = histBody(); $('[data-i=sort]')?.focus(); }
    if (k === 'jump') { if (el.value) jumpTo(el.value); el.value = ''; }
    if (k === 'td-size') { await S.setTidy({ ...S.tidy(), size: Number(el.value) }); ui.tidy.copied.clear(); ui.tidy.view = null; render(true); }
    if (k === 'yearType') { await S.setSetting('yearType', el.value); ui.year = L.yearOf(ui.period, firstMonth()); render(true); toast(`年の区切りを「${firstMonth() === 1 ? '暦年' : '年度'}」にしました`); }
    if (/^csv/.test(k)) return await K.change(el);
    if (k === 'pack' && el.files[0]) {
      const text = await el.files[0].text(); el.value = '';
      const r = S.readPack(text);
      if (!r.changed) { toast('新しい内容はありません。すでにそろっています'); return; }
      confirmSheet('読み込みますか？', `${when(r.createdAt)} に${r.from === 'mac' ? 'Mac' : 'iPhone'}で作られたファイルです。記録${r.tx}件と、設定${r.changed - r.tx}件を取り込みます。`, '読み込む', async () => {
        await S.applyPack(r.rows); await S.runRecurring(); ui.period = curPeriod(); render(); toast(joinedText() || '読み込みました');
      });
    }
    if (k === 'rollback' && el.files[0]) {
      const text = await el.files[0].text(); el.value = '';
      const r = S.readRollback(text);
      if (!r.changed) { toast('今の内容と同じです'); return; }
      confirmSheet('この時点に戻しますか？', `${when(r.createdAt)} の内容に戻します。${r.changed}件が変わり、そのあとに付けた記録は消えます。`, '戻す', async () => {
        await S.put(r.list); ui.period = curPeriod(); render(); toast('戻しました');
      });
    }
  } catch (err) { toast(err.message); el.value = ['pack', 'rollback'].includes(k) ? '' : el.value; }
});

// グラフの吹き出し
const tip = $('#tip');
function showTip(e) {
  const el = e.target.closest?.('[data-tip]');
  if (!el) { tip.classList.remove('on'); return; }
  tip.textContent = el.dataset.tip; tip.classList.add('on');
  const w = tip.offsetWidth, ht = tip.offsetHeight;
  tip.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, e.clientX - w / 2))}px`;
  tip.style.top = `${e.clientY - ht - 16 < 8 ? e.clientY + 20 : e.clientY - ht - 16}px`;
}
document.addEventListener('pointermove', showTip); document.addEventListener('pointerdown', showTip);
addEventListener('scroll', () => tip.classList.remove('on'), { passive: true });

// ---------- 描画 ----------
const route = () => { const r = location.hash.slice(2).split('/')[0]; return Object.hasOwn(views, r) ? r : 'home'; };
const SUB = ['transfer', 'recurring', 'categories', 'marks', 'tidy', 'csv'];
function drawNav(r) {
  const a = (id, ic, l, cls = '') => h`<a href="#/${id}" class="${cls}" ${r === id || (id === 'settings' && SUB.includes(r) && !(innerWidth >= 820 && r === 'recurring')) ? raw('aria-current="page"') : ''}>${icon(ic)}${l}</a>`;
  nav.innerHTML = h`<span class="brand">家計簿</span>${a('home', 'home', 'ホーム', S.pending().length || W.waiting() ? 'has' : '')}${a('history', 'list', '履歴')}<button class="add" data-a="add">${icon('plus')}入力</button>${a('pl', 'flow', '収支')}${a('assets', 'bank', '資産')}${a('analysis', 'chart', '分析')}${a('recurring', 'repeat', '繰り返し', 'wide')}${a('settings', 'gear', '設定', 'wide')}`;
}
function render(keep) {
  const r = route(), y = scrollY;
  checkFilters(); drawNav(r); main.innerHTML = views[r]();
  scrollTo(0, keep === true ? y : 0);
}
addEventListener('hashchange', () => { if (!ui.period) return; if (route() !== 'analysis') ui.anCat = ui.anGenre = ui.anMark = ui.anPayer = ui.anAbout = null; closeSheet(); render(); });
const typing = () => main.contains(document.activeElement) && document.activeElement.matches('input,select,textarea');
S.subscribe((what) => {
  if (what === 'data') { if (!typing()) render(true); }
  else document.querySelectorAll('.sync').forEach((el) => { el.outerHTML = syncPill(); });
  if (what === 'status' && $('#banner')) $('#banner').outerHTML = banner();
  if (what === 'status' && $('#notices')) $('#notices').outerHTML = notices();
});
// 期限が来ていたら書き出す。iPhoneでは自動で書き出せないので、画面上のお知らせ(banner)に任せる
// 同じ名前のタグをまとめたときの知らせ
const joinedText = () => { const names = S.takeJoined(); return names.length ? `2つあった「${names.slice(0, 3).join('」「')}」${names.length > 3 ? 'など' : ''}を、それぞれ1つにまとめました` : ''; };
async function autoExport() {
  await S.settled();
  if (!S.autoDue() || sheet.open || typing() || document.visibilityState !== 'visible') return;
  if (S.isMac) { await actions['save-file'](); return; }
  if ($('#banner')) $('#banner').outerHTML = banner();
  if ($('#notices')) $('#notices').outerHTML = notices();
}
// 開いたまま日付が変わったら、その日のリマインドを出す
let drawnOn = today();
const refresh = async () => { if (document.visibilityState === 'visible') { await S.runRecurring(); if (drawnOn !== today() && !sheet.open && !typing()) { drawnOn = today(); render(true); } await autoExport(); } };
document.addEventListener('visibilitychange', refresh);
setInterval(refresh, 60000);

(async () => {
  try {
    await S.init();
    ui.period = curPeriod(); ui.year = L.yearOf(ui.period, firstMonth());
    const joined = joinedText();
    render();
    await S.runRecurring();
    if (joined) toast(joined);
    setTimeout(autoExport, 1500);
  } catch (e) { console.error(e); main.innerHTML = h`<p class="empty">開けませんでした。インターネットにつながっているか、プライベートブラウズになっていないかを確認して、読み込み直してください。</p>`; }
  if ('serviceWorker' in navigator) {
    const had = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) toast('新しい版に更新されました', { label: '読み込み直す', fn: () => location.reload() }); });
    navigator.serviceWorker.register('sw.js').catch((e) => console.error(e));
  }
})();
