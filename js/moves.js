// 借入・返済・預け入れ・株式などの入力
import * as L from './lib.js';
import * as M from './money.js';
import * as S from './store.js';
import {
  BIG,
  FROM,
  OUTS,
  asset,
  assetName,
  catName,
  feeOf,
  formParts,
  isOut,
  leafOf,
  openItems,
  originOf,
  paysOf,
  pieces,
  putAll,
  rate,
  swapOf,
  tagsOf,
  isMoreBond,
} from './assets.js';
import { touch } from './dom.js';
import { dueBase, dueGroups, duesOf, payError, payInit, payPlan } from './dues.js';
import { amountBox, brokerPick, catPicker, dateInput, entered, goods, inputDate, markPicker, memoInput, padKeys } from './fields.js';
import { h } from './html.js';
import { formSide, kindSeg, splitOf, splitPick } from './kinds.js';
import { FAR, signed, sum, today, yen } from './lib.js';
import { ACCT, FORMS, MOVE_OF, formOf, isNisa, splitName } from './names.js';
import { actions, sheets, submits } from './registry.js';
import { entries, entryRow, loanName } from './rows.js';
import { sameStock, saveMv, stop } from './savemoves.js';
import { render, toastUndo } from './screen.js';
import { confirmSheet, drawSheet, form, openSheet, removeAll, shell } from './sheet.js';
import { blankTx } from './spend.js';
import { choices, field, md, mlabel, note, option, textLine, toast, ymd } from './ui.js';
import { dayLabel, drafted, openDay, stockGains, toValues, valueOf, valueText } from './values.js';

export const moneyField = (f, k, l, sub = '', ph = '') =>
  h`<label class="field money"><span>${l}${sub && h`<small>${sub}</small>`}</span><input data-f="${k}" data-live value="${f[k] ?? ''}" inputmode="numeric" placeholder="${ph}" autocomplete="off" aria-label="${l}"></label>`;
const choice = (f, k, opts) => h`<div class="seg" role="group" style="margin:12px 0">${choices('mv-set', opts, f[k] || '', { k })}</div>`;
export const dateField = (f, k = 'date', l = '日付') =>
  k === 'date' ? dateInput(f, l) : field(l, h`<input type="date" data-f="${k}" data-live value="${f[k] || ''}">`);
export const liveBox = (f) => h`<div id="out">${liveText(f)}</div>`;
const total = (l, v, s = '') => h`<div class="sumline"><span><b>${l}</b>${s && h`<small>${s}</small>`}</span><b class="num">${v}</b></div>`;
export const num = (v) => (v === '' || v === undefined || v === null ? null : L.calc(String(v)));
export const n0 = (v) => num(v) ?? 0;
const foot = (f, del = 'mv-del') =>
  h`<div class="sh-foot">${f.id ? h`<button class="btn danger" data-a="${del}">削除</button>` : isOut(f) && !swapOf(f) ? h`<button class="btn" data-a="submit" data-next="1">保存して続ける</button>` : ''}<button class="btn pri" data-a="submit">保存</button></div>`;
const dayField = (f) =>
  field(
    '返済日',
    h`<select data-f="day">${Array.from({ length: 31 }, (_, i) => option(String(i + 1), i === 30 ? '毎月末日' : `毎月${i + 1}日`, String(f.day)))}</select>`,
  );
