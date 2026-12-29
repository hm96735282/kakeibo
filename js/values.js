// 時価の入力と、見込みの税金の税率
import * as L from './lib.js';
import * as M from './money.js';
import * as S from './store.js';
import { asset, lotsOf, rate } from './assets.js';
import { h } from './html.js';
import { OLD_FORM } from './legacy.js';
import { FAR, signed, today, yen } from './lib.js';
import { dec, liveBox, moneyField, num, numText } from './moves.js';
import { ACCT, FORMS, formOf } from './names.js';
import { actions, sheets, submits } from './registry.js';
import { okMoney, stop } from './savemoves.js';
import { drawSheet, form, openSheet, shell } from './sheet.js';
import { choices, field, note, option, toast, ymd } from './ui.js';

const priceOf = (r) => {
  if (!r.per) return num(r.price);
  const u = dec(r.unit),
    n = dec(r.qty);
  return u === null || n === null ? null : Math.round((u * n) / Number(r.per));
};
const valueSig = (r) => JSON.stringify([priceOf(r), r.per, r.per ? [dec(r.unit), dec(r.qty)] : 0]);
// 時価を入れられるもの。株式と債券（定期預金と貸付金は、額が決まっているので対象にしない）
export const priced = (a) => a?.type === 'stock' || (a?.type === 'deposit' && [FORMS[1], OLD_FORM].includes(formOf(a.form)));
export const dayLabel = (d) => (d.endsWith('-12-31') ? `${d.slice(0, 4)}年末` : ymd(d));
// その日の時価の記録。CSVで入れたものは、別の形のIDのことがある
const valueOn = (id, day) => S.moves().find((m) => m.type === 'value' && m.assetId === id && m.date === day);
const valueKey = (r) => valueOn(r.id, r.day)?.id || M.valueId(r.id, r.day.endsWith('-12-31') ? r.day.slice(0, 4) : r.day);
// 同じ日の、ほかの記録より後に計算する
const valueData = (r) => ({
  type: 'value',
  assetId: r.id,
  amount: priceOf(r),
  ...(r.type === 'stock' && { rate: r.rate ?? rate() }),
  date: r.day,
  createdAt: Math.max(
    Date.parse(`${r.day}T00:00:00Z`) + 2 * 864e5,
    ...[...S.assets(), ...S.moves()]
      .filter((m) => m.date === r.day && m.type !== 'value' && (m.id === r.id || m.assetId === r.id))
      .map((m) => (m.createdAt || 0) + 1),
  ),
  ...(r.per && { per: r.per, unit: dec(r.unit), qty: dec(r.qty) }),
});
const edited = (f) =>
  Object.values(f.all)
    .flat()
    .filter((r) => valueSig(r) !== r.sig);
// 入力中の時価も入れた、動きの一覧
export const drafted = (f) => {
  const list = edited(f),
    ids = new Set(list.map(valueKey));
  return [
    ...S.moves().filter((m) => !ids.has(m.id)),
    ...list.filter((r) => priceOf(r) !== null).map((r) => ({ id: valueKey(r), ...valueData(r) })),
  ];
};
const stocksOnly = (moves) => {
  const own = S.assets().filter(priced),
    ids = new Set(own.map((a) => a.id));
  return { start: S.start(), assets: own, moves: moves.filter((m) => ids.has(m.assetId)) };
};
// 年ごとの、株式と債券の損益（時価への修正と、売った分）
export const stockGains = (moves) => {
  const by = new Map();
  for (const e of M.run(stocksOnly(moves), FAR).log)
    if (e.gain) {
      const y = e.date.slice(0, 4);
      by.set(y, (by.get(y) || 0) + e.gain);
    }
  return by;
};
export const valueOf = (r) => {
  const v = priceOf(r);
  if (v === null) return null;
  const tax = r.type === 'stock' ? M.taxOn(r.acct, v - r.cost, r.rate ?? rate()) : 0;
  return { tax, book: v - tax, gain: v - tax - r.book };
};
export const valueText = (r) => {
  const v = valueOf(r);
  return v
    ? h`${tri([
        ...(r.per ? [['評価額の合計', yen(priceOf(r))]] : []),
        ...(r.type === 'stock'
          ? [
              ['見込みの税金', yen(v.tax ? -v.tax : 0)],
              ['資産に載せる額', yen(v.book)],
            ]
          : []),
        [`${r.day.slice(0, 4)}年の損益（${yen(r.book)}から）`, signed(v.gain)],
      ])}`
    : '';
};
export const tri = (rows) =>
  rows.map(
    ([l, v], i) =>
      h`<p class="tri ${rows.length > 1 && i === rows.length - 1 ? 'last' : ''}"><span>${l}</span><span class="num">${v}</span></p>`,
  );
