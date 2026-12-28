// 過去の収入を入れる画面。通帳のCSV（「通帳を読み取る」の書き出し）から選んだ入金だけを収入にし、源泉徴収票と照らし合わせる。
// ファイルはこの端末の中だけで読む。出金は支出に記録済みなので取り込まない
import { h, raw } from './html.js';
import * as L from './lib.js';
import * as S from './store.js';
import { assign, parseBank } from './passbook.js';

const { yen, today } = L;
const sum = (list) => list.reduce((a, b) => a + b, 0);

export function bank(x, W) {
  const { ui, head, field, option, shell, toast, render, openSheet, closeSheet, confirmSheet, seg } = x, { money, num, n0, note, line } = W;
  const md = (d) => d.replace(/-/g, '/');
  const st = () => (ui.bank ??= { step: 'csv', files: [], rows: [], bad: [], early: 0, set: new Map(), one: new Map(), open: new Set(), tax: new Set(), undo: null });
  const REFUND = 'refund';
  const kinds = () => [['', '取り込まない'], ...W.types().map(([v, ic, l]) => [v, `${ic} ${l}`]), [REFUND, '🏢 立替が戻った']];
  const pick = (attr, v, label) => h`<select class="inp" ${raw(attr)} aria-label="${label}">${kinds().map(([k, l]) => option(k, l, v))}</select>`;
  const key = (r) => L.nameKey(r.desc) || '摘要なし';

  // ---------- 通帳のCSV ----------
  // 取り込み済みの行と、同じ日・同じ額の収入がある行には印を付ける
  function marked(rows) {
    const same = new Map();
    for (const t of S.incomes()) { const cut = sum([...S.deductions(t.id), ...(t.links || []).map((id) => S.record(id)?.data).filter(Boolean)].map((d) => d.amount)); same.set(`${t.date}-${t.net ?? t.amount - cut}`, t.id); same.set(`${t.date}-${t.amount}`, t.id); }
    for (const m of S.moves()) if (m.type === REFUND) same.set(`${m.date}-${m.amount}`, m.id);
    return rows.map((r) => { const was = S.record(r.id); return { ...r, done: !!was && !was.deleted, twin: same.has(`${r.date}-${r.amount}`) }; });
  }
  const typeOf = (u, r) => (r.done ? '' : u.one.has(r.id) ? u.one.get(r.id) : r.twin ? '' : u.set.get(key(r))?.type || '');
  function plan(u) {
    const rows = marked(u.rows), chosen = rows.map((r) => ({ ...r, type: typeOf(u, r), payer: u.set.get(key(r))?.payer ?? r.desc })).filter((r) => r.type).sort((a, b) => (a.date < b.date ? -1 : 1));
    const pays = chosen.filter((r) => W.isPay(r.type)), months = [...new Set(pays.map((p) => p.date.slice(0, 7)))], taxes = months.flatMap((ym) => W.recorded(ym)), leaf = (t) => t.subId || t.genreId || t.categoryId;
    return { rows, chosen, pays, taxes, leaf, links: assign(pays, taxes.filter((t) => u.tax.has(leaf(t)))) };
  }
  function groups(u, rows) {
    const by = new Map(); for (const r of rows) { const k = key(r); if (!by.has(k)) by.set(k, []); by.get(k).push(r); }
    return [...by].map(([k, list]) => ({ k, list, name: list[0].desc || '摘要なし', total: sum(list.map((r) => r.amount)) })).sort((a, b) => b.total - a.total);
  }
  function csv(u) {
    const file = (label, cls = '') => h`<label class="btn ${cls}">${label}<input type="file" accept=".csv,text/csv" data-i="bank" multiple hidden></label>`;
    if (u.undo) return h`<section class="card"><h2>${u.undo.count.toLocaleString()}件を取り込みました</h2><p class="sub" style="margin:6px 0 12px">「元に戻す」は、この画面を開いている間だけ使えます。給与明細があるときは、履歴から給与を開いて、税金や社会保険料を足せます。手取りはそのままで、総支給額だけが増えます。</p><div class="btns"><button class="btn" data-a="bank-undo">元に戻す</button><button class="btn pri" data-a="bank-ok">閉じる</button></div></section>`;
    if (!u.rows.length) return h`<section class="card"><h2>通帳のCSVを選ぶ</h2><p class="sub" style="margin:6px 0 12px">「通帳を読み取る」で書き出したCSVを選びます。入金だけを表示し、収入にするものを選んで取り込みます。出金は読み込みません。ファイルの内容は、どこにも送りません。</p>${file('ファイルを選ぶ', 'pri')}</section>`;
    const p = plan(u), gs = groups(u, p.rows), leaves = L.groupSum(p.taxes, p.leaf), none = p.pays.filter((r) => !p.links.get(r.id).length), cut = (r) => sum(p.links.get(r.id).map((t) => t.amount));
    return h`<section class="card"><header><h2>1. 収入にする入金を選ぶ</h2></header><p class="sub">入金 ${p.rows.length.toLocaleString()}件（${md(p.rows.map((r) => r.date).sort()[0])}〜${md(p.rows.map((r) => r.date).sort().at(-1))}）。摘要ごとに種類を選びます。口座の間の移動や、定期預金の払い戻しは「取り込まない」のままにします。</p>
      ${u.early ? h`<p class="sub">2015年3月1日より前の${u.early}件は除きました。</p>` : ''}${u.bad.length ? h`<p class="sub late">読み取れない行が${u.bad.length}行あります: ${u.bad.slice(0, 3).join('、')}</p>` : ''}
      <div>${gs.map((g) => { const c = u.set.get(g.k), left = g.list.filter((r) => !r.done), warn = g.list.filter((r) => r.check && !r.done).length, twin = left.filter((r) => r.twin).length; return h`<div class="bk"><div class="top"><span class="mid"><b>${g.name}</b><small>${g.list.length}件・${yen(g.total)}${left.length < g.list.length ? `・取り込み済み${g.list.length - left.length}件` : ''}${twin ? `・同じ日と額の記録あり${twin}件` : ''}${warn ? `・要確認${warn}件` : ''}</small></span>${left.length ? pick(`data-i="bank-set" data-key="${h`${g.k}`}"`, c?.type || '', `${g.name}の種類`) : ''}</div>
        ${c?.type && c.type !== REFUND ? h`<label class="payer"><span>支払元</span><input data-i="bank-payer" data-key="${g.k}" value="${c.payer ?? g.name}" autocomplete="off"></label>` : ''}
        ${left.length ? h`<button class="link" data-a="bank-open" data-id="${g.k}">${u.open.has(g.k) ? '1件ずつの表示を閉じる' : '1件ずつ選ぶ'}</button>` : ''}
        ${u.open.has(g.k) ? h`<div class="ones">${g.list.map((r) => h`<div class="one"><span class="num">${md(r.date)}${r.check ? h`<small class="late">要確認</small>` : ''}${r.twin && !r.done ? h`<small class="late">同じ日と額の記録あり</small>` : ''}</span><b class="num">${yen(r.amount)}</b>${r.done ? h`<small>取り込み済み</small>` : pick(`data-i="bank-one" data-id="${r.id}"`, typeOf(u, r), `${md(r.date)} ${yen(r.amount)}の種類`)}</div>`)}</div>` : ''}</div>`; })}</div><div style="margin-top:12px">${file('別のファイルも足す')}</div></section>
      ${p.pays.length ? h`<section class="card"><h2>2. 給与から天引きされたものを選ぶ</h2>${leaves.length ? h`<p class="sub" style="margin:6px 0">給与の月に、すでに支出にある税金・社会保険料です。チェックしたものは、支出を増やさずに、給与を天引き前の額へ直すのに使います。自分で納めた分（国民年金や国民健康保険など）には付けません。</p><div class="rows">${leaves.map((g) => h`<label class="row"><input type="checkbox" data-i="bank-tax" data-id="${g.key}" ${u.tax.has(g.key) && 'checked'}><span class="mid"><span class="t">${S.node(g.key)?.name}</span><span class="s">${p.taxes.filter((t) => p.leaf(t) === g.key).length}件</span></span><span class="amt num">${yen(g.sum)}</span></label>`)}</div>` : h`<p class="sub" style="margin:6px 0">給与の月に、税金や社会保険料の支出は見つかりませんでした。手取りのまま取り込みます。</p>`}
        ${none.length && leaves.length ? h`<p class="sub" style="margin-top:10px">天引きの支出がない給与・賞与が${none.length}件あります。手取りのまま取り込み、あとで足せます。</p>` : ''}
        <details class="td-bad"><summary style="color:var(--accent)">計算の結果を見る（${p.pays.length}件）</summary><table class="ptable"><thead><tr><th>日付</th><th>手取り</th><th>天引き</th><th>総支給額</th></tr></thead><tbody>${p.pays.map((r) => h`<tr><td>${md(r.date)}</td><td class="num">${yen(r.amount)}</td><td class="num">${yen(cut(r))}</td><td class="num">${yen(r.amount + cut(r))}</td></tr>`)}</tbody></table></details></section>` : ''}
      <section class="card"><p>${p.chosen.length ? h`<b>${p.chosen.length.toLocaleString()}件、${yen(sum(p.chosen.map((r) => r.amount)))}</b>を取り込みます。` : '取り込む入金を選んでください。'}</p><div class="btns" style="margin-top:12px"><button class="btn" data-a="bank-clear">やめる</button><button class="btn pri" data-a="bank-go" ${!p.chosen.length && 'disabled'}>取り込む</button></div></section>`;
  }
  async function take() {
    const u = st(), p = plan(u), now = Date.now(); if (!p.chosen.length) return;
    const list = p.chosen.map((r, i) => {
      const base = { date: r.date, createdAt: now + i, memo: '' };
      if (r.type === REFUND) return { id: r.id, kind: 'move', data: { ...base, type: REFUND, amount: r.amount, memo: r.desc } };
      const links = (p.links.get(r.id) || []), payer = r.payer.trim();
      return { id: r.id, kind: 'income', data: { ...base, type: r.type, amount: r.amount + sum(links.map((t) => t.amount)), ...(payer && { payer }), ...((W.isPay(r.type) || r.type === 'dividend') && { net: r.amount }), ...(links.length && { links: links.map((t) => t.id) }) } };
    });
    await S.put(list);
    ui.bank = null; st().undo = { count: list.length, ids: list.map((r) => r.id) }; render();
  }

  // ---------- 源泉徴収票 ----------
  const years = () => { const out = [], last = Number(today().slice(0, 4)); for (let y = last; y >= Number(S.START.date.slice(0, 4)); y--) out.push(y); return out; };
  const slipId = (y) => `slip-${y}`;
  // その年の給与・賞与と、天引きとして結び付いた税金・社会保険料
  function recordedYear(y) {
    const pays = S.incomes().filter((t) => W.isPay(t.type) && t.date.startsWith(`${y}-`)), ids = new Set(pays.flatMap((t) => t.links || [])), own = new Set(pays.map((t) => t.id));
    const tax = S.txs().filter((t) => t.categoryId === 'k16' && t.date.startsWith(`${y}-`) && !t.excluded), cut = S.txs().filter((t) => ids.has(t.id) || own.has(t.incomeId)), of = (list, f) => sum(list.filter(f).map((t) => t.amount)), it = (t) => t.subId === 'k16-1-1', so = (t) => t.genreId === 'k16-2', free = tax.filter((t) => !t.incomeId && !ids.has(t.id));
    return { pay: sum(pays.map((t) => t.amount)), tax: of(cut, it), soc: of(cut, so), freeTax: of(free, it), freeSoc: of(free, so) };
  }
  const slips = () => years().map((y) => [y, S.setting(`slip-${y}`)]).filter(([, v]) => v);
  function slip() {
    return h`<section class="card"><h2>源泉徴収票と照らし合わせる</h2><p class="sub" style="margin:6px 0 12px">1年の合計を入れると、記録との差を出します。給与明細がない月の天引きが抜けているときは、差を1件にまとめて足せます。</p><button class="btn pri" data-a="slip">源泉徴収票を入れる</button></section>
      ${slips().length ? h`<section class="card"><h2>入れた源泉徴収票</h2><div class="rows">${slips().map(([y, v]) => { const r = recordedYear(y), d = [v.pay - r.pay, v.tax - r.tax, v.soc - r.soc]; return h`<button class="row" data-a="slip" data-v="${y}"><span class="mid"><span class="t">${y}年</span><span class="s">${d.every((n) => !n) ? '記録と合っています' : `差: 支払金額 ${yen(d[0])}、所得税 ${yen(d[1])}、社会保険料 ${yen(d[2])}`}</span></span></button>`; })}</div></section>` : ''}`;
  }
  const slipForm = (y) => { const v = S.setting(`slip-${y}`), t = (n) => (n === undefined ? '' : n.toLocaleString('ja-JP')); return { kind: 'slip', year: y, pay: t(v?.pay), tax: t(v?.tax), soc: t(v?.soc) }; };
  const gap = (f) => { const r = recordedYear(f.year), d = (k) => (num(f[k]) === null ? null : num(f[k]) - r[k]); return { r, pay: d('pay'), tax: d('tax'), soc: d('soc') }; };
  function slipOut(f) {
    const g = gap(f), row = (l, k) => (g[k] === null ? '' : line(l, g[k] ? `差 ${yen(g[k])}` : '一致', `源泉徴収票 ${yen(num(f[k]))}、記録 ${yen(g.r[k])}`)), add = Math.max(0, g.tax || 0) + Math.max(0, g.soc || 0);
    const free = [g.tax > 0 && g.r.freeTax && `所得税 ${yen(g.r.freeTax)}`, g.soc > 0 && g.r.freeSoc && `社会保険料 ${yen(g.r.freeSoc)}`].filter(Boolean);
    return h`<div class="rows">${row('支払金額', 'pay')}${row('所得税', 'tax')}${row('社会保険料', 'soc')}</div>
      ${free.length ? note(`どの給与にも結び付いていない支出があります（${free.join('、')}）。天引きされたものなら、差を足す前に、履歴から給与を開いてチェックを付けてください。`) : ''}
      ${add && Number(f.year) < Number(today().slice(0, 4)) ? h`<button class="btn" style="margin-top:14px" data-a="slip-add">足りない天引き ${yen(add)}をまとめて足す</button>` : ''}`;
  }
  const sheets = {
    slip(f) {
      return shell('源泉徴収票', h`${field('年', h`<select data-f="year" data-redraw>${years().map((y) => option(String(y), `${y}年`, String(f.year)))}</select>`)}${money(f, 'pay', '支払金額', '2枚あるときは 100+200 のように足せます')}${money(f, 'tax', '源泉徴収税額', '年末調整をした後の額')}${money(f, 'soc', '社会保険料等の金額')}<div id="slip-out">${slipOut(f)}</div>
        ${note('住民税は源泉徴収票に載りません。非課税の通勤手当は支払金額に入らないため、その分だけ差が出ることがあります。自分で納めた国民年金などを年末調整で申告した年は、社会保険料にその額も入っています。')}`, h`<div class="sh-foot"><button class="btn pri" data-a="submit">保存</button></div>`, '');
    },
  };
  const submits = {
    async slip(f) {
      const v = {}; for (const [k, l] of [['pay', '支払金額'], ['tax', '源泉徴収税額'], ['soc', '社会保険料等の金額']]) { if (f[k] === '') continue; if (num(f[k]) === null || num(f[k]) < 0) return W.stop(`${l}を読み取れません`); v[k] = num(f[k]); }
      if (Object.keys(v).length < 3) return W.stop('3つの額を入力してください。ないときは0を入れます');
      await S.setSetting(`slip-${f.year}`, v); toast('保存しました'); return true;
    },
  };
  const actions = {
    'bank-step': (d) => { st().step = d.v; render(); },
    'bank-open': (d) => { const o = st().open; o.has(d.id) ? o.delete(d.id) : o.add(d.id); render(true); },
    'bank-clear': () => { ui.bank = null; render(); }, 'bank-ok': () => { ui.bank = null; render(); },
    'bank-go': take,
    'bank-undo': async () => { const { ids } = st().undo; ui.bank = null; await S.remove(ids); render(); toast('元に戻しました'); },
    slip: (d) => openSheet(slipForm(Number(d.v) || Number(today().slice(0, 4)) - 1)),
    // 給与明細のない月の分を、手取り0円・総支給額＝天引きの給与1件として足す。預金・現金は変わらない
    'slip-add': async () => {
      const f = x.form(), g = gap(f), tax = Math.max(0, g.tax || 0), soc = Math.max(0, g.soc || 0), y = f.year; if (!await submits.slip(f)) return;
      confirmSheet(`${y}年の天引き ${yen(tax + soc)}を足しますか？`, h`支出に${[tax && `所得税 ${yen(tax)}`, soc && `社会保険料 ${yen(soc)}`].filter(Boolean).join('と')}を記録し、給与の総支給額にも同じ額を足します。手取りと預金・現金は変わりません。日付は${y}年12月31日です。`, '足す', async () => {
        const id = slipId(y), was = S.record(id), had = (k) => { const r = S.record(W.dedId(id, k)); return r && !r.deleted ? r.data.amount : 0; }, live = was && !was.deleted, date = `${y}-12-31`, createdAt = live ? was.data.createdAt : Date.now(), a = had('k16-1-1') + tax, b = had('k16-2') + soc;
        const ded = (k, amount, item) => amount && { id: W.dedId(id, k), kind: 'tx', data: { type: 'payment', tags: S.pathOf(k), place: '', item, memo: '', excluded: false, amount, date, incomeId: id, createdAt } };
        await S.put([{ id, kind: 'income', data: { type: 'salary', amount: a + b, net: 0, date, memo: `源泉徴収票との差（${y}年分）`, createdAt } }, ded('k16-1-1', a, '所得税'), ded('k16-2', b, '社会保険料（合計）')].filter(Boolean)); render(true); toast('足しました');
      });
    },
  };
  async function change(el) {
    const u = st(), k = el.dataset.i;
    if (k === 'bank' && el.files.length) {
      const all = []; for (const f of el.files) all.push(parseBank(await f.text(), S.START.date)); el.value = '';
      const have = new Set(u.rows.map((r) => r.id)); for (const p of all) { u.rows.push(...p.rows.filter((r) => !have.has(r.id) && have.add(r.id))); u.bad.push(...p.bad); u.early += p.early; }
      if (!u.rows.length) toast('入金の行がありません'); return render();
    }
    if (k === 'bank-set') u.set.set(el.dataset.key, { ...u.set.get(el.dataset.key), type: el.value });
    else if (k === 'bank-one') u.one.set(el.dataset.id, el.value);
    else if (k === 'bank-tax') { el.checked ? u.tax.add(el.dataset.id) : u.tax.delete(el.dataset.id); }
    else if (k === 'bank-payer') { u.set.get(el.dataset.key).payer = el.value; return; } else return;
    render(true);
  }
  function input(el) { const f = x.form(); if (f?.kind !== 'slip') return; if (el.dataset.f === 'year') Object.assign(f, slipForm(Number(el.value))); else { const o = document.querySelector('#slip-out'); if (o) o.innerHTML = h`${slipOut(f)}`.toString(); } }
  const views = { bank() { const u = st(); return h`${head('過去の収入', 'settings')}${h`<div class="seg" role="group">${[['csv', '通帳から取り込む'], ['slip', '源泉徴収票']].map(([v, l]) => h`<button data-a="bank-step" data-v="${v}" aria-pressed="${String(u.step === v)}">${l}</button>`)}</div>`}${u.step === 'slip' ? slip() : csv(u)}`; } };
  return { views, sheets, submits, actions, change, input };
}