const which = (f, list, l) => {
  const cur = asset(f.assetId),
    all = cur && !list.some((a) => a.id === cur.id) ? [cur, ...list] : list;
  return field(
    l,
    f.id
      ? h`<span>${cur ? assetName(cur) : ''}</span>`
      : h`<select data-f="assetId" data-redraw>${all.map((a) => option(a.id, assetName(a), f.assetId))}</select>`,
  );
};
// 動きの対象になる株の、売る前や時価に直す前の額
export const before = (f) => {
  if (f.assetId === 'new') return { left: num(f.dueAmount) || 0 };
  const l = {
      start: S.start(),
      assets: S.assets(),
      moves: S.moves().filter((m) => m.id !== f.id),
      txs: S.txs().filter((t) => t.due),
      incomes: [],
    },
    s = M.run(l, L.isDate(f.date) && f.date >= S.start().date ? f.date : today());
  return s.items.get(f.assetId);
};
const sellPart = (f) => {
  const b = before(f) || { cost: 0, book: 0 },
    q = f.part === 'some' ? Math.min(1, n0(f.sold) / (n0(f.held) || 1)) : 1;
  return { cost: b.cost * q, book: Math.round(b.book * q), all: b };
};
// 税金の欄は、手で直すまで自動で計算する
function autoTax(f) {
  if (f.expr !== undefined) f.amount = f.expr;
  if (f.taxSet || f.kind !== 'mv' || f.mt !== 'sell') return;
  f.tax = M.taxOn(asset(f.assetId)?.acct, n0(f.amount) - sellPart(f).cost, rate()).toLocaleString('ja-JP');
  const el = document.querySelector('#sheet [data-f=tax]');
  if (el) el.value = f.tax;
}
// 入力に合わせて変わる、計算の結果
function liveText(f) {
  if (f.kind === 'values') {
    if (!f.rows.length) return '';
    const n = f.rows.filter((r) => valueOf(r)).length,
      a = stockGains(S.moves()),
      b = stockGains(drafted(f)),
      ys = [...new Set([...a.keys(), ...b.keys()])].filter((y) => (a.get(y) || 0) !== (b.get(y) || 0)).sort();
    return h`${total(`${dayLabel(f.day)}の時価による損益`, signed(sum(f.rows.map((r) => valueOf(r)?.gain || 0))), `${f.rows.length}件のうち${n}件を入力`)}${ys.length ? h`<h2 style="margin:14px 0 4px">保存すると変わる、年ごとの損益</h2><div class="rows" id="changes">${ys.map((y) => textLine(`${y}年`, signed(b.get(y) || 0), `今は ${signed(a.get(y) || 0)}`))}</div>` : ''}`;
  }
  if (f.kind !== 'mv') return '';
  if (f.expr !== undefined) f.amount = f.expr;
  if (f.mt === 'pay') {
    const p = payPlan(f),
      n = p.rows.length,
      bad = payError(p),
      short = p.rows.filter((x) => x.off < x.left);
    if (!n) return h`<p class="sub">どの未払いの分かを選んでください。</p>`;
    if (num(f.expr) === null) return total('選んだ分の残り', yen(p.left), `${n}件`);
    return h`${total('選んだ分の残り', yen(p.left), `${n}件`)}${bad ? h`<p class="sub late">${bad}</p>` : h`${total('手数料・加算額', yen(p.fee), p.fee ? `払った日の実支出（${catName(p.tags)}）になります` : '')}${total('払ったあとの残り', yen(p.rest))}${short.length ? h`<p class="sub late">払った額が、選んだ分の残りより少なくなっています。${n > 1 && !f.manual ? '古い分から順に充て、' : ''}残りは未払いのまま残します。</p>${short.map((x) => textLine(x.name, yen(x.off), `${x.off ? '' : 'この支払いには含めません。'}残り ${yen(x.left - x.off)}`, 'flat'))}` : ''}`}`;
  }
  if (f.mt === 'back') {
    const left = before(f)?.left || 0,
      v = num(f.amount);
    if (v === null) return '';
    if (f.part === 'some') return total('残り', yen(f.held ? left - Math.round((left * n0(f.sold)) / n0(f.held)) : Math.max(0, left - v)));
    const d = v - left;
    return total(d < 0 ? '損失' : '利息', signed(d), '戻ってきた額 − 預けた額の残り');
  }
  if (f.mt === 'sell') {
    if (num(f.amount) === null) return '';
    const p = sellPart(f),
      net = n0(f.amount) - n0(f.tax),
      d = net - p.book;
    return total(d < 0 ? '損失' : '利益', signed(d), `手取り ${yen(net)} − 帳簿の額 ${yen(p.book)}`);
  }
  if (f.mt === 'repay') {
    const left = before(f)?.left || 0,
      v = num(f.amount),
      over = repayFee(f, left);
    if (v === null) return asset(f.assetId) ? total('返す前の残り', yen(left)) : '';
    if (over)
      return h`${total('利息・手数料', yen(over), `借金の残り ${yen(left)}を超えた額です。払った日の実支出${interestTags(f).length ? `（${catName(interestTags(f))}）` : ''}になります`)}${total('返したあとの残り', yen(0))}`;
    const rest = num(f.left) ?? Math.max(0, left - v),
      d = left - v - rest;
    return h`${total('返したあとの残り', yen(rest))}${d > 0 ? h`<p class="sub" style="text-align:right">減った利息など ${signed(d)}</p>` : ''}`;
  }
  if (f.mt === 'buy' && f.opening) {
    const c = num(f.amount),
      p = num(f.price);
    if (c === null || !f.acct || p === null) return '';
    const tax = M.taxOn(f.acct, p - c, rate());
    return total('資産に載せる額', yen(p - tax), `見込みの税金 ${yen(tax)}を引いた額`);
  }
  return '';
}
// 借金の残りより多く払った分は、利息・手数料として実支出に分ける（返したあとの残りを自分で入れたときは分けない）
export const repayFee = (f, left) => (left > 0 && num(f.left) === null ? Math.max(0, n0(f.amount) - left) : 0);
export const interestTags = (f) => {
  const old = f.id && feeOf({ id: f.id, type: 'repay' });
  return old ? old.tags : S.node('k19-1') ? S.pathOf('k19-1') : tagsOf(f);
};
// 1株（1口、1万口）の値段で入れたときは、数を掛けて評価額にする。小数も使える
export const dec = (v) => {
  const t = String(v ?? '')
    .normalize('NFKC')
    .replace(/[,\s¥円]/g, '');
  return /^\d+(\.\d+)?$/.test(t) ? Number(t) : null;
};
const none = (t, v, l) => h`<p style="margin:20px 0 12px">${t}</p><button class="btn" data-a="mv" data-v="${v}">${l}</button>`;
// 毎月の返済を自動で記録する借金の、その月の分。手で入れたときは同じIDに上書きし、二重にしない
export const monthly = (f) => {
  const a = asset(f.assetId),
    id = a && L.isDate(f.date) && M.payId(a, f.date.slice(0, 7)),
    t = id && S.record(id);
  return t && !t.deleted ? t.data : null;
};
const debtList = (f) => openItems('debt').filter((a) => !f.loan || a.loan);
const debtPick = (f) =>
  !f.id && debtList(f).length
    ? field(
        'どの借金',
        h`<select data-f="to" data-redraw>${option('', '新しく借りた', f.to || '')}${debtList(f).map((a) => option(a.id, `${assetName(a)}に追加`, f.to || ''))}</select>`,
      )
    : '';
