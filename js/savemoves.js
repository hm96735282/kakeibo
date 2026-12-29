// 借入・返済・預け入れ・株式などの保存
import * as L from './lib.js';
import * as M from './money.js';
import * as S from './store.js';
import { asset, assetName, dropped, feeOf, isMoreBond, isOut, originOf, payKey, payNames, paysOf, rate, swapPut, tagsOf } from './assets.js';
import { dueBase, payError, payPlan } from './dues.js';
import { brokerOf } from './fields.js';
import { today } from './lib.js';
import { before, interestTags, monthly, n0, num, repayFee } from './moves.js';
import { mlabel, toast, ymd } from './ui.js';

export const stop = (t) => {
  toast(t);
  return false;
};
const okDate = (d, a) => {
  const st = S.start();
  if (!L.isDate(d)) return stop('日付を入力してください');
  if (d < st.date) return stop(`${ymd(st.date)}より前の日付は入れられません`);
  if (a && d < a.date) return stop(`登録した${ymd(a.date)}より前の日付です`);
  return true;
};
export const okMoney = (v, name = '金額', zero) => {
  const n = num(v);
  if (n === null) return stop(v ? `${name}を読み取れません` : `${name}を入力してください`);
  if (n < 0 || (!n && !zero)) return stop(`${name}を確かめてください`);
  return true;
};

// 支出を置き換えるときは、元の支出の内容を was に残し、元の支出の削除と一緒に保存する。
// カテゴリ・お店・品目・メモは、支出と同じ名前で持つ
function writer(f, id, from) {
  const text = (v) => (v || '').trim();
  const withParts = (r) => {
    if (r.id !== id || !isOut(f)) return r;
    const { memo: _, ...d } = r.data,
      was = from?.data || d.was,
      tags = tagsOf(f),
      t = { place: text(f.place), item: text(f.item), memo: text(f.memo) };
    return {
      ...r,
      data: {
        ...d,
        ...(was && { was }),
        ...(was || Object.values(t).some(Boolean) ? t : {}),
        ...(tags.length && { tags, ...(f.off?.length && { off: f.off }) }),
      },
    };
  };
  return async (rows) => {
    const list = rows.map(withParts);
    if (!from) return S.put(list);
    const ids = new Set(list.map((r) => r.id));
    f.undo = await swapPut([...list, ...from.gone.filter((g) => !ids.has(g)).map(dropped)]);
  };
}
// qty と since は、楽天証券の報告書から入れた売買の株数と、移管で入った日
const keepOld = (d) => ({
  ...(d?.memo && { memo: d.memo }),
  ...(d?.was && { was: d.was }),
  ...(['buy', 'sell', 'more', 'deposit'].includes(d?.type) && { ...(d.qty && { qty: d.qty }), ...(d.since && { since: d.since }) }),
});

