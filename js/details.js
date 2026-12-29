// 「資産」の内訳を押したときの詳細
import * as L from './lib.js';
import * as M from './money.js';
import * as S from './store.js';
import { acctLabel, asset, assetName, balances, duePays, itemOf, lotsApart, lotsOf, openItems, rate } from './assets.js';
import { byForm, dayName } from './balance.js';
import { seenAssets } from './basis.js';
import { h } from './html.js';
import { signed, sum, today, yen } from './lib.js';
import { ALL_FORMS, FORMS, PAY, formOf } from './names.js';
import { actions, sheets } from './registry.js';
import { entries, entryRow } from './rows.js';
import { openSheet, shell } from './sheet.js';
import { mlabel, note, textLine, ymd } from './ui.js';
import { tri } from './values.js';

// 返し終わった借金も、あとから記録を見たり直したりできるようにする
export const doneRow = (a, act, sub) =>
  h`<button class="row" data-a="${act}" data-id="${a.id}"><span class="mid"><span class="t">${assetName(a)}</span><span class="s">${sub}</span></span></button>`;
export const folded = (name, list) =>
  list.length
    ? h`<details class="td-bad"><summary style="color:var(--accent)">${name}（${list.length}件）</summary><div class="rows">${list}</div></details>`
    : '';
const bigNum = (l, v) =>
  h`<p class="sub" style="margin-top:10px">${l}</p><p class="num" style="font-size:1.9rem;font-weight:700">${yen(v)}</p>`;