// その資産・借金の、これまでの動き。押すと1件ずつ直せる
const past = (f) => {
  const list = f.id && asset(f.id) ? entries().filter((e) => e.assetId === f.id) : [];
  return list.length
    ? h`<h2 style="margin:18px 0 6px">これまでの記録</h2><div class="rows">${list.map((e) => entryRow(e, true))}</div>`
    : '';
};
// 株式の口座。税金の見込みに使うので、必ず選ぶ
const acctPick = (f) =>
  field(
    '口座',
    h`<select data-f="acct" data-redraw>${f.acct ? '' : option('', '選んでください（必須）', '')}${Object.entries(ACCT).map(([k, l]) => option(k, k === 'nisa' ? `${l}（2023年まで・枠の区別なし）` : l, f.acct))}</select>`,
  );
const borrowForm = (f) =>
  f.to
    ? h`${debtPick(f)}${note('同じ借金の残りと、預金・現金が増えます。奨学金のように、何回かに分けて受け取る借入に使います。')}`
    : h`${debtPick(f)}${field('借入元', h`<input data-f="lender" value="${f.lender || ''}" placeholder="例: みほん銀行" autocomplete="off">`)}${field('名前', h`<input data-f="name" value="${f.name || ''}" placeholder="任意。例: 引っ越しのローン" autocomplete="off">`)}${f.got === undefined ? '' : moneyField(f, 'interest', '利息の合計', '任意。残りに足し、同じ額を支出に記録します')}${moneyField(f, 'monthly', '毎月の返済額', '任意。入れると、毎月の返済を自動で記録します')}${dayField(f)}${f.id && !f.planned ? field('返済の記録を始める日', h`<input type="date" data-f="start" value="${f.start || ''}">`) : ''}
      ${note(f.opening ? '前からある借金として登録したものです。登録したときの預金・現金と収支は変わっていません。' : f.got !== undefined ? '金額は、通帳に入金された額です。預金・現金は、この額だけ増えます。' : '金額は、利息も含めてこれから払う合計です。預金・現金と借金が同じ額だけ増え、収支では、給与などの実収入とは分けて、「借入」として出します。')}${f.id ? note(f.planned ? '毎月の返済額や返済日を変えると、これからの返済に反映します。' : '毎月の返済額を入れると、「返済の記録を始める日」からの返済を自動で記録します。空なら明日からです。すでに支出に記録した返済があるときは、その後の日にしてください。') : ''}${past(f)}`;
// 支出と同じ、カテゴリ・お店・品目・メモの欄。返済などは合計に数えないので、カテゴリは任意にして畳んでおく
const WHERE = { repay: '返済先', pay: '支払先', lend: '預け先', buy: '購入先' };
const shared = (f) =>
  isOut(f)
    ? h`<button class="field fold" data-a="mv-set" data-k="catOpen" data-v="${f.catOpen ? '' : '1'}" aria-expanded="${String(!!f.catOpen)}"><span>カテゴリ</span><span>${f.categoryId ? catName(tagsOf(f)) : f.mt === 'pay' ? '自動（未払いと同じ）' : '任意（探すときに使います）'}<i>${f.catOpen ? '閉じる' : '選ぶ'}</i></span></button>${f.catOpen ? catPicker(f) : ''}${goods(f, WHERE[f.mt])}${field('メモ', memoInput(f.memo || ''))}${f.catOpen ? markPicker(f) : ''}`
    : '';