// 区分ごとの保存。c: 記録のID、金額、作った日時など。保存できないときは、理由を出して false を返す
const SAVES = {
  async borrow(f, c) {
    const lender = (f.lender || '').trim(),
      name = (f.name || '').trim() || lender,
      old = f.id && asset(f.id);
    if (!name) return stop('借入元を入力してください');
    if (!okDate(f.date)) return false;
    if (f.monthly && !okMoney(f.monthly, '毎月の返済額', true)) return false;
    // got のある借金は、通帳に入金された額で始めたもの。利息は、同じ日の支出にする
    const got = f.got !== undefined;
    if (got && f.interest && !okMoney(f.interest, '利息の合計', true)) return false;
    if (f.start && (!L.isDate(f.start) || f.start < f.date)) return stop('返済の記録を始める日は、借りた日より後にしてください');
    const monthly = n0(f.monthly),
      day = Number(f.day),
      interest = got ? n0(f.interest) : 0;
    // 返済の予定を変えたときは、過ぎた分をさかのぼって作らない。はじめて予定を入れるときだけ、始める日を選べる
    const changed = old && (old.monthly !== monthly || old.day !== day),
      payFrom = old && !old.monthly && f.start ? f.start : changed ? L.addDays(today(), 1) : old?.payFrom || f.date;
    const rows = [
      {
        id: c.id,
        kind: 'asset',
        data: {
          type: 'debt',
          loan: !!f.loan,
          name,
          amount: c.amount + interest,
          date: f.date,
          createdAt: c.createdAt,
          ...(f.opening && { opening: true }),
          ...(old?.memo && { memo: old.memo }),
          ...(got && { got: c.amount }),
          lender,
          monthly,
          day,
          payFrom,
        },
      },
    ];
    const iid = `int-${c.id}`,
      was = S.live(iid) && S.record(iid).data;
    if (interest || was)
      rows.push({
        id: iid,
        kind: 'tx',
        data: {
          ...(was || {
            type: 'payment',
            tags: S.pathOf('k19-1'),
            place: lender,
            item: '借入の利息',
            memo: '',
            excluded: false,
            createdAt: c.createdAt,
          }),
          amount: interest || was.amount,
          date: f.date,
        },
        deleted: !interest,
      });
    await c.put(rows);
    await S.runRecurring();
  },
  // 今ある借金に足す
  async more(f, c) {
    const to = asset(f.to);
    if (!okDate(f.date, to.loan ? null : to)) return false;
    await c.put([
      { id: c.id, kind: 'move', data: { type: 'more', assetId: to.id, amount: c.amount, date: f.date, createdAt: c.createdAt } },
    ]);
  },
  async lend(f, c) {
    const name = (f.name || '').trim(),
      old = f.id && asset(f.id);
    if (!name) return stop('名前を入力してください');
    if (!okDate(f.date)) return false;
    if (f.due && !L.isDate(f.due)) return stop('戻る予定日を確かめてください');
    await c.put([
      {
        id: c.id,
        kind: 'asset',
        data: {
          type: 'deposit',
          name,
          amount: c.amount,
          date: f.date,
          createdAt: c.createdAt,
          ...(f.opening && { opening: true }),
          ...keepOld(old),
          form: f.form,
          ...brokerOf(f),
          due: f.due || null,
        },
      },
    ]);
  },
  async buy(f, c) {
    const move = (assetId, more) => ({
      id: c.id,
      kind: 'move',
      data: { type: 'buy', assetId, amount: c.amount, date: f.date, createdAt: c.createdAt, ...more },
    });
    if (f.opening && !L.isDate(f.date)) return stop('日付を確かめてください');
    if (f.id && !f.opening) {
      if (!okDate(f.date)) return false;
      await c.put([move(f.assetId, keepOld(S.record(f.id).data))]);
      return;
    }
    const name = (f.name || '').trim();
    if (!name) return stop('銘柄を入力してください');
    if (!f.acct) return stop('口座を選んでください');
    if (!f.opening && !okDate(f.date)) return false;
    const twin = sameStock(f, name),
      stock = { type: 'stock', name, acct: f.acct, date: f.date, createdAt: c.createdAt };
    if (!f.opening) {
      const sid = twin?.id || S.uid();
      await c.put([...(twin ? [] : [{ id: sid, kind: 'asset', data: stock }]), move(sid)]);
      return;
    }
    if (twin) return stop('同じ銘柄と口座が、もう登録されています');
    if (f.price && !okMoney(f.price, '昨年末の時価')) return false;
    const price = num(f.price),
      book = price === null ? c.amount : price - M.taxOn(f.acct, price - c.amount, rate());
    await c.put([{ id: c.id, kind: 'asset', data: { ...stock, opening: { cost: c.amount, book, price } } }]);
  },
  // 以前の画面で入れた「立替の戻り」を直したとき
  async refund(f, c) {
    if (!okDate(f.date)) return false;
    await c.put([
      {
        id: c.id,
        kind: 'move',
        data: { type: 'refund', amount: c.amount, date: f.date, memo: (f.memo || '').trim(), createdAt: c.createdAt },
      },
    ]);
  },
  pay: savePay,
  repay: saveChange,
  waive: saveChange,
  back: saveChange,
  sell: saveChange,
  value: saveChange,
};
export const sameStock = (f, name) =>
  S.assets().find((s) => s.type === 'stock' && s.id !== f.id && s.acct === f.acct && L.nameKey(s.name) === L.nameKey(name));