const btns = (...b) => h`<div class="btns" style="margin-top:18px">${b}</div>`;
const MOVED = {
  income: '収入',
  tx: '支出',
  debt: '借入',
  more: '追加の借入',
  repay: '借金返済',
  pay: PAY,
  ...Object.fromEntries(
    ALL_FORMS.flatMap((f) => [
      [f.out, f.outName],
      [f.back, f.backName],
    ]),
  ),
  buy: '株式購入',
  sell: '株式売却',
  set: '実際の額に合わせた分',
};
// 債券の行。買った分ごとに並べるか、1つにまとめるか
const lotRows = (a) => {
  const l = lotsOf(a).filter((x) => x.date <= today());
  if (lotsApart(a, today()))
    return l.map((x) => ({ id: x.id, name: a.name, due: a.due, act: x === l.find((o) => o.id === a.id) ? 'asset-edit' : 'move-edit', text: `${ymd(x.date)}に購入`, left: x.amount }));
  return [{ id: a.id, name: a.name, due: a.due, act: 'asset-edit', text: `${ymd((l[0] || a).date)}から${l.length > 1 ? `・${l.length}回の購入` : ''}`, left: itemOf(a.id).left }];
};
const DETAILS = {
  cash() {
    const st = S.start(),
      first = `${today().slice(0, 7)}-01`,
      prev = S.money(L.addDays(first, -1)),
      s = balances(),
      by = new Map();
    for (const e of s.log)
      if (e.date >= first && e.cash) {
        const k =
          e.kind === 'more' && e.form ? formOf(e.form).out : e.kind === 'open' ? (e.r.type === 'deposit' ? formOf(e.r.form).out : e.r.type) : e.kind === 'back' ? formOf(e.form).back : e.kind;
        by.set(k, (by.get(k) || 0) + e.cash);
      }
    return [
      '預金・現金',
      h`${bigNum('今の額', s.cash)}<h2 style="margin:18px 0 6px">${Number(first.slice(5, 7))}月の動き</h2><div class="rows">${textLine(prev.started ? `${Number(L.addDays(first, -1).slice(5, 7))}月末` : `${ymd(st.date)}の始まり`, yen(prev.started ? prev.cash : st.cash))}${Object.keys(
        MOVED,
      )
        .filter((k) => by.has(k))
        .map((k) =>
          textLine(MOVED[k], signed(by.get(k))),
        )}</div>${note(`${ymd(st.date)}の0円から、すべての記録で計算しています。カードで払った分は、使った日に引いています。`)}${folded(
        '以前の画面で入れた記録',
        entries()
          .filter((e) => ['set', 'refund'].includes(e.type))
          .map((e) => entryRow(e, true)),
      )}`,
    ];
  },
  deposits(f) {
    const k = ALL_FORMS.find((o) => o.out === f.v) || FORMS[0],
      list = openItems('deposit').filter((a) => !a.hide && formOf(a.form) === k);
    return [
      k.name,
      h`${bigNum('合計（残り）', byForm(balances(), k))}<div class="rows" style="margin-top:8px">${list.flatMap(lotRows).map((a) => h`<button class="row" data-a="${a.act}" data-id="${a.id}"><span class="mid"><span class="t">${a.name}</span><span class="s wrap">${a.text}${a.due ? `・戻る予定 ${ymd(a.due)}` : ''}</span></span><span class="amt num">${yen(a.left)}</span></button>`)}</div>${list.some((a) => lotsApart(a, today())) ? note('同じ債券を違う単価で買った分は、最初の時価が入るまで、買った額で1回ずつ並べます。') : ''}${folded(
        '全部戻ったもの',
        seenAssets()
          .filter((a) => a.type === 'deposit' && formOf(a.form) === k && a.date <= today() && !(itemOf(a.id)?.left > 0))
          .map((a) => doneRow(a, 'asset-edit', `${ymd(lotsOf(a)[0].date)}に${yen(sum(lotsOf(a).map((x) => x.amount)))}`)),
      )}${note(k.old ? '前の版で「そのほか」を選んだ記録です。種類は、記録を開いて「区分」から選び直せます。' : `「入力」の区分「${k.outName}」と「${k.backName}」で記録します。`)}`,
    ];
  },
  stocks() {
    const list = openItems('stock');
    return [
      '株式・投資信託',
      h`${bigNum('資産に載せている額', balances().stock)}<div class="rows" style="margin-top:8px">${list.map((a) => {
        const i = itemOf(a.id);
        return h`<button class="row stock" data-a="asset-edit" data-id="${a.id}"><span class="top"><b>${a.name}</b><span class="tagx">${acctLabel(a)}</span></span><span class="s">買った額 ${yen(i.cost)}</span>${
          i.price
            ? tri([
                [`${i.valued.endsWith('-12-31') ? `${i.valued.slice(0, 4)}年末` : ymd(i.valued)}の時価`, yen(i.price)],
                ['見込みの税金', yen(i.tax ? -i.tax : 0)],
                [i.book === i.price - i.tax ? '差し引いた額' : '差し引いた額（その後の買い足しも含む）', yen(i.book)],
              ])
            : tri([['いま載せている額', yen(i.book)]])
        }</button>`;
      })}</div>${folded(
        '全部売ったもの',
        S.assets()
          .filter((a) => a.type === 'stock' && !list.includes(a))
          .map((a) => doneRow(a, 'asset-edit', '')),
      )}<div class="sumline" style="margin-top:14px"><span>見込みの税率</span><b class="num">${rate()}%</b><button class="btn sm" data-a="rate">変える</button></div>${note('銘柄を押すと、これまでの記録と年末の時価を直せます。購入、売却、時価は「入力」から記録します。時価は、好きな日付で何回でも入れられます。')}${note('時価を入れるまでは、買った額のままです。時価を入れると、前の時価（なければ買った額）との差を、その日の損益に入れます。')}`,
    ];
  },
  due(f) {
    const a = asset(f.id),
      left = itemOf(f.id)?.left || 0,
      list = duePays(f.id).sort((q, r) => (q.date < r.date ? 1 : -1));
    return [
      a.name,
      h`${bigNum('まだ払っていない額', left)}<div class="rows" style="margin-top:8px">${textLine('元の支出', yen(a.amount), ymd(a.date))}</div>${btns(left ? h`<button class="btn" data-a="mv" data-v="waive" data-id="${a.id}">払わないことにした</button>` : '', h`<button class="btn" data-a="due-edit" data-id="${a.id}">元の支出を直す</button>`)}${left ? note(`払ったときは、「入力」の区分「${PAY}」で記録します。`) : ''}${list.length ? h`<h2 style="margin:20px 0 6px">これまでの記録</h2><div class="rows">${list.map((m) => h`<button class="row" data-a="move-edit" data-id="${m.id}"><span class="mid"><span class="t">${ymd(m.date)}</span><span class="s">${m.type === 'waive' ? '払わないことにした' : '払った（手数料を除く）'}</span></span><span class="amt num">${yen(m.amount)}</span></button>`)}</div>` : ''}`,
    ];
  },
  debt(f) {
    const a = asset(f.id),
      left = itemOf(f.id)?.left || 0,
      p = M.nextPayment(a, left, today()),
      list = S.moves()
        .filter((m) => m.assetId === a.id)
        .sort((q, r) => (q.date < r.date ? 1 : -1))
        .slice(0, 12),
      more = S.moves().filter((m) => m.assetId === a.id && m.type === 'more'),
      all = a.amount + sum(more.map((m) => m.amount)),
      done = all ? Math.min(1, Math.max(0, 1 - left / all)) : 1;
    return [
      a.name,
      h`${bigNum('残り（これから払う合計）', left)}<i class="prog" style="--p:${done * 100}%"></i><p class="sub">${p ? `このまま返すと、あと${p.times}回、${mlabel(p.last)}に終わる見込みです。` : left ? '毎月の返済額が入っていないので、返したときに記録します。' : '返し終わりました。'}</p><div class="rows" style="margin-top:8px">${a.lender ? textLine('借入元', a.lender) : ''}${textLine(a.opening ? '登録したときの残り' : '借りた額', yen(all - (a.got !== undefined ? a.amount - a.got : 0)), more.length ? `${ymd(a.date)}から${more.length + 1}回` : ymd(a.date))}${a.got !== undefined && a.amount > a.got ? textLine('利息の合計', yen(a.amount - a.got)) : ''}${a.monthly ? textLine('毎月の返済', yen(a.monthly), `毎月${dayName(a.day)}`) : ''}</div>${btns(h`<button class="btn" data-a="asset-edit" data-id="${a.id}">内容を直す</button>`)}${list.length ? h`<h2 style="margin:20px 0 6px">最近の記録</h2><div class="rows">${list.map((m) => h`<button class="row" data-a="move-edit" data-id="${m.id}"><span class="mid"><span class="t">${ymd(m.date)}</span><span class="s">${m.type === 'more' ? '追加で借りた' : m.auto ? '返済（自動で記録）' : '返済'}</span></span><span class="amt num">${yen(m.amount)}</span></button>`)}</div>` : ''}`,
    ];
  },
};
const detail = (of) => (d) => openSheet({ kind: 'detail', of, id: d.id, v: d.v });

Object.assign(sheets, {
  // 資産の内訳を見る画面
  detail(f) {
    return shell(...DETAILS[f.of](f), '', '');
  },
});

Object.assign(actions, {
  cash: detail('cash'),
  deposits: detail('deposits'),
  stocks: detail('stocks'),
  debt: detail('debt'),
  due: detail('due'),
  'due-edit': (d) => {
    const t = S.txs().find((i) => i.id === d.id);
    if (t) actions.edit({ id: t.id });
  },
});
