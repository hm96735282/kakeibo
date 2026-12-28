// 前の記録を今の形に合わせるための、一度だけの案内（出張、ガソリン、奨学金、立替の戻り、源泉徴収票）
import * as L from './lib.js';
import * as M from './money.js';
import * as S from './store.js';
import { assetName, itemOf, putAll } from './assets.js';
import { $, sheet } from './dom.js';
import { h } from './html.js';
import { FAR, signed, sum, today, yen } from './lib.js';
import { actions, sheets, submits } from './registry.js';
import { render, toastUndo } from './screen.js';
import { closeSheet, confirmSheet, drawSheet, form, openSheet, shell } from './sheet.js';
import { categories, groups, live, memo, node, recs, txs } from './store.js';
import { change, retag } from './tagedit.js';
import { markLabels } from './tags.js';
import { catNames, catPath, choices, field, fulldate, nbtn, notice, option, textLine, toast, ymd } from './ui.js';

let fuelDone = null;
const UNDO_NOTE = '「元に戻す」は、この画面を開いている間だけ使えます。1件ずつなら、記録の編集画面でいつでも変えられます。';
// これまでの出張の記録を1件ずつ確かめる案内。すべて決めたら出さない
export function tripNotice() {
  const n = tripTargets().length;
  return n
    ? notice(
        '💼',
        `出張の記録を1件ずつ確かめる（残り${n.toLocaleString()}件）`,
        '「立替払い」にするか「実支出」のままにするかを選びます。途中でやめても、続きから始められます。',
        nbtn('確かめる', 'trip', 'pri'),
      )
    : '';
}
// これまでのガソリンの記録を、集計タグを見て小カテゴリの「車」と「バイク」に分ける。決められない記録は1件ずつ選ぶ
export function fuelNotice() {
  if (fuelDone)
    return notice(
      '⛽',
      `ガソリンの記録${fuelDone.count.toLocaleString()}件を分けました`,
      UNDO_NOTE,
      h`${nbtn('元に戻す', 'fuel-undo')}${nbtn('閉じる', 'fuel-ok', 'pri')}`,
    );
  const f = fuelTargets();
  if (!f) return '';
  const sure = f.car.length + f.bike.length;
  return notice(
    '⛽',
    sure ? 'これまでのガソリンの記録を、車とバイクに分ける' : '車かバイクか決まっていないガソリンの記録',
    `${sure ? `集計タグから分けられるのは${sure.toLocaleString()}件です。` : ''}${f.rest.length ? `${sure ? 'このほかに、' : ''}タグでは決められない記録が${f.rest.length.toLocaleString()}件あります。` : ''}`,
    h`${sure ? '' : nbtn('このままにする', 'fuel-leave')}${nbtn(sure ? '確認する' : '選ぶ', 'fuel', 'pri')}`,
  );
}
// 次に確かめる出張の記録。「1つ前に戻す」の直後は、その記録に戻る
const tripNow = (f) => {
  const left = tripTargets();
  return left.find((t) => t.id === f.at) || left.find((t) => !f.skip.has(t.id));
};
// 前からあった借入と返済を「奨学金 › 貸与型」に移した知らせと、ふつうの支出に入っていそうな返済の案内
export function loanNotices(notice, btn) {
  const ids = new Set(
      S.assets()
        .filter((a) => a.loan === 'auto')
        .map((a) => a.id),
    ),
    n = (type) => S.moves().filter((m) => m.type === type && ids.has(m.assetId)).length,
    back = n('repay'),
    found = S.setting('loanKeep') ? [] : loanPays();
  return [
    ids.size &&
      !S.setting('loanSeen') &&
      notice(
        '🎓',
        `借入${ids.size + n('more')}件と返済${back}件を「奨学金 › 貸与型」に移しました`,
        '金額・日付・借金の残り・収支は変わっていません。奨学金ではないものは、「資産」でその借金を開き、「内容を直す」で「奨学金以外」に変えられます。',
        btn('確認した', 'loan-seen'),
      ),
    found.length &&
      notice(
        '🎓',
        `支出に、奨学金の返済と思われる記録が${found.length}件あります`,
        '選んだものを、借金の返済に移せます。',
        btn('確かめる', 'loan-pays', 'pri'),
      ),
  ];
}
// 奨学金の返済と思われる支出。sure は、奨学金の返済と書いてあるか、お店が借入元と同じもの。same は、同じ月に同じ額の返済がもうあるもの
function loanPays() {
  const debts = S.assets().filter((a) => a.type === 'debt' && a.loan);
  if (!debts.length) return [];
  const names = debts
      .flatMap((a) => [a.lender, a.name])
      .map((v) => L.nameKey(v))
      .filter((s) => s.length > 1),
    pays = new Set(
      S.moves()
        .filter((m) => m.type === 'repay' && debts.some((a) => a.id === m.assetId))
        .map((m) => `${m.date.slice(0, 7)}-${m.amount}`),
    );
  return S.txs()
    .filter((t) => t.amount > 0 && !t.refund && !t.due && !t.incomeId && !t.excluded && !String(t.id).startsWith('int-'))
    .flatMap((t) => {
      const s = L.nameKey([t.place, t.item, t.memo, ...catPath(t)].filter(Boolean).join(' ')),
        who = [t.place, t.item].map((v) => L.nameKey(v)),
        from = names.some((n) => who.includes(n)),
        word = /奨学|学生支援機構|jasso/.test(s);
      if (!word && !from) return [];
      const same = pays.has(`${t.date.slice(0, 7)}-${t.amount}`);
      return [{ ...t, same, sure: !same && !/手数料|保証料|利息|延滞/.test(s) && (from || /返済|返還/.test(s)) }];
    });
}
// 選んだ支出を返済に変えたときの記録。元の支出の内容は was に残す。over は、借金の残りより多いか、借りる前の日付で、返済にできないもの
function loanMoves(f) {
  const list = f.list.filter((t) => f.sel.has(t.id)),
    rows = list.map((t) => ({
      id: `repay-${t.id}`,
      kind: 'move',
      data: {
        type: 'repay',
        assetId: f.to,
        amount: t.amount,
        date: t.date,
        createdAt: t.createdAt || Date.now(),
        memo: [t.place, t.item, t.memo].filter(Boolean).join('・'),
        was: S.record(t.id).data,
      },
    })),
    ids = new Set(rows.map((r) => r.id));
  const l = {
      start: S.start(),
      assets: S.assets(),
      moves: [...S.moves(), ...rows.map((r) => ({ id: r.id, ...r.data }))],
      txs: S.txs().filter((t) => t.due),
      incomes: [],
    },
    s = M.run(l, FAR),
    paid = new Map(s.log.filter((e) => ids.has(e.r.id)).map((e) => [e.r.id, e.paid]));
  return { list, rows, over: rows.filter((r) => paid.get(r.id) !== r.data.amount), left: M.run(l, today()).items.get(f.to)?.left || 0 };
}
// 以前の「源泉徴収票と照らし合わせる」で、差としてまとめて足した給与
export const slipPays = () =>
  S.incomes()
    .filter((t) => /^slip-\d{4}$/.test(t.id))
    .sort((a, b) => (a.date < b.date ? -1 : 1));