const openForm = (f) => openItems('deposit').filter((a) => formOf(a.form) === formOf(f.form));
const debtRow = (f) => (a) =>
  h`<label class="row"><input type="radio" name="debt" data-debt="${a.id}" ${f.assetId === a.id && 'checked'}><span class="mid"><span class="t wrap">${assetName(a)}</span><span class="s wrap">${ymd(a.date)}${a.lender && a.lender !== a.name ? `・${a.lender}` : ''}${a.monthly ? `・毎月 ${yen(a.monthly)}` : ''}</span></span><span class="amt num">${yen(S.money(FAR).items.get(a.id)?.left || 0)}</span></label>`;
const MOVES = {
  value: (f) =>
    h`${field('どれ', h`<span>${assetName(asset(f.assetId))}</span>`)}${moneyField(f, 'amount', `${ymd(f.date)}の額`)}${note('その日の額です。前の額との差を、利息や値動きとして損益に入れます。預金・現金は動きません。')}`,
  refund: (f) =>
    h`${field('メモ', memoInput(f.memo || ''))}${note('以前の画面で入れた記録です。今は、戻った分を収支や預金・現金に数えません。いらなければ削除してください。')}`,
  borrow: (f) =>
    h`${
      !f.id && f.loan
        ? catPicker({ ...f, kind: 'income' })
        : f.id
          ? h`<div class="field marks"><span>カテゴリ</span><div class="chips" role="group" aria-label="借入のカテゴリ">${choices(
              'mv-set',
              [
                ['1', loanName()],
                ['', '奨学金以外'],
              ],
              f.loan || '',
              { k: 'loan' },
            )}</div></div>`
          : ''
    }${borrowForm(f)}${!f.id && f.loan ? note('貸与型は、あとで返すお金です。実収入には数えず、借金として「資産」に残します。返したときは、「支出」の区分「借金返済」で記録します。') : ''}`,
  more: (f) =>
    isMoreBond(f)
      ? h`${field('どれ', h`<span>${assetName(asset(f.assetId))}</span>`)}${moneyField(f, 'amount', '買った額')}${dateField(f)}${field('メモ', memoInput(f.memo || ''))}${note('同じ債券を買い足した記録です。預金・現金から移します。')}${toValues(f.assetId)}`
      : h`${field('どの借金', h`<span>${assetName(asset(f.assetId))}</span>`)}${moneyField(f, 'amount', '追加で借りた額')}${dateField(f)}${note('同じ借金の残りと、預金・現金が増えます。奨学金のように、何回かに分けて受け取る借入に使います。')}`,
  repay(f) {
    if (!openItems('debt').length && !f.id)
      return none('登録した借金がありません。借りたときに「収入」の「借入」で記録すると、ここで返済を選べます。', 'borrow', '借入を入力');
    const a = asset(f.assetId),
      auto = !!a?.monthly && !f.id,
      was = auto && !f.part && monthly(f);
    const list = openItems('debt'),
      all = a && !list.some((o) => o.id === a.id) ? [a, ...list] : list;
    return h`<h2 class="dues-h">どの借金</h2><div class="rows">${(f.id && f.id === M.payId(a, f.date.slice(0, 7)) ? [a] : all).map(debtRow(f))}</div>${
      auto
        ? choice(f, 'part', [
            ['', '毎月の返済'],
            ['extra', '繰り上げ返済'],
          ])
        : ''
    }${was?.auto ? note(`${md(was.date)}に自動で記録した${yen(was.amount)}を、この金額と日付に置き換えます。`) : auto && !f.part ? note('この月の自動の返済の代わりに記録します。二重にはなりません。') : ''}
        ${shared(f)}${liveBox(f)}${!auto || f.part ? moneyField(f, 'left', '返したあとの残り', '任意。利息が減って、残りの合計が変わったときだけ') : ''}${note('預金・現金と借金の残りが減ります。実支出には数えません。残りより多く払った分だけを、利息・手数料として実支出に分けます。')}`;
  },
  pay(f) {
    const dues = duesOf(f);
    const p = payPlan(f, dues),
      base = dueBase(f),
      kinds = [...new Map(p.rows.map((x) => [leafOf(x.tags), x])).entries()],
      months = [...new Set(p.rows.filter((x) => L.isDate(x.date)).map((x) => mlabel(x.date.slice(0, 7))))];
    const share = (x) => (f.manual ? moneyField(f, `to:${x.id}`, `「${x.name}」に充てる額`, '', x.set === null ? '古い順' : '') : '');
    const row = (a) =>
      h`<label class="row"><input type="checkbox" data-due="${a.id}" ${f.sel.has(a.id) && 'checked'}><span class="mid"><span class="t wrap">${a.name}</span><span class="s wrap">${ymd(a.date)}・${catName(a.tags)}${a.date > f.date ? h`<br><span class="late">払った日より後の未払いです</span>` : ''}</span></span><span class="amt num">${yen(a.left)}</span></label>`;
    return h`<h2 class="dues-h stay">どの分<small class="num">${p.rows.length ? `${p.rows.length}件を選択中　残りの合計 ${yen(p.left)}` : 'まとめて払ったときは、いくつでも選べます'}</small></h2>
        ${dues.length > 1 ? h`<button class="btn" data-a="due-fit">払った額まで、古い順に選ぶ</button>` : ''}
        ${dueGroups(f, dues).map((g) => h`${g.list.length > 1 ? h`<div class="due-g"><b>${g.name}</b><small>${g.list.length}件 ${yen(sum(g.list.map((a) => a.left)))}</small><button data-a="due-all" data-ids="${g.list.map((a) => a.id).join(' ')}">${g.list.every((a) => f.sel.has(a.id)) ? 'すべて外す' : 'すべて選ぶ'}</button></div>` : ''}<div class="rows">${g.list.map(row)}</div>`)}
        ${f.news.map((k) => h`<div class="due-new"><div class="due-g"><b>ここで作る未払い</b><button data-a="due-cut" data-k="${k}">やめる</button></div>${moneyField(f, `amt:${k}`, '元の額', '手数料や加算額を除いた、本来払う額')}${dateField(f, `day:${k}`, '未払いになった日')}</div>`)}
        ${!dues.length && !f.news.length ? h`<p class="sub">まだ払っていない支出の記録がありません。下のボタンで、元の未払いをここで作れます。</p>` : ''}${h`<button class="btn" style="margin-top:12px" data-a="due-new">＋ 記録がない未払いを${f.news.length ? 'もう1件' : 'ここで'}作る</button>`}${f.news.length ? note(`納付期限など、本来払うはずだった日を入れます。その日の実支出として、カテゴリ「${catName(base?.tags || [])}」で「未払い」を記録し、この支払いと結び付けます。`) : ''}
        ${shared(f)}
        ${months.length ? note(`実支出には、未払いを記録した${months.length > 1 ? 'それぞれの月' : months[0]}に数えています。今回は預金・現金だけが減ります（手数料があれば、その分は今回の実支出になります）。`) : ''}
        ${liveBox(f)}${f.manual ? h`<h2 class="dues-h">内訳<small>空の欄には、残りを古い順に充てます</small></h2>${p.rows.map(share)}${moneyField(f, 'fee', '手数料・加算額', '空なら、余った額を手数料にします')}` : ''}
        ${p.rows.length ? h`<button class="btn" style="margin-top:12px" data-a="mv-set" data-k="manual" data-v="${f.manual ? '' : '1'}">${f.manual ? '内訳を自動に戻す' : '内訳を自分で決める'}</button>` : ''}
        ${kinds.length > 1 ? h`${field('手数料のカテゴリ', h`<select data-f="feeFrom" data-redraw>${option('', p.old ? '今の記録のまま' : '自動（いちばん多く払った分）', f.feeFrom)}${kinds.map(([k, x]) => option(k, catName(x.tags), f.feeFrom))}</select>`)}${note('選んだ分のカテゴリが分かれているので、手数料をどれに入れるかを選べます。')}` : ''}
        ${note('金額には、手数料や加算額も含めて、1回で実際に払った額を入れます。選んだ分の残りを超えた額を、手数料として分けます。')}`;
  },
  waive: (f) =>
    h`${which(f, openItems('due'), 'どの分')}${textLine('払わないことにする額', yen(f.id ? num(f.amount) : before(f)?.left || 0), '', 'flat')}${dateField(f)}${note('追納の期限が過ぎたときなどに使います。負債から外し、実収支ではその分を戻します。預金・現金は変わりません。')}`,
  lend: (f) =>
    h`${field('名前', h`<input data-f="name" value="${f.name || ''}" placeholder="例: ${{ bond: 'みほん国債', loan: '友人Aへの貸付' }[formOf(f.form).out] || 'みほん銀行の定期預金'}" autocomplete="off">`)}${dateField(f, 'due', '戻る予定日')}${brokerPick(f)}${shared(f)}${note(f.opening ? '登録しても、預金・現金と収支は変わりません。' : `預金・現金から移します。収支では、実支出とは分けて、「${formOf(f.form).outName}」として出します。`)}${note('戻る予定日は任意です。入れると、ホームの「これからの予定」に出します。')}${toValues(f.id)}${past(f)}`,
  back: (f) =>
    openForm(f).length || f.id
      ? h`${which(f, openForm(f), 'どれ')}${choice(f, 'part', [
          ['', '全部戻った'],
          ['some', '一部だけ'],
        ])}${textLine(`${formOf(f.form).name}の残り`, yen(before(f)?.left || 0), '', 'flat')}${liveBox(f)}${note('金額には、税金を引いた後の、受け取った額を入れます。')}${note(f.part ? '一部だけのときは、残りを減らすだけです。利息や損失は、全部戻ったときに計算します。' : `元の額との差は、「利息」として実収入に入れます。元の額より少ないときは損失になります。${formOf(f.form).out === 'bond' ? '満期の前に売ったときも、ここに入れます。' : ''}`)}`
      : none(`登録した${formOf(f.form).name}がありません。`, formOf(f.form).out, `${formOf(f.form).outName}を入力`),
  buy: (f) =>
    h`${
      f.id && !f.opening
        ? field('銘柄', h`<span>${assetName(asset(f.assetId))}</span>`)
        : h`${field(
            '銘柄',
            h`<input data-f="name" value="${f.name || ''}" list="stocks" placeholder="銘柄や商品の名前" autocomplete="off"><datalist id="stocks">${[
              ...new Set(
                S.assets()
                  .filter((a) => a.type === 'stock')
                  .map((a) => a.name),
              ),
            ].map((v) => h`<option value="${v}">`)}</datalist>`,
          )}${acctPick(f)}`
    }${shared(f)}${f.opening ? moneyField(f, 'price', '昨年末の時価', '任意。今年買ったものや、分からないときは空のまま') : ''}${liveBox(f)}${f.opening ? '' : note('金額は、手数料も含めて払った額です。')}${note(f.opening ? '時価を入れるまでは、この額を資産に載せます。登録しても、預金・現金と収支は変わりません。' : '同じ銘柄と口座をすでに持っていれば、買い足しになります。収入にも支出にも入りません。')}${f.acct === 'tokutei' ? note(`時価から、利益の${rate()}%を見込みの税金として引きます。`) : isNisa(f.acct) ? note('NISAは利益に税金がかからないので、見込みの税金は引きません。') : ''}${f.opening ? h`${toValues(f.id)}${past(f)}` : ''}`,
  sell: (f) =>
    openItems('stock').length || f.id
      ? h`${which(f, openItems('stock'), '銘柄')}${choice(f, 'part', [
          ['', '全部'],
          ['some', '一部だけ'],
        ])}${textLine('帳簿の額', yen(before(f)?.book || 0), '前の年末に資産へ載せた額か、買った額', 'flat')}${f.part ? h`${moneyField(f, 'held', '持っていた数')}${moneyField(f, 'sold', '売った数')}` : ''}${moneyField(f, 'tax', '引かれた税金', isNisa(asset(f.assetId)?.acct) ? 'NISAは0円' : '税率から自動で計算。実際の額に直せます')}${liveBox(f)}${note(`金額は、手数料を引いた額です。差額だけを、売った日の利益か損失に入れます。${f.part ? '帳簿の額と買った額は、売った数の割合で分けます。' : ''}`)}`
      : none('持っている株式や投資信託がありません。', 'buy', '株式購入を入力'),
};
const EDIT_TITLES = {
  borrow: '借金',
  more: '追加の借入',
  repay: '返済',
  pay: '支払い',
  waive: '払わないことにした記録',
  buy: '買った記録',
  sell: '売った記録',
  value: 'その日の額',
  refund: '立替の戻り',
};
const mvTitle = (f) => {
  if (swapOf(f) || (f.id && isOut(f))) return '記録を編集';
  if (!f.id) return { more: '追加の借入を記録', waive: '払わないことにする' }[f.mt] || '入力';
  const names = { ...EDIT_TITLES, ...(isMoreBond(f) && { more: formOf(asset(f.assetId).form).outName }), lend: formOf(f.form).name, back: formOf(f.form).backName };
  return `${f.opening ? '前からあるもの' : names[f.mt]}を編集`;
};
export const numText = (v) => (v === null || v === undefined ? '' : typeof v === 'number' ? v.toLocaleString('ja-JP') : String(v));
// 借りた・返したは、支出や収入と同じ金額の欄（expr）を使う
// 引き出しは、どの預け先かが決まっていれば、その種類にする
export const blank = (mt, o = {}) =>
  mt === 'back' && (o.assetId || o.form)
    ? blankOf(mt, { ...o, form: asset(o.assetId)?.form || o.form, assetId: o.assetId || openForm(o)[0]?.id })
    : blankOf(mt, o);