// 銘柄や債券の画面から、時価へ進むボタン
export const toValues = (id) =>
  id && priced(asset(id)) ? h`<button class="btn" style="margin-top:14px" data-a="values" data-id="${id}">時価を入れる・直す</button>` : '';
// その日に持っていたものと、入力済みの時価。数は、前に入れたものがあれば先に入れておく
function valueRows(day, moves = S.moves()) {
  return M.holdAt({ ...stocksOnly(moves), txs: [], incomes: [] }, day)
    .filter((i) => asset(i.id))
    .map((i) => {
      const a = asset(i.id),
        d = valueOn(i.id, day),
        old = moves.filter((m) => m.type === 'value' && m.assetId === i.id && m.date < day).sort((p, q) => (p.date < q.date ? 1 : -1))[0],
        from = d || old;
      const r = {
        ...a,
        cost: i.cost ?? sum(lotsOf(a).filter((x) => x.date <= day).map((x) => x.amount)),
        book: i.type === 'stock' ? i.book : i.left,
        day,
        last: old && { date: old.date, price: old.amount },
        per: from?.per || '',
        price: d && !d.per ? numText(d.amount) : '',
        unit: d?.per ? numText(d.unit) : '',
        qty: from?.per ? numText(from.qty) : '',
        ...(d && { rate: d.rate }),
      };
      return { ...r, sig: valueSig(r) };
    });
}
// 日付を変えても、入力中の額は残す。前の日の時価を直していれば、その結果から計算する
export function openDay(f, day) {
  f.day = day;
  const now = L.isDate(day) && day <= today() ? valueRows(day, drafted(f)) : [],
    old = f.all[day];
  f.rows = old
    ? now.map((n) => {
        const r = old.find((i) => i.id === n.id);
        return r ? { ...r, cost: n.cost, book: n.book, last: n.last } : n;
      })
    : now;
  if (f.rows.length) f.all[day] = f.rows;
}
// すぐ選べる日付。持っていた年の年末（書類が届く翌年の2月から）と、時価を入れた日。[日付, 持っていた数, 入力済みの数] で、新しい順
function valueDays() {
  const last = Number(today().slice(0, 4)) - (today().slice(5) >= '02-01' ? 1 : 2),
    first = Number(S.start().date.slice(0, 4)),
    l = { ...stocksOnly(S.moves()), txs: [], incomes: [] },
    vals = l.moves.filter((m) => m.type === 'value');
  const days = new Set([
    ...Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => `${last - i}-12-31`),
    ...vals.map((m) => m.date),
  ]);
  return [...days]
    .sort()
    .reverse()
    .map((d) => {
      const own = M.holdAt(l, d);
      return [d, own.length, own.filter((i) => vals.some((m) => m.assetId === i.id && m.date === d)).length];
    })
    .filter(([, n]) => n);
}

