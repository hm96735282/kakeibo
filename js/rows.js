// 記録の一覧の行
import * as L from './lib.js';
import * as S from './store.js';
import { asset, assetName, feeOf, isMoreBond, itemOf, partsOf, payFee, payNames, paysOf } from './assets.js';
import { lentIn } from './basis.js';
import { h } from './html.js';
import { FAR, signed, sum, yen } from './lib.js';
import { PAY, formOf, splitName } from './names.js';
import { route } from './screen.js';
import { markLabels } from './tags.js';
import { catIcon, catNames, catPath, color, dateText, fulldate } from './ui.js';
import { priced } from './values.js';

// 履歴と「最近の記録」の合計。見方の切り替えに関係なく、実支出と実収入を出す
export const isReal = (t) => !t.entry && !t.excluded && !t.hide && (!t.refund || lentIn()) && !t.flow;
export const realOut = (list) => list.reduce((n, t) => (isReal(t) ? n + t.amount : n), 0);
export const realIn = (list) =>
  list.reduce(
    (n, e) => (!e.entry ? n : e.entry === 'income' ? n + (e.flow ? 0 : e.amount) : e.moved === undefined ? n : n + e.amount - e.moved),
    0,
  );
export const inOut = (list) => {
  const i = realIn(list),
    o = realOut(list);
  return h`${i ? h`<span class="amt plus">${L.signed(i)}</span>` : ''}${i && o ? '　' : ''}${o ? L.signed(-o) : ''}`;
};
// 支出の金額。払った分は「−」、還付や値引きのようなマイナスの支出は「+」にして、支出のマイナスだと添える
export const outText = (t) => h`${L.signed(-t.amount)}${t.amount < 0 ? h`<small>支出のマイナス</small>` : ''}`;
// date は、日付の見出しがない一覧で日付も出すとき true
function txRow(t, date) {
  const c = S.catMap().get(t.categoryId),
    g = S.node(t.genreId),
    u = S.node(t.subId);
  const title = c?.name || '未分類';
  return h`<button class="row ${t.excluded ? 'dim' : ''}" data-a="edit" data-id="${t.id}">${catIcon(c)}<span class="mid"><span class="t">${title}${g && ` › ${g.name}`}${u && ` › ${u.name}`}</span><span class="s">${[date && dateText(t.date, date), t.place, t.item, t.memo].filter(Boolean).join('・')}</span>${
    t.marks.length
      ? h`<span class="s tags">${markLabels(S.groups())(t.marks)
          .map((x) => `#${x}`)
          .join(' ')}</span>`
      : ''
  }</span><span class="amt num">${outText(t)}${t.excluded ? h`<small>集計外</small>` : ''}${t.refund && route() === 'history' ? h`<small class="refund ${t.refund}">${splitName(t.refund)}</small>` : ''}${t.flow ? h`<small>実支出に入れない</small>` : ''}${t.due ? h`<small>${dueText(t)}</small>` : ''}</span></button>`;
}
export const anyRow = (t, date) => (t.entry ? entryRow(t, date) : txRow(t, date));
// 支出とそれ以外の記録を、日付の新しい順に合わせる（どちらも並べ替え済み）
export const mix = (a, b) => {
  const out = [];
  let i = 0,
    j = 0;
  const first = (p, q) => p.date > q.date || (p.date === q.date && (p.createdAt || 0) >= (q.createdAt || 0));
  while (i < a.length || j < b.length) out.push(j >= b.length || (i < a.length && first(a[i], b[j])) ? a[i++] : b[j++]);
  return out;
};
export const byDay = (list) => {
  const days = new Map();
  for (const t of list) {
    if (!days.has(t.date)) days.set(t.date, []);
    days.get(t.date).push(t);
  }
  return [...days];
};
export const txGroups = (list) =>
  byDay(list).map(
    ([d, ts]) =>
      h`<div class="day"><span>${fulldate(d)}</span><span class="sub num">${inOut(ts)}</span></div><div class="card"><div class="rows">${ts.map((t) => anyRow(t))}</div></div>`,
  );