// これまでの出張の記録を、立替払いにするか実支出のままにするか、1件ずつ本人が決める。
// 決めた印は記録ごとに別に持つ。受け渡した端末でも繰り返さず、あとで区分を直しても聞き直さない。
// once は、以前の「まとめて変える」操作を済ませた印。参加費は、あとから対象に加えた
const TRIPS = [
  { once: 'setting-refundOnce', ids: ['k10-1', 'k10-2'], before: Date.parse('2026-12-28T06:00:00+09:00') },
  { once: 'setting-refundFee', ids: ['k10-3'], before: Date.parse('2026-12-28T16:45:00+09:00') },
];
const tripMark = (id) => `setting-trip-${id}`;
const tripTargets = () =>
  memo('trips', () => {
    const left = TRIPS.filter((x) => !live(x.once));
    return left.length
      ? txs().filter(
          (t) =>
            !t.refund && !t.due && left.some((x) => x.ids.includes(t.genreId) && (t.createdAt || 0) < x.before) && !live(tripMark(t.id)),
        )
      : [];
  });
const decideTrip = (id, lent) =>
  change([
    ...(lent ? [{ id, kind: 'tx', data: { ...recs.get(id).data, refund: 'wait' } }] : []),
    { id: tripMark(id), kind: 'setting', data: { value: lent ? 'lent' : 'real' } },
  ]);