Object.assign(sheets, {
  values(f) {
    const box = (r, i, k, l) =>
      h`<label class="field money"><span>${l}</span><input data-v="${i}" data-p="${k}" value="${r[k]}" inputmode="decimal" autocomplete="off" aria-label="${r.name}の${l}"></label>`;
    const row = (
      r,
      i,
    ) => h`<div class="val"><p class="vh"><b>${r.name}</b><small>買った額 ${yen(r.cost)}${r.last ? `・${dayLabel(r.last.date)}の時価 ${yen(r.last.price)}` : ''}</small></p>
        <div class="seg sm" role="group" aria-label="${r.name}の入れ方">${choices(
          'val-per',
          [
            ['', '評価額の合計'],
            ['1', '1株・1口の値段'],
            ['10000', '1万口の値段'],
          ],
          r.per,
          { i },
        )}</div>
        ${r.per ? h`${box(r, i, 'unit', r.per === '1' ? '1株・1口の値段' : '1万口の値段（基準価額）')}${box(r, i, 'qty', '持っている数（株・口）')}` : box(r, i, 'price', '評価額の合計')}<div class="vt">${valueText(r)}</div></div>`;
    const days = valueDays(),
      head = h`${field('日付', h`<input type="date" data-f="day" data-redraw value="${f.day}" max="${today()}" required>`)}${days.length > 1 || (days.length && days[0][0] !== f.day) ? field('日付を選ぶ', h`<select data-f="jump" data-redraw aria-label="年末か、入力した日から選ぶ">${days.some(([d]) => d === f.day) ? '' : option('', '年末か、入力した日から選ぶ', '')}${days.map(([d, n, k]) => option(d, `${dayLabel(d)}（${k === n ? '入力済み' : k ? `${n}件のうち${k}件入力済み` : '未入力'}）`, f.day))}</select>`) : ''}`;
    if (!f.rows.length)
      return shell(
        '時価',
        h`${head}${note(f.day > today() ? '今日より後の日付は入れられません。' : 'この日に持っていた株式や債券はありません。')}`,
        '',
        '',
      );
    return shell(
      '時価',
      h`${head}
        <p class="sub" style="margin:10px 0">${dayLabel(f.day)}に持っていたものです。好きな日付で、何回でも入れられます。前の時価（なければ買った額）との差が、その日の損益になります。一部だけ入れて保存し、残りはあとから続けられます。空にすると、その日の時価を取り消します。</p>
        ${[...Object.entries(ACCT), ['', FORMS[1].name]].map(([k, l]) => {
          const list = f.rows.map((r, i) => [r, i]).filter(([r]) => (r.acct || '') === k);
          return list.length ? h`<h2 class="vacct">${l}</h2><div class="vals">${list.map(([r, i]) => row(r, i))}</div>` : '';
        })}${liveBox(f)}${note('別の銘柄の損失と相殺して税金が減る分は計算に入れないので、見込みの税金は多めに出ることがあります。')}`,
      h`<div class="sh-foot"><button class="btn pri" data-a="submit">保存</button></div>`,
      '',
    );
  },
  rate(f) {
    return shell(
      '見込みの税率',
      h`${moneyField(f, 'rate', '税率（%）')}${note('上場株式や投資信託の利益と配当にかかる税率です。2027年の時点では、所得税など15.315%と住民税5%の、合計20.315%です。変えると、これから入れる時価や配当の計算に使います。')}`,
      h`<div class="sh-foot"><button class="btn" data-a="rate-reset">20.315%に戻す</button><button class="btn pri" data-a="submit">保存</button></div>`,
      '',
    );
  },
});

Object.assign(submits, {
  async values(f) {
    const list = edited(f);
    if (!list.length) return stop('変わったところがありません');
    for (const r of Object.values(f.all).flat()) {
      if (r.per ? r.unit !== '' && priceOf(r) === null : r.price !== '' && !okMoney(r.price, `${r.name}の時価`, true))
        return r.per ? stop(`${r.name}（${dayLabel(r.day)}）の値段と数を、両方とも入力してください`) : false;
    }
    const ids = list.filter((r) => priceOf(r) === null).map(valueKey);
    await S.put([
      ...list.filter((r) => priceOf(r) !== null).map((r) => ({ id: valueKey(r), kind: 'move', data: valueData(r) })),
      ...ids.filter((id) => S.record(id)).map((id) => ({ ...S.record(id), updatedAt: undefined, deleted: true })),
    ]);
    const rest = f.rows.filter((r) => priceOf(r) === null).length;
    toast(rest ? `保存しました。${dayLabel(f.day)}の残り${rest}件は、あとから続けられます` : '時価を保存しました');
    return true;
  },
  async rate(f) {
    const v = Number(String(f.rate).normalize('NFKC').replace('%', ''));
    if (!(v >= 0 && v < 100) || f.rate === '') return stop('税率を確かめてください');
    await S.setSetting('rate', v);
    toast('保存しました');
    return true;
  },
});

Object.assign(actions, {
  // 知らせから開いたときは、まだ入れていない年末。入力の途中なら、そこで選んだ日付
  values: (d) => {
    const cur = form?.date,
      day = d.d || (d.due && S.valuesDue() ? `${S.valuesDue().year}-12-31` : L.isDate(cur) && cur <= today() && !d.id ? cur : today());
    const f = { kind: 'values', all: {} };
    openDay(f, day);
    openSheet(f);
  },
  'val-per': (d) => {
    const r = form.rows[d.i],
      v = priceOf(r);
    r.per = d.v;
    if (!d.v && v !== null) r.price = numText(v);
    drawSheet();
  },
  rate: () => openSheet({ kind: 'rate', rate: numText(rate()) }),
  'rate-reset': () => {
    form.rate = numText(M.RATE);
    drawSheet();
  },
});