export const dueText = (t) => (itemOf(t.id)?.left === 0 ? '未払い（支払済）' : '未払い');
// excluded を付け、支出の合計には入らないようにする
// 貸与型の奨学金の借入と返済は、「奨学金 › 貸与型」のカテゴリでも探せるようにする
const loanCat = () => {
  const [categoryId, genreId = null, subId = null] = S.pathOf(S.loanNode()?.id);
  return categoryId ? { categoryId, genreId, subId } : {};
};
export const loanName = () => {
  const n = S.loanNode();
  return n ? `${S.node(n.path[0]).name}（${n.name}）` : '奨学金（貸与型）';
};
// 返済や預け入れなどを、支出と同じ形の行で出すための部分。カテゴリを選んでいなければ、未払いや奨学金のカテゴリを使う
function outParts(d, split, who, more = []) {
  const p = partsOf(d),
    own = p.tags.length ? [p.tags] : [],
    all = [...own, ...more].filter((t) => t?.length).map((t, i) => S.describe({ tags: t, off: i || !own.length ? [] : p.off })),
    c = all[0] || {},
    { categoryId = null, genreId = null, subId = null } = c;
  return {
    out: split,
    who,
    place: p.place,
    item: p.item,
    memo: p.memo,
    categoryId,
    genreId,
    subId,
    cats: all.flatMap((x) => [x.categoryId, x.genreId, x.subId]).filter(Boolean),
    marks: [...new Set(all.flatMap((x) => x.marks || []))],
  };
}
// 支出と同じ形で出す行の、見出しと説明。区分は金額の下に添える
const outRow = (e) => {
  const path = catPath(e);
  return {
    c: S.catMap().get(e.categoryId),
    title: path.join(' › ') || splitName(e.out),
    low: path.at(-1) || '',
    text: [e.place, e.item && !e.who.includes(e.item) && e.item, e.who !== e.place && e.who, e.memo].filter(Boolean).join('・'),
  };
};
export const words = (e) =>
  (e.out
    ? [
        e.place,
        e.item,
        e.who,
        e.memo,
        splitName(e.out),
        ...(e.cats || []).map((id) => S.node(id)?.name),
        ...e.marks.map((id) => `#${S.groups().find((g) => g.id === id)?.name || ''}`),
      ]
    : [e.title, e.sub]
  ).filter(Boolean);