// これまでのガソリン（k08-7）の記録を、小カテゴリの「車」と「バイク」に分ける。決められない記録が残っている間は続けられる
const FUEL = 'setting-fuelOnce',
  FUEL_DONE = { id: FUEL, kind: 'setting', data: { value: true } };
const named = (list, name) => list.find((x) => x.name === name);
function fuelTargets() {
  const kids = node('k08-7')?.kids || [],
    car = named(kids, '車'),
    bike = named(kids, 'バイク'),
    tops = groups().filter((g) => !g.parent),
    list = !live(FUEL) && car && bike ? txs().filter((t) => t.genreId === 'k08-7' && !t.subId) : [];
  if (!list.length) return null;
  const out = { car: [], bike: [], rest: [] },
    has = (t, name) => t.marks.includes(named(tops, name)?.id);
  for (const t of list) {
    const c = has(t, '車'),
      b = has(t, 'バイク');
    out[c === b ? 'rest' : c ? 'car' : 'bike'].push(t);
  }
  return out;
}
// sides: 記録のID → 'car' か 'bike'。記録に付けた集計タグはそのまま残る
function splitFuel(sides) {
  const f = fuelTargets(),
    n = node('k08-7'),
    to = { car: named(n.kids, '車').id, bike: named(n.kids, 'バイク').id },
    left = f.rest.some((t) => !sides.has(t.id));
  return change([...retag(new Map([...sides].map(([id, s]) => [id, [...n.path, to[s]]]))), ...(left ? [] : [FUEL_DONE])]);
}
const leaveFuel = () => change([FUEL_DONE]);