const blankOf = (mt, o) =>
  (mt === 'pay' ? payInit : (f) => f)({
    kind: 'mv',
    mt,
    amount: '',
    date: inputDate(),
    name: '',
    day: today().slice(8).replace(/^0/, ''),
    form: FORMS[0].form,
    part: '',
    opening: '',
    acct: '',
    own: [],
    off: [],
    assetId: FROM[mt] && mt !== 'pay' && !o.assetId ? openItems(FROM[mt])[0]?.id : undefined,
    ...(BIG.includes(mt) && { expr: String(num(o.amount) ?? ''), pad: touch && !o.id && !o.expr && num(o.amount) === null }),
    ...o,
  });
// 支出と収入、借入と返済を切り替えても、入れた金額と日付は残す
export const keepText = () => {
  const f = form;
  return { date: f?.date && L.isDate(f.date) ? f.date : inputDate(), expr: f?.expr || '', memo: f?.memo || '' };
};
export const keepTx = () => {
  const { place = '', item = '', categoryId = null, genreId = null, subId = null, own = [], off = [] } = form;
  return { ...keepText(), place, item, categoryId, genreId, subId, own, off };
};
// 保存してある返済などを、支出の入力の形にする。保存すると、over の記録と置き換わる
export function overForm(f) {
  const { data } = pieces(f.id),
    { tags, off, amount, date, ...rest } = data,
    c = S.describe({ tags, off });
  return {
    ...blankTx(),
    ...rest,
    categoryId: c.categoryId,
    genreId: c.genreId,
    subId: c.subId,
    own: c.own || [],
    off: c.off || [],
    over: f.id,
    mt: f.mt,
    refundSet: true,
    pad: false,
  };
}
// 入力のたびに、計算の結果だけを書き換える
export function moneyInput(el) {
  const f = form;
  if (!f) return;
  if (el.dataset.debt) {
    f.assetId = el.dataset.debt;
    return drawSheet();
  }
  if (el.dataset.due) {
    el.checked ? f.sel.add(el.dataset.due) : f.sel.delete(el.dataset.due);
    if (el.checked) f.news = f.news.filter((k) => f[`day:${k}`]);
    return drawSheet();
  } // 今ある未払いを選んだら、書きかけの「ここで作る」は外す
  if (el.dataset.loan) {
    el.checked ? f.sel.add(el.dataset.loan) : f.sel.delete(el.dataset.loan);
    return drawSheet();
  }
  if (f.kind === 'values' && ['day', 'jump'].includes(el.dataset.f)) {
    if (el.value) openDay(f, el.value);
    return drawSheet();
  }
  if (f.kind === 'values' && el.dataset.v) {
    const r = f.rows[el.dataset.v];
    r[el.dataset.p] = el.value;
    el.closest('.val').querySelector('.vt').innerHTML = valueText(r).toString();
  } else if (el.dataset.f === 'assetId')
    f.taxSet = false; // 銘柄を選び直したら、税金も計算し直す
  else if (!('live' in el.dataset) && el.dataset.f !== 'expr') return;
  if (el.dataset.f === 'tax') f.taxSet = el.value !== '';
  else autoTax(f);
  const o = document.querySelector('#out');
  if (o) o.innerHTML = h`${liveText(f)}`.toString();
}
// 入力し終えた金額に、3桁ごとの区切りを付ける
export function tidyNumber(el) {
  const f = form,
    k = el.dataset.f;
  if (!f || f.kind === 'rate' || el.type === 'date' || !(k || el.dataset.v) || !el.closest('.money')) return;
  if (el.dataset.v && el.dataset.p !== 'price') {
    const d = dec(el.value);
    if (d !== null) f.rows[el.dataset.v][el.dataset.p] = el.value = d.toLocaleString('ja-JP', { maximumFractionDigits: 6 });
    return;
  }
  const v = num(el.value);
  if (v === null) return;
  el.value = v.toLocaleString('ja-JP');
  if (el.dataset.v) f.rows[el.dataset.v].price = el.value;
  else f[k] = el.value;
}