export function entries() {
  const log = new Map(S.fullMoney(FAR).log.map((e) => [e.r.id, e])),
    out = [],
    g = (v, name = '損益') => (v ? `${name} ${signed(v)}` : '');
  for (const t of S.incomes()) {
    const a = t.stockId && asset(t.stockId);
    out.push({
      ...t,
      entry: 'income',
      icon: S.catMap().get(t.categoryId)?.icon || '💰',
      title: catNames(t),
      sub: [
        t.payer,
        t.about,
        a && assetName(a),
        t.flow && !t.hide && '実収入に入れない',
        t.est && '手取りから逆算',
        t.given && '総額を入力',
        t.memo,
      ],
      value: signed(t.amount),
      act: 'income-edit',
    });
  }
  for (const a of S.assets()) {
    if (a.type === 'stock' && !a.opening) continue;
    const v = a.type === 'stock' ? a.opening.book : a.amount,
      name = a.opening
        ? { debt: '前からの借金', deposit: '前から預けていたお金', stock: '前から持っていた株' }[a.type]
        : { debt: '借入', deposit: formOf(a.form).outName }[a.type],
      bor = a.type === 'debt' && !a.opening,
      dep = a.type === 'deposit' && !a.opening;
    out.push({
      ...a,
      entry: 'move',
      ...(dep ? outParts(a, formOf(a.form).out, assetName(a)) : a.loan && loanCat()),
      ...((bor || dep) && {
        split: bor ? 'borrow' : formOf(a.form).out,
        side: bor ? 'income' : 'tx',
        flow: true,
        sumName: bor ? '借入' : formOf(a.form).outName,
      }),
      icon: a.loan ? '🎓' : { debt: '💳', deposit: formOf(a.form).icon, stock: '📈' }[a.type],
      title: a.loan ? `${loanName()}の${name}` : name,
      sub: [assetName(a), a.lender !== a.name && a.lender, a.memo],
      value: bor ? signed(v) : dep ? signed(-v) : yen(v),
      act: 'asset-edit',
    });
  }
  for (const m of S.moves()) {
    const a = asset(m.assetId),
      e = log.get(m.id);
    if (!['set', 'refund'].includes(m.type) && !a) continue;
    if (m.type === 'pay') {
      const list = paysOf(m);
      if (list[0].id !== m.id) continue;
      const v = sum(list.map((o) => log.get(o.id)?.paid ?? o.amount)),
        fee = payFee(list);
      const dues = list.map((o) => asset(o.assetId)),
        head = list.find((o) => o.was || o.tags || o.place || o.memo) || m;
      out.push({
        ...m,
        entry: 'move',
        ...outParts(
          head,
          'pay',
          [payNames(dues), fee && `ほかに手数料 ${yen(fee.amount)}`].filter(Boolean).join('・'),
          dues.flatMap((a) => (a ? [a.tags] : [])),
        ),
        split: 'pay',
        side: 'tx',
        flow: true,
        sumName: PAY,
        amount: v,
        icon: '⏳',
        title: PAY,
        sub: [],
        value: signed(-v),
        note: g(sum(list.map((o) => log.get(o.id)?.gain || 0))),
        act: 'move-edit',
      });
      continue;
    }
    const bond = isMoreBond(m);
    const [ic, title] = {
      more: bond ? [formOf(a.form).icon, formOf(a.form).outName] : ['💳', '追加の借入'],
      repay: ['💳', '借金返済'],
      waive: ['⏳', '払わないことにした分'],
      back: [formOf(a?.form).icon, formOf(a?.form).backName],
      buy: ['📈', '株式購入'],
      sell: ['📈', '株式売却'],
      value: a?.type === 'deposit' ? [formOf(a.form).icon, priced(a) ? '時価' : '残りの額'] : ['📈', '時価'],
      shares: ['📈', m.why === 'split' ? '株式分割' : '移管'],
      set: ['👛', '実際の額に合わせた'],
      refund: ['🏢', '以前の「立替の戻り」'],
    }[m.type];
    out.push({
      ...m,
      entry: 'move',
      split:
        m.type === 'more'
          ? bond
            ? formOf(a.form).out
            : 'borrow'
          : m.type === 'back'
            ? formOf(a?.form).back
            : ['repay', 'pay', 'buy', 'sell'].includes(m.type)
              ? m.type
              : '',
      ...(['repay', 'buy'].includes(m.type)
        ? outParts(
            m,
            m.type,
            [assetName(a), m.auto && '自動で記録', feeOf(m) && `ほかに利息・手数料 ${yen(feeOf(m).amount)}`].filter(Boolean).join('・'),
            a?.loan ? [S.pathOf(S.loanNode()?.id)] : [],
          )
        : bond
          ? outParts(m, formOf(a.form).out, assetName(a))
          : a?.loan && loanCat()),
      ...(m.type === 'repay' && { side: 'tx', flow: true, sumName: '借金返済', amount: e?.paid ?? m.amount }),
      ...(m.type === 'more' && (bond ? { side: 'tx', flow: true, sumName: formOf(a.form).outName } : { side: 'income', flow: true, sumName: '借入' })),
      ...(m.type === 'back' && { side: 'income', flow: true, sumName: formOf(a?.form).backName, moved: m.amount - (e?.interest || 0) }),
      icon: a?.loan ? '🎓' : ic,
      title: a?.loan ? `${loanName()}の${title}` : title,
      sub: [a && assetName(a), m.auto && '自動で記録', m.type === 'refund' && '収支に数えない', m.memo],
      value: m.type === 'shares' ? `+${m.qty.toLocaleString()}株` : ((v) =>
        bond || ['repay', 'pay', 'buy'].includes(m.type) ? signed(-v) : ['more', 'back', 'sell'].includes(m.type) ? signed(v) : yen(v))(
        m.type === 'repay' && e?.paid !== undefined ? e.paid : m.amount,
      ),
      note: m.type === 'back' ? (e?.interest ? g(e.interest, '利息') : g(e?.gain)) : m.type === 'set' ? g(e?.adj, '差') : g(e?.gain),
      act: m.type === 'value' && priced(a) ? 'values' : 'move-edit',
    });
  }
  return out
    .map((e) => ({ ...e, excluded: true, marks: e.marks || [], sub: e.sub.filter(Boolean).join('・') }))
    .sort((a, b) => (a.date !== b.date ? (a.date < b.date ? 1 : -1) : (b.createdAt || 0) - (a.createdAt || 0)));
}
const outTags = (e) =>
  e.marks.length
    ? h`<span class="s tags">${markLabels(S.groups())(e.marks)
        .map((x) => `#${x}`)
        .join(' ')}</span>`
    : '';
const outAmt = (e, bare) =>
  h`<span class="amt num">${e.value}${bare ? '' : h`<small>${splitName(e.out)}</small>`}${e.note && h`<small>${e.note}</small>`}</span>`;
const outBig = (e, date) => {
  const o = outRow(e);
  return h`<button class="row" data-a="${e.act}" data-id="${e.id}">${o.c ? catIcon(o.c) : h`<span class="ico plain">${e.icon}</span>`}<span class="mid"><span class="t">${o.title}</span><span class="s">${[date && dateText(e.date, date), o.text].filter(Boolean).join('・')}</span>${outTags(e)}</span>${outAmt(e, !o.c)}</button>`;
};
const outSlim = (e) => {
  const o = outRow(e);
  return h`<button class="slim" data-a="${e.act}" data-id="${e.id}"><span class="d num">${Number(e.date.slice(8))}日</span>${o.c ? h`<span class="e" style="--c:${color(o.c)}">${o.c.icon}</span>` : h`<span class="e plain">${e.icon}</span>`}<span class="x">${o.text || o.title}${o.text && o.low && h`<small>${o.low}</small>`}</span>${outAmt(e, !o.c && !o.text)}</button>`;
};
export const entryRow = (e, date) =>
  e.out
    ? outBig(e, date)
    : h`<button class="row" data-a="${e.act}" data-id="${e.id}" data-d="${e.date}"><span class="ico plain">${e.icon}</span><span class="mid"><span class="t">${e.title}</span><span class="s">${[date && dateText(e.date, date), e.sub].filter(Boolean).join('・')}</span></span><span class="amt num ${e.entry === 'income' ? 'plus' : 'moved'}">${e.value}${e.note && h`<small>${e.note}</small>`}</span></button>`;
// 借金や預け先の名前
export const entryName = (e) => {
  const a = asset(e.assetId || e.id);
  return a ? assetName(a) : e.title;
};
export const entrySlim = (e) =>
  e.out
    ? outSlim(e)
    : h`<button class="slim" data-a="${e.act}" data-id="${e.id}" data-d="${e.date}"><span class="d num">${Number(e.date.slice(8))}日</span><span class="e plain">${e.icon}</span><span class="x">${e.sub || e.title}${e.sub && h`<small>${e.title}</small>`}</span><span class="amt num ${e.entry === 'income' ? 'plus' : 'moved'}">${e.value}${e.note && h`<small>${e.note}</small>`}</span></button>`;