Object.assign(sheets, {
  // 出張の記録を1件ずつ見て、立替払いか実支出かを決める
  trip(f) {
    const left = tripTargets(),
      t = tripNow(f),
      back = f.done.length ? h`<button class="btn" data-a="trip-undo">1つ前に戻す</button>` : '';
    f.shown = performance.now();
    if (!t)
      return shell(
        '出張の記録を確かめる',
        left.length
          ? h`<p style="margin:24px 0 8px"><b>「あとで決める」にした記録が${left.length.toLocaleString()}件あります。</b></p><p class="sub">今は実支出のまま変わっていません。閉じても、ホームのお知らせから続けられます。</p>`
          : h`<p style="margin:24px 0 8px"><b>すべて決めました。</b></p><p class="sub">あとから変えるときは、記録の編集画面で区分を選び直してください。</p>`,
        h`<div class="sh-foot">${back}${left.length ? h`<button class="btn pri" data-a="trip-again">続けて決める</button>` : h`<button class="btn pri" data-a="close">閉じる</button>`}</div>`,
        '',
      );
    const marks = markLabels(S.groups())(t.marks),
      line = (k, v) => v && h`<div class="tr"><dt>${k}</dt><dd>${v}</dd></div>`;
    return shell(
      '出張の記録を確かめる',
      h`<p class="sub num" style="margin:10px 0 0">残り${left.length.toLocaleString()}件${f.count ? `（今回${f.count.toLocaleString()}件を決めました）` : ''}</p>
      <p class="trip-amt num">${yen(t.amount)}</p>
      <dl class="trip">${line('日付', `${t.date.slice(0, 4)}年${fulldate(t.date).replace(/^\d+年/, '')}`)}${line('カテゴリ', catNames(t))}${line('お店', t.place || 'なし')}${line('品目', t.item)}${line('メモ', t.memo || 'なし')}${line('集計タグ', marks.map((x) => `#${x}`).join(' '))}${line('集計', t.excluded ? '集計に含めない' : '')}</dl>
      <p class="sub" style="margin-top:14px">会社などからあとで戻る支出は「立替払い」です。選ぶまでは、今のまま変わりません。</p>`,
      h`<div class="sh-foot wrap"><button class="btn" data-a="trip-pick" data-v="real" data-id="${t.id}">実支出のまま</button><button class="btn pri" data-a="trip-pick" data-v="lent" data-id="${t.id}">立替払いにする</button>${back}<button class="btn" data-a="trip-pick" data-v="later" data-id="${t.id}">あとで決める</button></div>`,
      '',
    );
  },
  fuel(f) {
    const n = f.car.length + f.bike.length + f.picks.size,
      line = (name, list) =>
        h`<div class="row"><span class="mid"><span class="t">ガソリン › ${name}</span></span><span class="amt num">${yen(list.reduce((s, t) => s + t.amount, 0))}<small>${list.length.toLocaleString()}件</small></span></div>`;
    return shell(
      'ガソリンを車とバイクに分ける',
      h`${f.car.length + f.bike.length ? h`<h2 style="margin:14px 0 4px">集計タグから分ける記録</h2><div class="rows">${line('車', f.car)}${line('バイク', f.bike)}</div>` : ''}
      ${
        f.rest.length
          ? h`<h2 style="margin:18px 0 4px">タグでは決められない記録（${f.rest.length.toLocaleString()}件）</h2><p class="sub">「車」と「バイク」のどちらのタグもないか、両方が付いています。選ばなかった記録は、小カテゴリなしのまま残ります。</p><div class="rows">${f.rest
              .slice(0, f.max)
              .map(
                (t) =>
                  h`<div class="row fuel"><span class="mid"><span class="t">${fulldate(t.date)}　<b class="num">${yen(t.amount)}</b></span><span class="s">${[t.place, t.item, t.memo].filter(Boolean).join('・')}</span>${
                    t.marks.length
                      ? h`<span class="s tags">${markLabels(S.groups())(t.marks)
                          .map((x) => `#${x}`)
                          .join(' ')}</span>`
                      : ''
                  }</span><span class="chips">${choices(
                    'fuel-pick',
                    [
                      ['car', '車'],
                      ['bike', 'バイク'],
                    ],
                    f.picks.get(t.id),
                    { id: t.id },
                  )}</span></div>`,
              )}</div>${f.rest.length > f.max ? h`<button class="btn sm" data-a="fuel-more">さらに表示（残り${(f.rest.length - f.max).toLocaleString()}件）</button>` : ''}`
          : ''
      }
      <p class="sub" style="margin-top:14px">金額・日付・個別のタグは変わりません。もう一方の端末には、ファイルの受け渡しで反映されます。</p>`,
      h`<div class="sh-foot"><button class="btn pri" data-a="submit" ${!n && 'disabled'}>${n.toLocaleString()}件を分ける</button></div>`,
      '',
    );
  },
  // 支出に入っている奨学金の返済を選んで、借金の返済に移す画面
  'loan-pays'(f) {
    const debts = S.assets().filter((a) => a.type === 'debt' && a.loan),
      p = loanMoves(f),
      total = sum(p.list.map((t) => t.amount)),
      bad = new Set(p.over.map((r) => r.id)),
      years = L.groupSum(p.list, (t) => t.date.slice(0, 4)).sort((a, b) => (a.key < b.key ? -1 : 1));
    return shell(
      '奨学金の返済を選ぶ',
      h`<p class="sub" style="margin:4px 0 12px">支出から、借金の返済に移します。確かに返済と分かるものには、はじめからチェックを付けています。</p>
        ${debts.length > 1 ? field('どの奨学金', h`<select data-f="to" data-redraw>${debts.map((a) => option(a.id, assetName(a), f.to))}</select>`) : textLine('どの奨学金', assetName(debts[0]))}
        <div class="rows">${f.list.map(
          (t) =>
            h`<label class="row"><input type="checkbox" data-loan="${t.id}" ${f.sel.has(t.id) && 'checked'}><span class="mid"><span class="t wrap">${[t.place, t.item].filter(Boolean).join('・') || S.node(t.subId || t.genreId || t.categoryId)?.name || '支出'}</span><span class="s wrap">${ymd(t.date)}・${catPath(t).join(' › ')}${t.memo ? `・${t.memo}` : ''}</span>${t.same ? h`<span class="s wrap late">同じ月に、同じ額の返済がもうあります</span>` : ''}${bad.has(`repay-${t.id}`) ? h`<span class="s wrap late">借りた日より前か、借金の残りより多いので、移せません</span>` : ''}</span><span class="amt num">${yen(t.amount)}</span></label>`,
        )}</div>
        <h2 style="margin:18px 0 6px">移したあと</h2><div class="rows">${textLine('過去の実支出', signed(-total), years.length ? years.map((y) => `${y.key}年 ${signed(-y.sum)}`).join('、') : '変わりません')}${textLine('借金の残り（今日）', yen(p.left), `今は ${yen(itemOf(f.to)?.left || 0)}`)}${textLine('預金・現金', '変わりません')}</div>`,
      h`<div class="sh-foot"><button class="btn" data-a="loan-keep">すべて支出のまま</button><button class="btn pri" data-a="submit" ${(!p.list.length || p.over.length) && 'disabled'}>${p.list.length}件を返済に移す</button></div>`,
      '',
    );
  },
});