Object.assign(sheets, {
  mv(f) {
    const from = FROM[f.mt],
      swap = swapOf(f),
      can = f.id || !from || f.mt === 'pay' || openItems(from).length,
      two = f.expr !== undefined;
    autoTax(f);
    // 金額、日付と、いちばん下の区分の位置は、支出や収入の入力と同じにする
    const top =
      two &&
      h`${f.id || swap ? '' : kindSeg(formSide(f))}${amountBox(f)}${dateField(f, 'date', f.opening ? '登録した日' : '日付')}`;
    return shell(
      mvTitle(f),
      h`${top}${swap ? note(`保存すると、開いた記録を「${splitName(splitOf(f))}」に変えます。${/lent|due/.test(splitOf({ ...originOf(f).data, kind: 'tx' })) ? '' : '預金・現金は変わりません。'}`) : ''}${MOVES[f.mt](f)}${two && (!f.id || isOut(f)) ? splitPick(f) : ''}`,
      f.pad ? padKeys() : can ? foot(f) : '',
      can ? '保存' : '',
    );
  },
  stockname: (f) =>
    shell(
      '銘柄を編集',
      h`${field('銘柄', h`<input data-f="name" value="${f.name}" autocomplete="off">`)}${acctPick(f)}${toValues(f.id)}${past(f)}`,
      foot(f),
      '',
    ),
});