// 未払い精算。未払いごとの記録に分け、手数料は1件の支出にまとめる
async function savePay(f, { id, swap, createdAt, put }) {
  const old = f.id ? paysOf(S.moves().find((m) => m.id === f.id)) : [],
    was = old.map((m) => m.was).find(Boolean),
    memo = old.map((m) => m.memo).find(Boolean),
    base = dueBase(f),
    made = [],
    key = old.length ? (S.live(payKey(old[0])) && !old.some((m) => m.id === payKey(old[0])) ? old[0].id : payKey(old[0])) : id;
  if (!f.sel.size && !f.news.length) return stop('どの未払いの分かを選んでください');
  for (const k of f.news) {
    if (!okMoney(f[`amt:${k}`], 'ここで作る未払いの、元の額')) return false;
    if (!L.isDate(f[`day:${k}`])) return stop('未払いになった日を入力してください');
    if (!okDate(f[`day:${k}`])) return false;
  }
  if (f.manual) {
    if (f.fee && !okMoney(f.fee, '手数料・加算額', true)) return false;
    for (const x of payPlan(f).rows) if (f[`to:${x.id}`] && !okMoney(f[`to:${x.id}`], `「${x.name}」に充てる額`, true)) return false;
  }
  const p = payPlan(f),
    bad = payError(p);
  if (bad) return stop(bad);
  for (const x of p.rows) if ((x.off || x.fresh) && !okDate(f.date, x)) return false;
  if (!p.rows.some((x) => x.off)) return stop('まだ払っていない額に充てる分がありません。手数料だけなら、ふつうの支出に記録してください');
  // 記録がない分は、もとにする支出の内容で、未払いとして作る
  const root = `due-${swap || (was && key.replace(/^swap-pay-/, '')) || key}`;
  let n = 1;
  for (const x of p.rows.filter((r) => r.fresh)) {
    while (S.live(n > 1 ? `${root}-${n}` : root)) n++;
    x.id = n > 1 ? `${root}-${n}` : root;
    n++;
    const { place = '', item: what = '', memo: text0 = '', tags, type = 'payment' } = base;
    made.push({
      id: x.id,
      kind: 'tx',
      data: {
        type,
        place,
        item: what,
        memo: swap ? text0 : '',
        tags,
        amount: x.left,
        date: x.date,
        due: true,
        excluded: false,
        createdAt,
      },
    });
  }
  const list = p.rows.filter((x) => x.off),
    kept = new Map(old.map((m) => [m.assetId, m.id])),
    free = !old.some((m) => m.id === key && list.some((x) => x.id === m.assetId));
  const rows = list.map((x, i) => ({
    id: kept.get(x.id) || (free && !i ? key : `${key}-${x.id}`),
    kind: 'move',
    data: { type: 'pay', assetId: x.id, amount: x.off, date: f.date, createdAt, ...(x.off < x.left && { part: true }) },
  }));
  const head = rows.find((r) => r.id === key) || rows[0];
  Object.assign(head.data, was && { was }, memo && { memo });
  if (rows.length > 1 || head.id !== key)
    rows.forEach((r) => {
      r.data.group = key;
    });
  const fee = p.old,
    names = payNames(
      p.rows
        .filter((x) => x.off)
        .map((x) => ({ ...x, name: x.fresh ? `${x.base || '支出'}（${mlabel(x.date.slice(0, 7))}）` : x.name, base: x.base || '支出' })),
    ),
    auto = fee && fee.memo === payNames(old.map((m) => asset(m.assetId))),
    { id: _, ...feeData } = fee || {};
  const fees =
    p.fee || fee
      ? [
          {
            id: `fee-${key}`,
            kind: 'tx',
            data: {
              ...(fee ? feeData : { type: 'payment', place: '', item: '手数料・加算額', excluded: false, createdAt }),
              memo: fee && !auto ? fee.memo : names,
              tags: p.tags,
              amount: p.fee || fee.amount,
              date: f.date,
            },
            deleted: !p.fee,
          },
        ]
      : [];
  if (p.rows.some((x) => x.fresh && !x.tags.length)) return stop('ここで作る未払いのカテゴリを選んでください');
  const gone = old.filter((m) => !rows.some((r) => r.id === m.id)).map((m) => ({ ...S.record(m.id), updatedAt: undefined, deleted: true }));
  await put([...made, ...rows, ...fees, ...gone], head.id);
}
// 今ある資産・借金の動き（返済、引き出し、売却、時価、払わない分、借り足しの編集）
async function saveChange(f, { id, amount, createdAt, put }) {
  const a = asset(f.assetId);
  if (!a) return stop('対象を選んでください');
  if (!okDate(f.date, (a.type === 'stock' && !a.opening) || (f.mt === 'more' && (a.loan || a.type === 'deposit')) ? null : a)) return false;
  if (f.mt === 'repay' && a.monthly && !f.id && !f.part) {
    const m = monthly(f);
    if (m && !m.auto)
      return stop(
        `${Number(f.date.slice(5, 7))}月の返済は、もう記録しています。直すときは履歴から開き、追加で返した分は「繰り上げ返済」を選んでください`,
      );
    id = M.payId(a, f.date.slice(0, 7)) || id;
  }
  const was = f.id && S.record(f.id)?.data,
    data = {
      type: f.mt,
      assetId: a.id,
      amount,
      date: f.date,
      createdAt,
      ...keepOld(was),
      ...(was?.rate !== undefined && { rate: was.rate }),
      ...(isMoreBond(f) && was?.place && { place: was.place }),
    };
  if (f.mt === 'repay') {
    const own = f.id || !a.monthly || f.part;
    if (own && f.left && !okMoney(f.left, '返したあとの残り', true)) return false;
    if (own && num(f.left) !== null) data.left = num(f.left);
    if (f.auto) data.auto = true;
  }
  if (isMoreBond(f)) {
    data.memo = (f.memo || '').trim();
    if (!data.memo) delete data.memo;
  }
  if (f.mt === 'back' && f.part) Object.assign(data, was?.held ? { held: was.held, sold: was.sold } : { part: true });
  if (f.mt === 'sell') {
    if (f.tax && !okMoney(f.tax, '引かれた税金', true)) return false;
    data.tax = n0(f.tax);
    if (f.part) {
      if (!okMoney(f.held, '持っていた数') || !okMoney(f.sold, '売った数')) return false;
      if (num(f.sold) > num(f.held)) return stop('売った数が、持っていた数より多くなっています');
      Object.assign(data, { held: num(f.held), sold: num(f.sold) });
    }
  }
  const rows = [{ id, kind: 'move', data }];
  if (f.mt === 'repay') {
    const left = before(f)?.left || 0,
      over = repayFee(f, left),
      old = feeOf({ id, type: 'repay' }),
      { id: _, ...fee } = old || {};
    if (!left && !f.id) return stop('この借金の残りはもうありません。利息や手数料だけなら、実支出に記録してください');
    if (over) data.amount = left;
    if (over || old)
      rows.push({
        id: `fee-${id}`,
        kind: 'tx',
        data: {
          ...(old
            ? fee
            : { type: 'payment', place: (f.place || '').trim(), item: '利息・手数料', memo: assetName(a), excluded: false, createdAt }),
          tags: interestTags(f),
          amount: over || fee.amount,
          date: f.date,
        },
        deleted: !over,
      });
  }
  await put(rows, id);
}
export async function saveMv(f) {
  if (f.expr !== undefined) f.amount = f.expr;
  if (f.mt === 'waive' && !f.id) f.amount = String(before(f)?.left || 0);
  const from = originOf(f),
    swap = from?.id || '',
    id = f.id || (swap ? `${f.mt === 'repay' ? 'repay' : `swap-${f.mt}`}-${swap}` : S.uid());
  if (!okMoney(f.amount)) return false;
  const c = { id, from, swap, amount: num(f.amount), createdAt: f.createdAt || from?.data?.createdAt || Date.now() };
  c.put = (rows, at = id) => writer(f, at, from)(rows);
  const save = f.mt === 'borrow' && f.to ? SAVES.more : f.mt === 'more' ? saveChange : SAVES[f.mt];
  if ((await save(f, c)) === false) return false;
  toast('保存しました');
  return true;
}