Object.assign(submits, {
  async fuel(f) {
    const sides = new Map([...f.car.map((t) => [t.id, 'car']), ...f.bike.map((t) => [t.id, 'bike']), ...f.picks]);
    fuelDone = { count: sides.size, undo: await splitFuel(sides) };
    return 'top';
  },
  async 'loan-pays'(f) {
    const { rows, list, over } = loanMoves(f),
      ids = list.map((t) => t.id);
    if (!rows.length || over.length) return false;
    await putAll([...rows, ...ids.map((id) => ({ id, kind: 'tx', data: S.record(id).data, deleted: true }))]);
    toastUndo(`${rows.length}件を返済に移しました`, async () => {
      await S.remove(rows.map((r) => r.id));
      await S.restoreDeleted(ids);
    });
    return true;
  },
});

Object.assign(actions, {
  trip: () => {
    openSheet({ kind: 'trip', skip: new Set(), done: [], count: 0 });
  },
  // 決める・あとにする・戻す。続けて押したときに次の記録まで決めてしまわないよう、表示してすぐの操作は受け付けない
  'trip-pick': async (d) => {
    const f = form,
      t = tripNow(f);
    if (f.busy || !t || t.id !== d.id || performance.now() - f.shown < 250) return;
    f.busy = true;
    try {
      if (d.v === 'later') {
        f.skip.add(t.id);
        f.done.push({ id: t.id });
      } else {
        const undo = await decideTrip(t.id, d.v === 'lent');
        f.count++;
        f.done.push({ id: t.id, undo });
      }
      f.at = null;
    } finally {
      f.busy = false;
    }
    render(true);
    if (form === f) {
      drawSheet();
      $('.sh-body', sheet).scrollTop = 0;
    }
  },
  'trip-undo': async () => {
    const f = form,
      last = f.done.at(-1);
    if (f.busy || !last) return;
    f.busy = true;
    try {
      if (last.undo) {
        await last.undo();
        f.count--;
      }
      f.done.pop();
      f.skip.delete(last.id);
      f.at = last.id;
    } finally {
      f.busy = false;
    }
    render(true);
    if (form === f) {
      drawSheet();
      $('.sh-body', sheet).scrollTop = 0;
    }
  },
  'trip-again': () => {
    form.skip.clear();
    drawSheet();
  },
  fuel: () => openSheet({ kind: 'fuel', ...fuelTargets(), picks: new Map(), max: 100 }),
  'fuel-pick': (d) => {
    form.picks.get(d.id) === d.v ? form.picks.delete(d.id) : form.picks.set(d.id, d.v);
    drawSheet();
  },
  'fuel-more': () => {
    form.max += 200;
    drawSheet();
  },
  'fuel-leave': async () => {
    const undo = await leaveFuel();
    render(true);
    toastUndo('ガソリンの記録をこのままにしました', undo);
  },
  'fuel-undo': async () => {
    const { undo } = fuelDone;
    fuelDone = null;
    await undo();
    render(true);
    toast('元に戻しました');
  },
  'fuel-ok': () => {
    fuelDone = null;
    render(true);
  },
  'loan-seen': async () => {
    await S.setSetting('loanSeen', true);
    render(true);
  },
  'loan-keep': async () => {
    await S.setSetting('loanKeep', true);
    closeSheet();
    render(true);
    toast('支出のまま残しました');
  },
  'loan-pays': () => {
    const list = loanPays();
    if (!list.length) return;
    const f = {
      kind: 'loan-pays',
      list,
      to: S.assets().find((a) => a.type === 'debt' && a.loan).id,
      sel: new Set(list.filter((t) => t.sure).map((t) => t.id)),
    };
    loanMoves(f).over.forEach((r) => f.sel.delete(r.id.slice(6)));
    openSheet(f);
  },
  'back-drop': () => {
    const list = S.moves().filter((m) => m.type === 'refund');
    confirmSheet(
      `以前の「立替の戻り」${list.length}件を削除しますか？`,
      `合計 ${yen(sum(list.map((m) => m.amount)))}です。収支や預金・現金の額は変わりません。もう一方の端末からも、受け渡しで消えます。`,
      '削除する',
      async () => {
        const ids = list.map((m) => m.id);
        await S.remove(ids);
        render(true);
        toastUndo(`${ids.length}件を削除しました`, () => S.restoreDeleted(ids));
      },
    );
  },
  'slip-keep': async () => {
    await S.setSetting('slipKeep', true);
    render(true);
  },
  'slip-drop': () => {
    const list = slipPays(),
      ids = list.flatMap((t) => [t.id, ...S.deductions(t.id).map((d) => d.id)]),
      cuts = ids.length - list.length;
    confirmSheet(
      `源泉徴収票との差として足した給与${list.length}件を削除しますか？`,
      `合計 ${yen(sum(list.map((t) => t.amount)))}です。${cuts ? `一緒に足した所得税・社会保険料の支出${cuts}件も削除します。` : ''}もう一方の端末からも、受け渡しで消えます。`,
      '削除する',
      async () => {
        await S.remove(ids);
        render(true);
        toastUndo(`${ids.length}件を削除しました`, () => S.restoreDeleted(ids));
      },
    );
  },
  'back-keep': async () => {
    await S.setSetting('backKeep', true);
    render(true);
  },
});

// まだ以前の構成か。新しい構成は、もう一方の端末のファイルを読み込むと、記録と一緒にそろう
const BEFORE = ['food', 'daily', 'transport'];
export const isOldSet = () => categories().some((c) => BEFORE.includes(c.id)) || !categories().some((c) => /^k\d+$/.test(c.id));