Object.assign(submits, {
  async mv(f, next) {
    if (!(await saveMv(f))) return;
    if (f.undo) toastUndo(`「${splitName(splitOf(f))}」に変えました`, f.undo);
    else entered(f);
    if (!next) return true;
    openSheet(blankTx({ date: f.date }));
    render(true);
  },
  stockname: async (f) => {
    const { id } = f,
      { data } = S.record(id),
      name = f.name.trim();
    if (!name) return stop('銘柄を入力してください');
    if (sameStock(f, name)) return stop('同じ銘柄と口座が、もう登録されています');
    await putAll([{ id, kind: 'asset', data: { ...data, name, acct: f.acct } }]);
    toast('保存しました');
    return true;
  },
});

Object.assign(actions, {
  mv: (d) =>
    openSheet(
      blank(MOVE_OF[d.v]?.mt || d.v, {
        ...(MOVE_OF[d.v] && !d.id && { form: MOVE_OF[d.v].form }),
        ...(d.id && { assetId: d.id }),
        ...(d.p && { part: d.p }),
      }),
    ),
  'mv-set': (d) => {
    const f = form;
    f[d.k] = d.v;
    autoTax(f);
    drawSheet();
  },
  'mv-del': () => {
    const f = form,
      a = asset(f.id),
      move = !a && S.moves().find((m) => m.id === f.id),
      pays = f.mt === 'pay' ? paysOf(move) : move ? [move] : [],
      fee = move && feeOf(move),
      ids = a
        ? [
            a.id,
            ...S.moves()
              .filter((m) => m.assetId === a.id)
              .flatMap((m) => [m.id, feeOf(m)?.id].filter(Boolean)),
            ...[`int-${a.id}`].filter((i) => S.record(i) && !S.record(i).deleted),
          ]
        : pays.length
          ? [...pays.map((m) => m.id), ...(fee ? [fee.id] : [])]
          : [f.id];
    const go = () => removeAll(ids);
    if (a && ids.length > 1)
      confirmSheet(
        `「${assetName(a)}」を削除しますか？`,
        `これまでの返済や借り足し、売買などの記録${ids.length - 1}件も消え、預金・現金の計算からも外れます。返し終わったときや売ったときは、削除せずに「返した」「売った」を記録してください。`,
        '削除する',
        go,
      );
    else return go();
  },
  'asset-edit': (d) => {
    const a = asset(d.id);
    if (!a) return;
    if (a.type === 'stock') {
      if (a.opening) openSheet(blank('buy', { ...a, opening: '1', amount: numText(a.opening.cost), price: numText(a.opening.price) }));
      else openSheet({ kind: 'stockname', id: a.id, name: a.name, acct: a.acct });
    } else
      openSheet(
        blank(a.type === 'debt' ? 'borrow' : 'lend', {
          ...a,
          ...(a.type === 'deposit' && formParts(a)),
          loan: a.loan ? '1' : '',
          amount: numText(a.got ?? a.amount),
          planned: !!a.monthly,
          interest: numText(a.got !== undefined && a.amount > a.got ? a.amount - a.got : ''),
          monthly: numText(a.monthly || ''),
          day: numText(a.day || 1),
          opening: a.opening ? '1' : '',
        }),
      );
  },
  'move-edit': (d) => {
    const m = S.moves().find((i) => i.id === d.id);
    if (!m) return;
    if (m.type === 'set')
      return confirmSheet(
        '実際の額に合わせた記録',
        `${ymd(m.date)}に、預金・現金を${yen(m.amount)}に合わせました。取り消すと、合わせる前の計算に戻ります。`,
        '取り消す',
        async () => {
          await S.remove([m.id]);
          render(true);
        },
      );
    if (m.type === 'shares')
      return confirmSheet(
        m.why === 'split' ? '株式分割' : '移管',
        `${ymd(m.date)}に、「${assetName(asset(m.assetId))}」の株数が${m.qty.toLocaleString()}増えた記録です。買った額と預金・現金は変わりません。`,
        '削除',
        async () => {
          await S.remove([m.id]);
          render(true);
        },
      );
    const one = m.type === 'pay' ? paysOf(m).find((o) => o.was || o.tags || o.place || o.memo) || paysOf(m)[0] : m,
      more = (m.type === 'repay' && feeOf(m)?.amount) || 0;
    openSheet(
      blank(m.type, {
        ...one,
        ...(OUTS.includes(m.type) && formParts(one)),
        amount: numText(m.amount + more),
        left: numText(m.left),
        tax: numText(m.tax),
        taxSet: true,
        held: numText(m.held),
        sold: numText(m.sold),
        part: m.part || m.held ? 'some' : '',
      }),
    );
  },
});
