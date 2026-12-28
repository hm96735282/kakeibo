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
  const st = () => (ui.bank ??= { step: 'csv', files: [], rows: [], bad: [], early: 0, later: new Set(), both: new Set(), fix: false, set: new Map(), one: new Map(), open: new Set(), tax: new Set(), apart: new Set(), dep: new Map(), undo: null });
  const REFUND = 'refund', BORROW = 'borrow', TAXBACK = 'taxback', BACK = 'back', NEW = 'new:', TAX = 'k16-1-1';
  // 収入ではない入金。借入は借金、定期預金の引き出しと立替の戻りは資産の動き、税金の還付は支出のマイナスとして記録する
  const APART = [[BORROW, '💳', '借入'], [BACK, '🏦', '定期預金の引き出し'], [REFUND, '🏢', '立替の戻り'], [TAXBACK, '🧾', '税金の還付']], SKIP = '取り込まない';
  // 収入のカテゴリ（大・中・小のどこまでも選べる）を、IDと「大 › 中 › 小」の名前で並べる
  const earns = () => S.earns().flatMap((c) => { const walk = (n, names) => [[n.id, c.icon, [...names, n.name].join(' › ')], ...n.kids.flatMap((k) => walk(k, [...names, n.name]))]; return walk(S.node(c.id), []); });
  const named = () => [...earns(), ...APART], kindOf = (code) => (isApart(code) || code.startsWith(NEW) ? '' : L.earnKind(S.pathOf(code)));
  // 「収入を分類する」が書く名前のうち、画面での呼び方と違うもの
  const ALIAS = [[REFUND, '', '立替が戻った']];
  // CSVに書かれた区分かカテゴリの名前。家計簿にないカテゴリは、取り込むときに、その場所へ新しく足す
  const codeOf = (name) => {
    if (!name || L.nameKey(name) === L.nameKey(SKIP)) return '';
    const apart = [...APART, ...ALIAS].find(([, , l]) => L.nameKey(l) === L.nameKey(name)); if (apart) return apart[0];
    const { id, parts } = L.earnPath(name); if (id && S.node(id)) return id; if (!parts.length) return '';
    const got = L.findPath(S.earns(), parts); return got.missing.length ? NEW + parts.join(' › ') : got.ids.at(-1);
  };
  const fresh = () => [...new Map(st().rows.filter((r) => codeOf(r.type).startsWith(NEW)).map((r) => codeOf(r.type).slice(NEW.length)).map((n) => [L.nameKey(n), n])).values()];
  const kinds = () => [['', SKIP], ...named().map(([v, ic, l]) => [v, `${ic} ${l}`]), ...fresh().map((n) => [NEW + n, `💰 ${n}（新しく足す）`])];
  const isApart = (code) => APART.some(([v]) => v === code);
  const typeName = (code) => kinds().find(([v]) => v === code)?.[1] || '';
  const pick = (attr, v, label) => h`<select class="inp" ${raw(attr)} aria-label="${label}">${option('', SKIP, v)}<optgroup label="実収入のカテゴリ">${kinds().slice(1).filter(([k]) => !isApart(k)).map(([k, l]) => option(k, l, v))}</optgroup><optgroup label="ほかの区分">${APART.map(([k, ic, l]) => option(k, `${ic} ${l}`, v))}</optgroup></select>`;
  // 分類済みの行は種類と支払元で、まだの行は摘要でまとめる
  const key = (r) => (r.type ? `${L.nameKey(r.type)}|${L.nameKey(r.payer || r.desc)}` : L.nameKey(r.desc) || '摘要なし');
  const lenderKey = (r) => L.nameKey(r.payer || r.desc);
  // 通帳から取り込んだ、同じ借入元の借金。手で入力した借金とは勝手にまとめない
  const debtsOf = (k, mine) => S.assets().filter((a) => a.type === 'debt' && L.nameKey(a.lender || a.name) === k && a.id.startsWith('bank-') === mine);

  // ---------- 通帳のCSV ----------
  // 取り込み済みの行と、同じ日・同じ額の収入がある行には印を付ける
  function marked(rows) {
    const same = new Map();
    for (const t of S.incomes()) { const cut = sum([...S.deductions(t.id), ...(t.links || []).map((id) => S.record(id)?.data).filter(Boolean)].map((d) => d.amount)); same.set(`${t.date}-${t.net ?? t.amount - cut}`, t.id); same.set(`${t.date}-${t.amount}`, t.id); }
    for (const a of S.assets()) if (a.type === 'debt') same.set(`${a.date}-${a.got ?? a.amount}`, a.id);
    for (const t of S.txs()) if (t.amount < 0 && t.categoryId === 'k16') same.set(`${t.date}-${-t.amount}`, t.id);
    for (const m of S.moves()) if ([REFUND, BACK, 'more'].includes(m.type)) same.set(`${m.date}-${m.amount}`, m.id);
    return rows.map((r) => { const was = S.record(r.id); return { ...r, done: !!was && !was.deleted, twin: same.has(`${r.date}-${r.amount}`) }; });
  }
  // 手取りのまま取り込んだ給与で、逆算した額に直せるもの。天引きと結び付けたものや、額を直したものは対象にしない
  const fixable = (r) => { const d = r.done && r.back && S.record(r.id); return !!d && d.kind === 'income' && d.data.amount === r.amount && d.data.net === r.amount && !d.data.est && !d.data.links?.length && !S.deductions(r.id).length && W.isPay(S.incomes().find((t) => t.id === r.id)?.type); };
  const typeOf = (u, r) => (r.done ? '' : u.one.has(r.id) ? u.one.get(r.id) : r.twin ? '' : u.set.get(key(r))?.type || '');
  // 引き出しごとに、どの定期預金かを選ぶ。選べるのは、その日より前に預けて残りがあり、ほかの行で全部引き出したことにしていないもの
  function backsOf(u, list) {
    const left = new Map([...S.money(today()).items.values()].filter((i) => i.type === 'deposit' && i.left > 0).map((i) => [i.id, i.left])), rows = list.map((r) => ({ ...r, dep: u.dep.get(r.id) || {} }));
    return rows.map((r) => {
      const other = rows.filter((q) => q.id !== r.id && q.dep.to), rest = (id) => left.get(id) - sum(other.filter((q) => q.dep.to === id && q.dep.some && q.date <= r.date).map((q) => q.amount));
      const opts = S.assets().filter((a) => left.has(a.id) && a.date <= r.date && !other.some((q) => q.dep.to === a.id && !q.dep.some)).map((a) => ({ id: a.id, name: a.name, left: rest(a.id) })), to = opts.find((o) => o.id === r.dep.to);
      return { ...r, opts, to, over: !!to && (to.left < 0 || (!!r.dep.some && r.amount > to.left)) };
    });
  }
  function plan(u) {
    const rows = marked(u.rows), picked = rows.map((r) => ({ ...r, type: typeOf(u, r), payer: (u.set.get(key(r))?.payer ?? r.desc).trim(), about: (r.about || u.set.get(key(r))?.about || '').trim() })).filter((r) => r.type).sort((a, b) => (a.date < b.date ? -1 : 1));
    const backs = backsOf(u, picked.filter((r) => r.type === BACK)), ready = new Map(backs.filter((r) => r.to && !r.over).map((r) => [r.id, r])), chosen = picked.filter((r) => r.type !== BACK || ready.has(r.id)).map((r) => ready.get(r.id) || r);
    const fixes = u.fix ? rows.filter(fixable).map((r) => ({ ...r, kind: S.incomes().find((t) => t.id === r.id).type, fix: true })) : [];
    const pays = [...chosen.filter((r) => W.isPay(kindOf(r.type))).map((r) => ({ ...r, kind: kindOf(r.type) })), ...fixes], months = [...new Set(pays.map((p) => p.date.slice(0, 7)))], taxes = months.flatMap((ym) => W.recorded(ym)), leaf = (t) => t.subId || t.genreId || t.categoryId;
    // 同じ月に所得税の支出がすでにある給与は、本人が選ばないかぎり逆算した所得税を足さず、今ある記録を使う
    const own = taxes.filter((t) => leaf(t) === TAX), clash = pays.filter((p) => p.back && p.back.tax && own.some((t) => t.date.slice(0, 7) === p.date.slice(0, 7))), use = new Map(pays.filter((p) => p.back && (!clash.includes(p) || u.both.has(p.id))).map((p) => [p.id, p.back]));
    const links = assign(pays, taxes.filter((t) => leaf(t) !== TAX && u.tax.has(leaf(t)))), had = assign(pays.filter((p) => !use.has(p.id) && (clash.includes(p) || u.tax.has(TAX))), own);
    for (const [id, list] of had) links.get(id).push(...list);
    return { rows, chosen, backs, fixes, pays, taxes, leaf, own, clash, use, links };
  }
  // まとめて表示している入金の名目と件数
  const aboutText = (g) => { const by = L.groupSum(g.list.filter((r) => r.about), (r) => r.about); return by.length ? h`<p class="sub" style="margin-top:6px">名目: ${by.slice(0, 6).map((n) => `${n.key}（${n.count}件）`).join('、')}${by.length > 6 ? `、ほか${by.length - 6}種類` : ''}</p>` : ''; };
  const rank = (g) => (!g.given ? 0 : codeOf(g.given) ? 1 : 2);
  function groups(u, rows) {
    const by = new Map(); for (const r of rows) { const k = key(r); if (!by.has(k)) by.set(k, []); by.get(k).push(r); }
    return [...by].map(([k, list]) => ({ k, list, name: (list[0].type && list[0].payer) || list[0].desc || '摘要なし', given: list[0].type, total: sum(list.map((r) => r.amount)) }))
      // まだ種類が決まっていないもの、分類済み、取り込まないものの順
      .sort((a, b) => rank(a) - rank(b) || b.total - a.total);
  }
  function csv(u) {
    const file = (label, cls = '') => h`<label class="btn ${cls}">${label}<input type="file" accept=".csv,text/csv" data-i="bank" multiple hidden></label>`;
    if (u.undo) return h`<section class="card"><h2>${[u.undo.count && `${u.undo.count.toLocaleString()}件を取り込みました`, u.undo.fixed && `取り込み済みの給与${u.undo.fixed}件を直しました`].filter(Boolean).join('。')}</h2><p class="sub" style="margin:6px 0 12px">「元に戻す」は、この画面を開いている間だけ使えます。給与明細があるときは、履歴から給与を開いて、金額を総支給額に直してください。引かれた税金や社会保険料がまだ支出にないときは、「支出」に入力します。</p><div class="btns"><button class="btn" data-a="bank-undo">元に戻す</button><button class="btn pri" data-a="bank-ok">閉じる</button></div></section>`;
    if (!u.rows.length) return h`<section class="card"><h2>通帳のCSVを選ぶ</h2><p class="sub" style="margin:6px 0 12px">「収入を分類する」で区分・カテゴリ・支払元・名目を入れたCSVか、「通帳を読み取る」で書き出したままのCSVを選びます。入金だけを表示し、確かめてから取り込みます。出金は読み込みません。ファイルの内容は、どこにも送りません。</p>${file('ファイルを選ぶ', 'pri')}</section>`;
    const p = plan(u), gs = groups(u, p.rows), leaves = L.groupSum(p.taxes, p.leaf), none = p.pays.filter((r) => !p.links.get(r.id).length && !p.use.has(r.id)), cut = (r) => sum(p.links.get(r.id).map((t) => t.amount)) + (p.use.get(r.id)?.tax || 0), canFix = p.rows.filter(fixable), badBack = p.rows.filter((r) => r.back === false && !r.done).length;
    const given = p.rows.some((r) => r.type), wait = gs.filter((g) => given && !g.given), rest = gs.filter((g) => given && rank(g) === 2), shown = gs.filter((g) => !rest.includes(g)), news = fresh().filter((n) => p.chosen.some((r) => r.type === NEW + n)), held = p.rows.filter((r) => r.twin && !r.done && !u.one.has(r.id) && u.set.get(key(r))?.type).length;
    const loans = [...new Set(p.chosen.filter((r) => r.type === BORROW).map(lenderKey))].map((k) => { const list = p.chosen.filter((r) => r.type === BORROW && lenderKey(r) === k); return { k, list, name: list[0].payer || list[0].desc, join: list.length > 1 || debtsOf(k, true).length > 0, hand: debtsOf(k, false) }; });
    return h`<section class="card"><header><h2>${given ? '1. 分類を確かめる' : '1. 収入にする入金を選ぶ'}</h2></header><p class="sub">入金 ${p.rows.length.toLocaleString()}件（${md(p.rows.map((r) => r.date).sort()[0])}〜${md(p.rows.map((r) => r.date).sort().at(-1))}）。${given ? 'CSVに書かれた区分・カテゴリ・支払元・名目を入れてあります。直すときは、ここで選び直せます。' : '摘要ごとに、実収入のカテゴリか、ほかの区分を選びます。口座の間の移動は「取り込まない」のままにします。'}</p>
      ${wait.length ? h`<p class="sub late">区分かカテゴリが決まっていない入金が${sum(wait.map((g) => g.list.filter((r) => !r.done).length))}件あります。選ばなければ取り込みません。</p>` : ''}${news.length ? h`<p class="sub">「${news.join('」「')}」は、家計簿にないカテゴリです。取り込むときに新しく足し、あとから設定の「カテゴリ」で直せます。今あるカテゴリにするときは、選び直してください。</p>` : ''}${held ? h`<p class="sub late">同じ日と額の記録がもうある入金が${held}件あります。二重にならないように外しました。別のものなら「1件ずつ選ぶ」で選んでください。</p>` : ''}
      ${badBack ? h`<p class="sub late">逆算した給与と所得税の差が、入金と合わない行が${badBack}件あります。逆算を使わず、手取りのまま取り込みます。</p>` : ''}${canFix.length ? h`<label class="sub" style="display:flex;gap:8px;align-items:center;margin-top:6px"><input type="checkbox" data-i="bank-fix" ${u.fix && 'checked'}>手取りのまま取り込み済みの給与${canFix.length}件も、逆算した額に直す</label>` : ''}${u.later.size ? h`<p class="sub">未抽出の入金 ${u.later.size.toLocaleString()}件は、入れません。抽出したあとに、同じ通帳のCSVをもう一度選ぶと、増えた分だけを取り込めます。</p>` : ''}${u.early ? h`<p class="sub">2015年3月1日より前の${u.early}件は除きました。</p>` : ''}${u.bad.length ? h`<p class="sub late">読み取れない行が${u.bad.length}行あります: ${u.bad.slice(0, 3).join('、')}</p>` : ''}
      <div>${shown.map((g) => { const c = u.set.get(g.k), left = g.list.filter((r) => !r.done), warn = g.list.filter((r) => r.check && !r.done).length, twin = left.filter((r) => r.twin).length; return h`<div class="bk"><div class="top"><span class="mid"><b>${g.name}</b><small>${g.list.length}件・${yen(g.total)}${left.length < g.list.length ? `・取り込み済み${g.list.length - left.length}件` : ''}${twin ? `・同じ日と額の記録あり${twin}件` : ''}${warn ? `・要確認${warn}件` : ''}</small></span>${left.length ? pick(`data-i="bank-set" data-key="${h`${g.k}`}"`, c?.type || '', `${g.name}の種類`) : ''}</div>
        ${left.length && c?.type && ![REFUND, BACK].includes(c.type) ? h`<label class="payer"><span>${c.type === BORROW ? '借入元' : '支払元'}</span><input data-i="bank-payer" data-key="${g.k}" value="${c.payer ?? g.name}" autocomplete="off"></label>${g.given ? '' : h`<label class="payer"><span>名目</span><input data-i="bank-about" data-key="${g.k}" value="${c.about || ''}" placeholder="任意" autocomplete="off"></label>`}` : ''}${aboutText(g)}
        ${left.length ? h`<button class="link" data-a="bank-open" data-id="${g.k}">${u.open.has(g.k) ? '1件ずつの表示を閉じる' : '1件ずつ選ぶ'}</button>` : ''}
        ${u.open.has(g.k) ? h`<div class="ones">${g.list.map((r) => h`<div class="one"><span class="num">${md(r.date)}${r.check ? h`<small class="late">要確認</small>` : ''}${r.about ? h`<small>${r.about}</small>` : ''}${r.twin && !r.done ? h`<small class="late">同じ日と額の記録あり</small>` : ''}</span><b class="num">${yen(r.amount)}</b>${r.done ? h`<small>取り込み済み</small>` : pick(`data-i="bank-one" data-id="${r.id}"`, typeOf(u, r), `${md(r.date)} ${yen(r.amount)}の種類`)}</div>`)}</div>` : ''}</div>`; })}</div>${rest.length ? h`<p class="sub" style="margin-top:10px">「取り込まない」とした入金 ${sum(rest.map((g) => g.list.length)).toLocaleString()}件は、入れません。</p>` : ''}<div style="margin-top:12px">${file('別のファイルも足す')}</div></section>
      ${loans.length ? h`<section class="card"><h2>借入の確認</h2><p class="sub" style="margin:6px 0">借金として登録し、「資産」の負債に残します。額は入金された額で始めます。利息や毎月の返済は、取り込んだあとに「資産」でその借金を開き、「内容を直す」で足せます。</p><div class="rows">${loans.map((l) => h`<div class="row"><span class="mid"><span class="t">${l.name}</span><span class="s wrap">${l.list.length}件</span>${l.hand.length ? h`<span class="s wrap late">同じ借入元の借金「${l.hand[0].name}」がもう登録されています。同じ借金なら、上で「取り込まない」を選んでください。</span>` : ''}${l.join ? h`<label class="s wrap" style="display:flex;gap:8px;align-items:center;margin-top:6px"><input type="checkbox" data-i="bank-join" data-id="${l.k}" ${!u.apart.has(l.k) && 'checked'}>1つの借金にまとめる（奨学金など、分けて受け取ったもの）</label>` : ''}</span><span class="amt num">${yen(sum(l.list.map((r) => r.amount)))}</span></div>`)}</div></section>` : ''}
      ${p.backs.length ? h`<section class="card"><h2>定期預金の引き出しの確認</h2><p class="sub" style="margin:6px 0">どの定期預金から引き出したかを選びます。預けた額との差は、利息として実収入に入れます。一覧にないときは、先に「支出」の区分「定期預金の預け入れ」で入力してから、この画面に戻ってください（選んだ内容は残ります）。</p>${p.backs.some((r) => !r.to) ? h`<p class="sub late">まだ選んでいない${p.backs.filter((r) => !r.to).length}件は、取り込みません。</p>` : ''}<div>${p.backs.map((r) => h`<div class="bk"><div class="top"><span class="mid"><b>${r.payer || r.desc || '引き出し'}</b><small>${md(r.date)}・${yen(r.amount)}</small></span><select class="inp" data-i="bank-dep" data-id="${r.id}" aria-label="${md(r.date)} ${yen(r.amount)}の定期預金">${option('', r.opts.length ? 'どの定期預金か選ぶ' : '選べる預け入れがありません', r.to?.id || '')}${r.opts.map((o) => option(o.id, `${o.name}（残り${yen(o.left)}）`, r.to?.id || ''))}</select></div>
        ${r.to ? h`<label class="sub" style="display:flex;gap:8px;align-items:center;margin-top:6px"><input type="checkbox" data-i="bank-some" data-id="${r.id}" ${r.dep.some && 'checked'}>一部だけ引き出した</label>${r.over ? h`<p class="sub late">預けた額の残りより多いので、取り込めません。全部引き出したときは、チェックを外してください。</p>` : r.dep.some ? '' : h`<p class="sub num">預けた額との差 ${yen(r.amount - r.to.left)}</p>`}` : ''}</div>`)}</div></section>` : ''}
      ${p.pays.length ? h`<section class="card"><h2>2. 給与から天引きされたものを選ぶ</h2>${leaves.length ? h`<p class="sub" style="margin:6px 0">給与の月に、すでに支出にある税金・社会保険料です。チェックしたものは、支出を増やさずに、給与を天引き前の額へ直すのに使います。自分で納めた分（国民年金や国民健康保険など）には付けません。</p><div class="rows">${leaves.map((g) => h`<label class="row"><input type="checkbox" data-i="bank-tax" data-id="${g.key}" ${u.tax.has(g.key) && 'checked'}><span class="mid"><span class="t">${S.node(g.key)?.name}</span><span class="s">${p.taxes.filter((t) => p.leaf(t) === g.key).length}件</span></span><span class="amt num">${yen(g.sum)}</span></label>`)}</div>` : h`<p class="sub" style="margin:6px 0">給与の月に、税金や社会保険料の支出は見つかりませんでした。${p.use.size ? '' : '手取りのまま取り込みます。'}</p>`}
        ${p.use.size ? h`<p class="sub" style="margin-top:10px">${p.use.size}件は、手取りから逆算した給与で記録します。所得税の合計 ${yen(sum([...p.use.values()].map((v) => v.tax)))}は、同じ日の支出に足します。手取りの額は変わりません。</p>` : ''}
        ${p.clash.length ? h`<h2 style="margin-top:14px">所得税がすでに支出にある月（${p.clash.length}件）</h2><p class="sub" style="margin:6px 0">二重にならないように、今ある記録を使います。今ある所得税が、この給与から引かれたものでないとき（確定申告で納めた分など）だけ、「逆算した額を足す」を選んでください。</p><div>${p.clash.map((r) => h`<div class="bk"><div class="top"><span class="mid"><b>${md(r.date)}</b><small>手取り ${yen(r.amount)}・今ある所得税 ${yen(sum(p.own.filter((t) => t.date.slice(0, 7) === r.date.slice(0, 7)).map((t) => t.amount)))}</small></span><select class="inp" data-i="bank-both" data-id="${r.id}" aria-label="${md(r.date)}の所得税">${option('', '今ある記録を使う', u.both.has(r.id) ? '1' : '')}${option('1', `逆算した額を足す（${yen(r.back.tax)}）`, u.both.has(r.id) ? '1' : '')}</select></div></div>`)}</div>` : ''}
        ${none.length && leaves.length ? h`<p class="sub" style="margin-top:10px">天引きの支出がない給与・賞与が${none.length}件あります。手取りのまま取り込むので、あとで総支給額に直してください。</p>` : ''}
        <details class="td-bad"><summary style="color:var(--accent)">計算の結果を見る（${p.pays.length}件）</summary><table class="ptable"><thead><tr><th>日付</th><th>手取り</th><th>天引き</th><th>総支給額</th></tr></thead><tbody>${p.pays.map((r) => h`<tr><td>${md(r.date)}${p.use.has(r.id) ? h`<small> 逆算</small>` : ''}</td><td class="num">${yen(r.amount)}</td><td class="num">${yen(cut(r))}</td><td class="num">${yen(r.amount + cut(r))}</td></tr>`)}</tbody></table></details></section>` : ''}
      <section class="card">${p.chosen.length ? h`<h2>取り込む内容</h2><div class="rows" style="margin-top:6px;margin-bottom:12px">${L.groupSum(p.chosen, (r) => r.type).map((g) => line(typeName(g.key), yen(g.sum), `${p.chosen.filter((r) => r.type === g.key).length}件${W.isPay(kindOf(g.key)) ? '。通帳の手取り' : g.key === BORROW ? '。借金に登録' : g.key === TAXBACK ? '。支出のマイナス' : g.key === REFUND ? '。立替中から引く' : g.key === BACK ? '。定期預金から移す' : ''}`))}</div>` : ''}<p>${p.chosen.length ? h`<b>${p.chosen.length.toLocaleString()}件、${yen(sum(p.chosen.map((r) => r.amount)))}</b>を取り込みます。` : p.fixes.length ? '' : '取り込む入金を選んでください。'}${p.fixes.length ? h`${p.chosen.length ? ' ' : ''}取り込み済みの給与<b>${p.fixes.length}件</b>を直します。` : ''}</p><div class="btns" style="margin-top:12px"><button class="btn" data-a="bank-clear">やめる</button><button class="btn pri" data-a="bank-go" ${!p.chosen.length && !p.fixes.length && 'disabled'}>${p.chosen.length || !p.fixes.length ? '取り込む' : '直す'}</button></div></section>`;
  }
  async function take() {
    const u = st(), p = plan(u), now = Date.now(); if (!p.chosen.length && !p.fixes.length) return;
    // CSVにあった新しいカテゴリを足す
    const names = [...new Set(p.chosen.filter((r) => r.type.startsWith(NEW)).map((r) => r.type.slice(NEW.length)))], { made: added, ids } = S.earnMaker(names.map((n) => n.split(' › '))), debts = new Map();
    // 給与の総支給額。逆算した額か手取りに、すでに支出にある天引きを足す
    const grossOf = (r) => { const links = p.links.get(r.id) || []; return { amount: (p.use.get(r.id)?.gross ?? r.amount) + sum(links.map((t) => t.amount)), ...(p.use.has(r.id) && { est: true }), ...(links.length && { links: links.map((t) => t.id) }) }; };
    const taxOf = (r) => ({ id: W.dedId(r.id, TAX), kind: 'tx', data: { type: 'payment', tags: S.pathOf(TAX), place: '', item: '所得税', memo: '手取りから逆算', excluded: false, amount: p.use.get(r.id).tax, date: r.date, incomeId: r.id, createdAt: now } });
    const list = p.chosen.map((r, i) => {
      const base = { date: r.date, createdAt: now + i, memo: '' }, { payer, about } = r, note = about && { memo: about };
      if (r.type === REFUND) return { id: r.id, kind: 'move', data: { ...base, type: REFUND, amount: r.amount, memo: [about, r.desc].filter(Boolean).join('・') } };
      if (r.type === BACK) return { id: r.id, kind: 'move', data: { type: BACK, assetId: r.to.id, amount: r.amount, date: r.date, createdAt: now + i, ...note, ...(r.dep.some && { part: true }) } };
      if (r.type === TAXBACK) return { id: r.id, kind: 'tx', data: { ...base, ...note, type: 'payment', amount: -r.amount, tags: S.pathOf(TAX), place: payer, item: '還付', excluded: false } };
      if (r.type === BORROW) {
        const k = lenderKey(r), one = !u.apart.has(k), to = one && (debts.get(k) || debtsOf(k, true)[0]?.id), name = payer || r.desc || '借入';
        if (to) return { id: r.id, kind: 'move', data: { type: 'more', assetId: to, amount: r.amount, date: r.date, createdAt: now + i, ...note } };
        debts.set(k, r.id); return { id: r.id, kind: 'asset', data: { type: 'debt', name, lender: name, amount: r.amount, got: r.amount, date: r.date, monthly: 0, day: Number(r.date.slice(8)), payFrom: r.date, createdAt: now + i, ...note } };
      }
      const kind = kindOf(r.type), tags = r.type.startsWith(NEW) ? ids[names.indexOf(r.type.slice(NEW.length))] : S.pathOf(r.type);
      return { id: r.id, kind: 'income', data: { ...base, tags, ...grossOf(r), ...(payer && { payer }), ...(about && { about }), ...((W.isPay(kind) || kind === 'dividend') && { net: r.amount }) } };
    });
    const olds = p.fixes.map((r) => ({ id: r.id, kind: 'income', data: S.record(r.id).data }));
    list.unshift(...added); list.push(...p.pays.filter((r) => p.use.get(r.id)?.tax).map(taxOf));
    await S.put([...list, ...olds.map((o, i) => ({ ...o, data: { ...o.data, ...grossOf(p.fixes[i]) } }))]);
    ui.bank = null; st().undo = { count: p.chosen.length, fixed: olds.length, olds, ids: list.map((r) => r.id) }; render();
  }

  // ---------- 源泉徴収票 ----------
  const years = () => { const out = [], last = Number(today().slice(0, 4)); for (let y = last; y >= Number(S.START.date.slice(0, 4)); y--) out.push(y); return out; };
  const slipId = (y) => `slip-${y}`;
  // その年の給与・賞与と、支出にある所得税・社会保険料
  function recordedYear(y) {
    const of = (list, f) => sum(list.filter((t) => t.date.startsWith(`${y}-`) && f(t)).map((t) => t.amount)), txs = S.txs().filter((t) => t.categoryId === 'k16' && !t.excluded);
    return { pay: of(S.incomes(), (t) => W.isPay(t.type)), tax: of(txs, (t) => t.subId === 'k16-1-1'), soc: of(txs, (t) => t.genreId === 'k16-2') };
  }
  const slips = () => years().map((y) => [y, S.setting(`slip-${y}`)]).filter(([, v]) => v);
  function slip() {
    return h`<section class="card"><h2>源泉徴収票と照らし合わせる</h2><p class="sub" style="margin:6px 0 12px">1年の合計を入れると、記録との差を出します。記録が足りないときは、差をまとめて足せます。</p><button class="btn pri" data-a="slip">源泉徴収票を入れる</button></section>
      ${slips().length ? h`<section class="card"><h2>入れた源泉徴収票</h2><div class="rows">${slips().map(([y, v]) => { const r = recordedYear(y), d = [v.pay - r.pay, v.tax - r.tax, v.soc - r.soc]; return h`<button class="row" data-a="slip" data-v="${y}"><span class="mid"><span class="t">${y}年</span><span class="s">${d.every((n) => !n) ? '記録と合っています' : `差: 支払金額 ${yen(d[0])}、所得税 ${yen(d[1])}、社会保険料 ${yen(d[2])}`}</span></span></button>`; })}</div></section>` : ''}`;
  }
  const slipForm = (y) => { const v = S.setting(`slip-${y}`), t = (n) => (n === undefined ? '' : n.toLocaleString('ja-JP')); return { kind: 'slip', year: y, pay: t(v?.pay), tax: t(v?.tax), soc: t(v?.soc) }; };
  const gap = (f) => { const r = recordedYear(f.year), d = (k) => (num(f[k]) === null ? null : num(f[k]) - r[k]); return { r, pay: d('pay'), tax: d('tax'), soc: d('soc') }; };
  // 足す額。通勤手当などで支払金額の差が小さくても、給与には、足す税金と社会保険料より少なくは足さない
  const lack = (g) => { const tax = Math.max(0, g.tax || 0), soc = Math.max(0, g.soc || 0); return { tax, soc, pay: Math.max(0, g.pay || 0, tax + soc) }; };
  const lackText = (a) => [`給与 ${yen(a.pay)}`, a.tax && `所得税 ${yen(a.tax)}`, a.soc && `社会保険料 ${yen(a.soc)}`].filter(Boolean).join('、');
  function slipOut(f) {
    const g = gap(f), a = lack(g), row = (l, k) => (g[k] === null ? '' : line(l, g[k] ? `差 ${yen(g[k])}` : '一致', `源泉徴収票 ${yen(num(f[k]))}、記録 ${yen(g.r[k])}`));
    return h`<div class="rows">${row('支払金額', 'pay')}${row('所得税', 'tax')}${row('社会保険料', 'soc')}</div>
      ${a.pay && ['pay', 'tax', 'soc'].every((k) => g[k] !== null) && Number(f.year) < Number(today().slice(0, 4)) ? h`<button class="btn" style="margin-top:14px" data-a="slip-add">足りない分をまとめて足す</button>` : ''}`;
  }
  const sheets = {
    slip(f) {
      return shell('源泉徴収票', h`${field('年', h`<select data-f="year" data-redraw>${years().map((y) => option(String(y), `${y}年`, String(f.year)))}</select>`)}${money(f, 'pay', '支払金額', '2枚あるときは 100+200 のように足せます')}${money(f, 'tax', '源泉徴収税額', '年末調整をした後の額')}${money(f, 'soc', '社会保険料等の金額')}<div id="slip-out">${slipOut(f)}</div>
        ${note('住民税は源泉徴収票に載りません。非課税の通勤手当は支払金額に入らないため、その分だけ差が出ることがあります。記録の社会保険料には、自分で納めた国民年金なども入ります。年末調整で申告していない年は、その分だけ記録のほうが多くなります。')}`, h`<div class="sh-foot"><button class="btn pri" data-a="submit">保存</button></div>`, '');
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
    'bank-undo': async () => { const { ids, olds } = st().undo; ui.bank = null; await S.remove(ids); if (olds.length) await S.put(olds); render(); toast('元に戻しました'); },
    slip: (d) => openSheet(slipForm(Number(d.v) || Number(today().slice(0, 4)) - 1)),
    // 足りない分を、給与1件と、所得税・社会保険料の支出として足す
    'slip-add': async () => {
      const f = x.form(), a = lack(gap(f)), y = f.year, cash = a.pay - a.tax - a.soc; if (!await submits.slip(f)) return;
      confirmSheet(`${y}年の足りない分を足しますか？`, `${lackText(a)}を、${y}年12月31日の日付で記録します。${cash ? `預金・現金は${yen(cash)}増えます。` : '預金・現金は変わりません。'}`, '足す', async () => {
        const id = slipId(y), live = (k) => { const r = S.record(k); return r && !r.deleted ? r.data : null; }, was = live(id), had = (k) => live(W.dedId(id, k))?.amount || 0, date = `${y}-12-31`, createdAt = was?.createdAt || Date.now(), tax = had('k16-1-1') + a.tax, soc = had('k16-2') + a.soc, pay = (was?.amount || 0) + a.pay;
        const ded = (k, amount, item) => amount && { id: W.dedId(id, k), kind: 'tx', data: { type: 'payment', tags: S.pathOf(k), place: '', item, memo: '', excluded: false, amount, date, incomeId: id, createdAt } };
        await S.put([{ id, kind: 'income', data: { tags: ['n01', 'n01-1'], amount: pay, net: pay - tax - soc, date, memo: `源泉徴収票との差（${y}年分）`, createdAt } }, ded('k16-1-1', tax, '所得税'), ded('k16-2', soc, '社会保険料（合計）')].filter(Boolean)); render(true); toast('足しました');
      });
    },
  };
  async function change(el) {
    const u = st(), k = el.dataset.i;
    if (k === 'bank' && el.files.length) {
      const all = []; for (const f of el.files) all.push(parseBank(await f.text(), S.START.date)); el.value = '';
      const have = new Map(u.rows.map((r) => [r.id, r])); for (const p of all) { for (const r of p.rows) { const was = have.get(r.id); if (!was) { have.set(r.id, r); u.rows.push(r); } else if (r.type && !was.type) Object.assign(was, { type: r.type, payer: r.payer }); if (was && !was.about && r.about) was.about = r.about; if (was && r.back !== undefined) was.back = r.back; } p.later.forEach((id) => u.later.add(id)); u.bad.push(...p.bad); u.early += p.early; } u.rows.forEach((r) => u.later.delete(r.id));
      for (const r of u.rows) if (r.type && !u.set.has(key(r))) u.set.set(key(r), { type: codeOf(r.type), payer: r.payer || (codeOf(r.type) === BORROW ? r.desc : '') });
      if (!u.rows.length) toast(u.later.size ? `抽出済みの入金がありません（未抽出 ${u.later.size.toLocaleString()}件）` : '入金の行がありません'); return render();
    }
    if (k === 'bank-set') u.set.set(el.dataset.key, { ...u.set.get(el.dataset.key), type: el.value });
    else if (k === 'bank-one') u.one.set(el.dataset.id, el.value);
    else if (k === 'bank-dep') u.dep.set(el.dataset.id, { ...u.dep.get(el.dataset.id), to: el.value });
    else if (k === 'bank-some') u.dep.set(el.dataset.id, { ...u.dep.get(el.dataset.id), some: el.checked });
    else if (k === 'bank-fix') u.fix = el.checked;
    else if (k === 'bank-both') { el.value ? u.both.add(el.dataset.id) : u.both.delete(el.dataset.id); }
    else if (k === 'bank-join') { el.checked ? u.apart.delete(el.dataset.id) : u.apart.add(el.dataset.id); }
    else if (k === 'bank-tax') { el.checked ? u.tax.add(el.dataset.id) : u.tax.delete(el.dataset.id); }
    else if (k === 'bank-payer') { const c = u.set.get(el.dataset.key); c.payer = el.value; if (c.type !== BORROW) return; } else if (k === 'bank-about') { u.set.get(el.dataset.key).about = el.value; return; } else return;
    render(true);
  }
  function input(el) { const f = x.form(); if (f?.kind !== 'slip') return; if (el.dataset.f === 'year') Object.assign(f, slipForm(Number(el.value))); else { const o = document.querySelector('#slip-out'); if (o) o.innerHTML = h`${slipOut(f)}`.toString(); } }
  const views = { bank() { const u = st(); return h`${head('過去の収入', 'settings')}${h`<div class="seg" role="group">${[['csv', '通帳から取り込む'], ['slip', '源泉徴収票']].map(([v, l]) => h`<button data-a="bank-step" data-v="${v}" aria-pressed="${String(u.step === v)}">${l}</button>`)}</div>`}${u.step === 'slip' ? slip() : csv(u)}`; } };
  return { views, sheets, submits, actions, change, input };
}
