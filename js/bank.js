// 過去の収入を入れる画面。通帳のCSV（「通帳を読み取る」の書き出し）から選んだ入金だけを収入にする。
// ファイルはこの端末の中だけで読む。出金は支出に記録済みなので取り込まない
import { h, raw } from './html.js';
import * as L from './lib.js';
import * as S from './store.js';
import { assign, isOther, pairUp, parseBank } from './passbook.js';

const { yen, today } = L;
const sum = (list) => list.reduce((a, b) => a + b, 0);

export function bank(x, W) {
  const { ui, head, option, toast, render } = x, { line } = W;
  const md = (d) => d.replace(/-/g, '/');
  const st = () => (ui.bank ??= { files: [], rows: [], bad: [], early: 0, later: new Set(), both: new Set(), fix: false, notes: true, set: new Map(), one: new Map(), open: new Set(), tax: new Set(), apart: new Set(), dep: new Map(), undo: null });
  const BORROW = 'borrow', LOAN = 'loan', TAXBACK = 'taxback', BACK = 'back', NEW = 'new:', TAX = 'k16-1-1', REFUND = `${TAX}-back`;
  // 収入ではない入金。借入は借金、定期預金引き出しなどは資産の動き、税金還付は支出のマイナスとして記録する
  const APART = [[LOAN, '🎓', '奨学金 › 貸与型（借入）'], [BORROW, '💳', '奨学金以外（借入）'], ...L.FORMS.map((f) => [f.back, f.icon, f.backName]), [TAXBACK, '🧾', '税金還付']], SKIP = '取り込まない';
  // 前の版のCSVに書かれている区分の名前
  const OLD_NAMES = { 定期預金の引き出し: BACK, 引き出し: BACK, 税金の還付: TAXBACK };
  const backForm = (code) => L.FORMS.find((f) => f.back === code);
  const owed = (code) => code === LOAN || code === BORROW;
  // 収入のカテゴリ（大・中・小のどこまでも選べる）を、IDと「大 › 中 › 小」の名前で並べる
  const earns = () => S.earns().flatMap((c) => { const walk = (n, names) => [[n.id, c.icon, [...names, n.name].join(' › ')], ...n.kids.flatMap((k) => walk(k, [...names, n.name]))]; return walk(S.node(c.id), []); }).filter(([id]) => !S.isLoan(id));
  const named = () => [...earns(), ...APART], kindOf = (code) => (isApart(code) || code.startsWith(NEW) ? '' : L.earnKind(S.pathOf(code)));
  // 以前の分類にあった「立替の戻り」。立替払いを収支に数えないので、戻りは取り込まない
  const isBack = (name) => ['立替の戻り', '立替が戻った'].some((l) => L.nameKey(l) === L.nameKey(name || ''));
  // CSVに書かれた区分かカテゴリの名前。家計簿にないカテゴリは、取り込むときに、その場所へ新しく足す
  const codeOf = (name) => {
    if (!name || L.nameKey(name) === L.nameKey(SKIP) || isBack(name)) return '';
    if (L.nameKey(name) === '借入') return LOAN; // カテゴリのない借入は、前の版で書き出した奨学金
    const apart = APART.find(([, , l]) => L.nameKey(l) === L.nameKey(name)); if (apart) return apart[0]; if (OLD_NAMES[L.nameKey(name)]) return OLD_NAMES[L.nameKey(name)]; if (isOther(name)) return BORROW;
    const { id, parts } = L.earnPath(name); if (id && S.node(id)) return id; if (!parts.length) return '';
    if (L.nameKey(parts.join('>')) === '奨学金>貸与型') return LOAN;
    let got = L.findPath(S.earns(), parts);
    // 前のCSVの「給付型奨学金」は、家計簿にそのカテゴリがなければ「奨学金 › 給付型」に入れる
    if (got.missing.length && ['給付型奨学金', '公的給付>給付型奨学金'].includes(L.nameKey(parts.join('>')))) { parts.splice(0, 2, '奨学金', '給付型'); got = L.findPath(S.earns(), parts); }
    return got.missing.length ? NEW + parts.join(' › ') : got.ids.at(-1);
  };
  const fresh = () => [...new Map(st().rows.filter((r) => codeOf(r.type).startsWith(NEW)).map((r) => codeOf(r.type).slice(NEW.length)).map((n) => [L.nameKey(n), n])).values()];
  const kinds = () => [['', SKIP], ...named().map(([v, ic, l]) => [v, `${ic} ${l}`]), ...fresh().map((n) => [NEW + n, `💰 ${n}（新しく足す）`])];
  const isApart = (code) => APART.some(([v]) => v === code);
  const typeName = (code) => kinds().find(([v]) => v === code)?.[1] || '';
  const pick = (attr, v, label) => h`<select class="inp" ${raw(attr)} aria-label="${label}">${option('', SKIP, v)}<optgroup label="実収入のカテゴリ">${kinds().slice(1).filter(([k]) => !isApart(k)).map(([k, l]) => option(k, l, v))}</optgroup><optgroup label="実収入以外の区分">${APART.map(([k, ic, l]) => option(k, `${ic} ${l}`, v))}</optgroup></select>`;
  // 分類済みの行は種類と支払元で、まだの行は摘要でまとめる
  const key = (r) => (r.type ? `${L.nameKey(r.type)}|${L.nameKey(r.payer || r.desc)}` : L.nameKey(r.desc) || '摘要なし');
  const lenderKey = (r) => `${r.type === LOAN ? '奨学金|' : ''}${L.nameKey(r.payer || r.desc)}`;
  // 通帳から取り込んだ、同じ借入元の借金。手で入力した借金とは勝手にまとめない
  const debtsOf = (k, mine) => S.assets().filter((a) => a.type === 'debt' && `${a.loan ? '奨学金|' : ''}${L.nameKey(a.lender || a.name)}` === k && a.id.startsWith('bank-') === mine);

  // ---------- 通帳のCSV ----------
  // 取り込み済みの行と、同じ日・同じ額の収入がある行には印を付ける
  function marked(rows) {
    const same = new Map();
    for (const t of S.incomes()) { const cut = sum([...S.deductions(t.id), ...(t.links || []).map((id) => S.record(id)?.data).filter(Boolean)].map((d) => d.amount)); same.set(`${t.date}-${t.net ?? t.amount - cut}`, t.id); same.set(`${t.date}-${t.amount}`, t.id); }
    for (const a of S.assets()) if (a.type === 'debt') same.set(`${a.date}-${a.got ?? a.amount}`, a.id);
    for (const t of S.txs()) if (t.amount < 0 && t.categoryId === 'k16' && !t.incomeId) same.set(`${t.date}-${-t.amount}`, t.id);
    for (const m of S.moves()) if (['refund', BACK, 'more'].includes(m.type)) same.set(`${m.date}-${m.amount}`, m.id);
    return rows.map((r) => { const was = S.record(r.id); return { ...r, done: !!was && !was.deleted, twin: same.has(`${r.date}-${r.amount}`) }; });
  }
  // 取り込み済みの給与で、CSVの総額・所得税・還付と違い、直せるもの。あとから額を直したものや、社会保険料などと結び付けたものは対象にしない
  const isTax = (t) => t.subId === TAX && t.amount > 0, isRefund = (t) => t.categoryId === 'k16' && t.genreId !== 'k16-2' && t.amount < 0;
  const linked = (d) => (d.links || []).map((id) => S.record(id)).filter((t) => t && !t.deleted).map((t) => ({ ...S.describe(t.data), id: t.id }));
  function fixable(r) {
    const rec = r.done && r.back && S.record(r.id), d = rec?.data; if (!d || rec.kind !== 'income' || d.net !== r.amount || !W.isPay(S.incomes().find((t) => t.id === r.id)?.type)) return false;
    const links = linked(d), cuts = S.deductions(r.id), of = (list, f) => sum(list.filter(f).map((t) => t.amount)), all = [...links, ...cuts];
    if (d.amount !== d.net + of(all, () => true) || links.some((t) => !isTax(t) && !isRefund(t)) || cuts.some((t) => ![TAX, REFUND].map((k) => W.dedId(r.id, k)).includes(t.id))) return false;
    return (!links.some(isTax) && of(all, isTax) !== r.back.tax) || (!links.some(isRefund) && -of(all, isRefund) !== r.back.refund) || (d.amount === r.back.gross && !!d.given !== r.back.given);
  }
  // CSVのメモ。収入以外には名目の欄がないので、名目とメモを並べて入れる
  const memoOf = (r, about = r.about) => [about, r.note].filter(Boolean).join('\n');
  // 取り込み済みの記録に、あとからCSVに書いたメモを足せるか。'add' は足せる、'keep' は家計簿で書いたメモがあるので変えない
  function noteState(r) {
    const rec = r.done && r.note && S.record(r.id); if (!rec) return '';
    const now = (rec.data.memo || '').trim(), next = rec.kind === 'income' ? r.note : memoOf(r); return now === next ? '' : !now || (rec.kind !== 'income' && now === r.about) ? 'add' : 'keep';
  }
  const typeOf = (u, r) => (r.done ? '' : u.one.has(r.id) ? u.one.get(r.id) : r.twin ? '' : u.set.get(key(r))?.type || '');
  // 引き出し・償還・回収ごとに、どの預け先かを選ぶ。選べるのは、その日より前に預けて残りがあり、ほかの行で全部引き出したことにしていないもの
  function backsOf(u, list) {
    const left = new Map([...S.money(today()).items.values()].filter((i) => i.type === 'deposit' && i.left > 0).map((i) => [i.id, i.left])), rows = list.map((r) => ({ ...r, dep: u.dep.get(r.id) || {} }));
    return rows.map((r) => {
      const other = rows.filter((q) => q.id !== r.id && q.dep.to), rest = (id) => left.get(id) - sum(other.filter((q) => q.dep.to === id && q.dep.some && q.date <= r.date).map((q) => q.amount));
      const opts = S.assets().filter((a) => left.has(a.id) && L.formOf(a.form) === backForm(r.type) && a.date <= r.date && !other.some((q) => q.dep.to === a.id && !q.dep.some)).map((a) => ({ id: a.id, name: a.name, left: rest(a.id) })), to = opts.find((o) => o.id === r.dep.to);
      return { ...r, opts, to, over: !!to && (to.left < 0 || (!!r.dep.some && r.amount > to.left)) };
    });
  }
  function plan(u) {
    const rows = marked(u.rows), picked = rows.map((r) => ({ ...r, type: typeOf(u, r), payer: (u.set.get(key(r))?.payer ?? r.desc).trim(), about: (r.about || u.set.get(key(r))?.about || '').trim() })).filter((r) => r.type).sort((a, b) => (a.date < b.date ? -1 : 1));
    const backs = backsOf(u, picked.filter((r) => backForm(r.type))), ready = new Map(backs.filter((r) => r.to && !r.over).map((r) => [r.id, r])), chosen = picked.filter((r) => !backForm(r.type) || ready.has(r.id)).map((r) => ready.get(r.id) || r);
    const fixes = u.fix ? rows.filter(fixable).map((r) => ({ ...r, kind: S.incomes().find((t) => t.id === r.id).type, fix: true })) : [];
    const pays = [...chosen.filter((r) => W.isPay(kindOf(r.type))).map((r) => ({ ...r, kind: kindOf(r.type) })), ...fixes], months = [...new Set(pays.map((p) => p.date.slice(0, 7)))], taxes = months.flatMap((ym) => W.recorded(ym)), leaf = (t) => t.subId || t.genreId || t.categoryId;
    // 所得税や還付がすでに支出にある給与は、本人が選ばないかぎり足さず、今ある記録を使う。還付は、近い時期の同じ額も探す
    const month = (p, t) => p.date.slice(0, 7) === t.date.slice(0, 7), days = (p, t) => Math.abs(Date.parse(p.date) - Date.parse(t.date)) / 864e5, withBack = pays.filter((p) => p.back);
    const used = new Set(S.incomes().flatMap((t) => t.links || [])), pool = [...S.txs().filter((t) => !t.incomeId && !t.excluded && !used.has(t.id)), ...fixes.flatMap((p) => linked(S.record(p.id).data))], own = pool.filter(isTax);
    const T = pairUp(withBack, own, (p) => p.back.tax, month), R = pairUp(withBack, pool.filter(isRefund), (p) => p.back.refund, (p, t) => (month(p, t) && t.subId === TAX) || (-t.amount === p.back.refund && days(p, t) <= 62));
    const clash = withBack.flatMap((p) => [T.asked.has(p.id) && { p, key: p.id, what: '所得税', amount: p.back.tax, had: own.filter((t) => month(p, t)) }, R.asked.has(p.id) && { p, key: `${p.id}|${REFUND}`, what: '還付', amount: p.back.refund, had: R.links.get(p.id) || [] }].filter(Boolean));
    const links = assign(pays, taxes.filter((t) => leaf(t) !== TAX && u.tax.has(leaf(t)))), use = new Map();
    for (const p of withBack) {
      const tax = T.asked.has(p.id) && !u.both.has(p.id) ? 0 : p.back.tax, refund = R.asked.has(p.id) && !u.both.has(`${p.id}|${REFUND}`) ? 0 : p.back.refund;
      const old = [...(tax === p.back.tax ? [] : T.links.get(p.id) || []), ...(refund === p.back.refund ? [] : R.links.get(p.id) || [])], mine = links.get(p.id), gross = p.amount + tax - refund + sum(old.map((t) => t.amount));
      mine.push(...old); use.set(p.id, { ...p.back, tax, refund, total: gross + sum(mine.filter((t) => !old.includes(t)).map((t) => t.amount)), same: gross === p.back.gross, own: old.some(isTax) });
    }
    const spoken = new Set([...T.links.values(), ...R.links.values()].flat());
    for (const [id, list] of assign(pays.filter((p) => !p.back && u.tax.has(TAX)), taxes.filter((t) => leaf(t) === TAX && !spoken.has(t)))) links.get(id).push(...list);
    const noted = u.notes ? rows.filter((r) => noteState(r) === 'add') : [];
    return { rows, chosen, backs, fixes, noted, pays, taxes, leaf, clash, use, links };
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
    if (u.undo) return h`<section class="card"><h2>${[u.undo.count && `${u.undo.count.toLocaleString()}件を取り込みました`, u.undo.fixed && `取り込み済みの給与${u.undo.fixed}件を直しました`, u.undo.noted && `${u.undo.noted}件にメモを足しました`].filter(Boolean).join('。')}</h2><p class="sub" style="margin:6px 0 12px">「元に戻す」は、この画面を開いている間だけ使えます。給与明細があるときは、履歴から給与を開いて、金額を総支給額に直してください。引かれた税金や社会保険料がまだ支出にないときは、「支出」に入力します。</p><div class="btns"><button class="btn" data-a="bank-undo">元に戻す</button><button class="btn pri" data-a="bank-ok">閉じる</button></div></section>`;
    if (!u.rows.length) return h`<section class="card"><h2>通帳のCSVを選ぶ</h2><p class="sub" style="margin:6px 0 12px">「収入を分類する」で書き出した「収入-抽出済み…」のCSVか、「通帳を読み取る」で書き出したままのCSVを選びます。入金だけを表示し、確かめてから取り込みます。出金は読み込みません。ファイルの内容は、どこにも送りません。</p>${file('ファイルを選ぶ', 'pri')}</section>`;
    const p = plan(u), gs = groups(u, p.rows), leaves = L.groupSum(p.taxes, p.leaf), none = p.pays.filter((r) => !p.links.get(r.id).length && !p.use.has(r.id)), cut = (r) => sum(p.links.get(r.id).map((t) => t.amount)) + (p.use.get(r.id)?.tax || 0) - (p.use.get(r.id)?.refund || 0), adds = [...p.use.values()], tally = (f) => adds.filter(f).length, canFix = p.rows.filter(fixable), canNote = p.rows.filter((r) => noteState(r) === 'add').length, keepNote = p.rows.filter((r) => noteState(r) === 'keep').length, badBack = p.rows.filter((r) => r.back === false && !r.done).length;
    const given = p.rows.some((r) => r.type), wait = gs.filter((g) => given && !g.given), rest = gs.filter((g) => given && rank(g) === 2), shown = gs.filter((g) => !rest.includes(g)), news = fresh().filter((n) => p.chosen.some((r) => r.type === NEW + n)), held = p.rows.filter((r) => r.twin && !r.done && !u.one.has(r.id) && u.set.get(key(r))?.type).length;
    const loans = [...new Set(p.chosen.filter((r) => owed(r.type)).map(lenderKey))].map((k) => { const list = p.chosen.filter((r) => owed(r.type) && lenderKey(r) === k); return { k, list, name: list[0].payer || list[0].desc, join: list.length > 1 || debtsOf(k, true).length > 0, hand: debtsOf(k, false) }; });
    return h`<section class="card"><header><h2>${given ? '1. 分類を確かめる' : '1. 収入にする入金を選ぶ'}</h2></header><p class="sub">入金 ${p.rows.length.toLocaleString()}件（${md(p.rows.map((r) => r.date).sort()[0])}〜${md(p.rows.map((r) => r.date).sort().at(-1))}）。${given ? 'CSVに書かれた区分・カテゴリ・支払元・名目を入れてあります。直すときは、ここで選び直せます。' : '摘要ごとに、実収入のカテゴリか、ほかの区分を選びます。口座の間の移動は「取り込まない」のままにします。'}</p>
      ${wait.length ? h`<p class="sub late">区分かカテゴリが決まっていない入金が${sum(wait.map((g) => g.list.filter((r) => !r.done).length))}件あります。選ばなければ取り込みません。</p>` : ''}${news.length ? h`<p class="sub">「${news.join('」「')}」は、家計簿にないカテゴリです。取り込むときに新しく足し、あとから設定の「カテゴリ」で直せます。今あるカテゴリにするときは、選び直してください。</p>` : ''}${held ? h`<p class="sub late">同じ日と額の記録がもうある入金が${held}件あります。二重にならないように外しました。別のものなら「1件ずつ選ぶ」で選んでください。</p>` : ''}
      ${badBack ? h`<p class="sub late">給与・所得税・還付の計算が入金と合わない行が${badBack}件あります。計算を使わず、手取りのまま取り込みます。</p>` : ''}${canFix.length ? h`<label class="sub" style="display:flex;gap:8px;align-items:center;margin-top:6px"><input type="checkbox" data-i="bank-fix" ${u.fix && 'checked'}>取り込み済みの給与${canFix.length}件も、このCSVの総額・所得税・還付に直す</label>` : ''}${canNote ? h`<label class="sub" style="display:flex;gap:8px;align-items:center;margin-top:6px"><input type="checkbox" data-i="bank-notes" ${u.notes && 'checked'}>取り込み済みでメモのない記録${canNote}件に、CSVのメモを足す</label>` : ''}${keepNote ? h`<p class="sub">家計簿のメモとCSVのメモが違う記録が${keepNote}件あります。家計簿のメモを残します。</p>` : ''}${u.later.size ? h`<p class="sub">未抽出の入金 ${u.later.size.toLocaleString()}件は、入れません。抽出したあとに、新しく書き出した「収入-抽出済み…」のCSVを選ぶと、その分を取り込めます。</p>` : ''}${u.early ? h`<p class="sub">2015年3月1日より前の${u.early}件は除きました。</p>` : ''}${u.bad.length ? h`<p class="sub late">読み取れない行が${u.bad.length}行あります: ${u.bad.slice(0, 3).join('、')}</p>` : ''}
      <div>${shown.map((g) => { const c = u.set.get(g.k), left = g.list.filter((r) => !r.done), warn = g.list.filter((r) => r.check && !r.done).length, twin = left.filter((r) => r.twin).length; return h`<div class="bk"><div class="top"><span class="mid"><b>${g.name}</b><small>${g.list.length}件・${yen(g.total)}${left.length < g.list.length ? `・取り込み済み${g.list.length - left.length}件` : ''}${twin ? `・同じ日と額の記録あり${twin}件` : ''}${warn ? `・要確認${warn}件` : ''}</small></span>${left.length ? pick(`data-i="bank-set" data-key="${h`${g.k}`}"`, c?.type || '', `${g.name}の種類`) : ''}</div>
        ${left.length && c?.type && !backForm(c.type) ? h`<label class="payer"><span>${owed(c.type) ? '借入元' : '支払元'}</span><input data-i="bank-payer" data-key="${g.k}" value="${c.payer ?? g.name}" autocomplete="off"></label>${g.given ? '' : h`<label class="payer"><span>名目</span><input data-i="bank-about" data-key="${g.k}" value="${c.about || ''}" placeholder="任意" autocomplete="off"></label>`}` : ''}${aboutText(g)}
        ${left.length ? h`<button class="link" data-a="bank-open" data-id="${g.k}">${u.open.has(g.k) ? '1件ずつの表示を閉じる' : '1件ずつ選ぶ'}</button>` : ''}
        ${u.open.has(g.k) ? h`<div class="ones">${g.list.map((r) => h`<div class="one"><span class="num">${md(r.date)}${r.check ? h`<small class="late">要確認</small>` : ''}${r.about ? h`<small>${r.about}</small>` : ''}${r.note ? h`<small style="white-space:pre-line">${r.note}</small>` : ''}${r.twin && !r.done ? h`<small class="late">同じ日と額の記録あり</small>` : ''}</span><b class="num">${yen(r.amount)}</b>${r.done ? h`<small>取り込み済み</small>` : pick(`data-i="bank-one" data-id="${r.id}"`, typeOf(u, r), `${md(r.date)} ${yen(r.amount)}の種類`)}</div>`)}</div>` : ''}</div>`; })}</div>${rest.length ? h`<p class="sub" style="margin-top:10px">「取り込まない」とした入金 ${sum(rest.map((g) => g.list.length)).toLocaleString()}件は、入れません。${rest.some((g) => isBack(g.given)) ? `このうち「立替の戻り」が${sum(rest.filter((g) => isBack(g.given)).map((g) => g.list.length))}件あります。立替払いは収支に数えないので、戻った分も記録しません。` : ''}</p>` : ''}<div style="margin-top:12px">${file('別のファイルも足す')}</div></section>
      ${loans.length ? h`<section class="card"><h2>借入の確認</h2><p class="sub" style="margin:6px 0">借金として登録し、「資産」の負債に残します。額は入金された額で始めます。利息や毎月の返済は、取り込んだあとに「資産」でその借金を開き、「内容を直す」で足せます。</p><div class="rows">${loans.map((l) => h`<div class="row"><span class="mid"><span class="t">${l.name}</span><span class="s wrap">${l.list.length}件</span>${l.hand.length ? h`<span class="s wrap late">同じ借入元の借金「${l.hand[0].name}」がもう登録されています。同じ借金なら、上で「取り込まない」を選んでください。</span>` : ''}${l.join ? h`<label class="s wrap" style="display:flex;gap:8px;align-items:center;margin-top:6px"><input type="checkbox" data-i="bank-join" data-id="${l.k}" ${!u.apart.has(l.k) && 'checked'}>1つの借金にまとめる（奨学金など、分けて受け取ったもの）</label>` : ''}</span><span class="amt num">${yen(sum(l.list.map((r) => r.amount)))}</span></div>`)}</div></section>` : ''}
      ${p.backs.length ? h`<section class="card"><h2>${[...new Set(p.backs.map((r) => backForm(r.type).backName))].join('・')}の確認</h2><p class="sub" style="margin:6px 0">どの分が戻ったかを選びます。元の額との差は、利息として実収入に入れます。一覧にないときは、先に「支出」の区分${[...new Set(p.backs.map((r) => `「${backForm(r.type).outName}」`))].join('')}で入力してから、この画面に戻ってください（選んだ内容は残ります）。</p>${p.backs.some((r) => !r.to) ? h`<p class="sub late">まだ選んでいない${p.backs.filter((r) => !r.to).length}件は、取り込みません。</p>` : ''}<div>${p.backs.map((r) => h`<div class="bk"><div class="top"><span class="mid"><b>${r.payer || r.desc || backForm(r.type).backName}</b><small>${md(r.date)}・${backForm(r.type).backName}・${yen(r.amount)}</small></span><select class="inp" data-i="bank-dep" data-id="${r.id}" aria-label="${md(r.date)} ${yen(r.amount)}の${backForm(r.type).name}">${option('', r.opts.length ? `どの${backForm(r.type).name}か選ぶ` : `選べる${backForm(r.type).name}がありません`, r.to?.id || '')}${r.opts.map((o) => option(o.id, `${o.name}（残り${yen(o.left)}）`, r.to?.id || ''))}</select></div>
        ${r.to ? h`<label class="sub" style="display:flex;gap:8px;align-items:center;margin-top:6px"><input type="checkbox" data-i="bank-some" data-id="${r.id}" ${r.dep.some && 'checked'}>一部だけ</label>${r.over ? h`<p class="sub late">元の額の残りより多いので、取り込めません。全部戻ったときは、チェックを外してください。</p>` : r.dep.some ? '' : h`<p class="sub num">元の額との差 ${yen(r.amount - r.to.left)}</p>`}` : ''}</div>`)}</div></section>` : ''}
      ${p.pays.length ? h`<section class="card"><h2>2. 給与から天引きされたものを選ぶ</h2>${leaves.length ? h`<p class="sub" style="margin:6px 0">給与の月に、すでに支出にある税金・社会保険料です。チェックしたものは、支出を増やさずに、給与を天引き前の額へ直すのに使います。自分で納めた分（国民年金や国民健康保険など）には付けません。</p><div class="rows">${leaves.map((g) => h`<label class="row"><input type="checkbox" data-i="bank-tax" data-id="${g.key}" ${u.tax.has(g.key) && 'checked'}><span class="mid"><span class="t">${S.node(g.key)?.name}</span><span class="s">${p.taxes.filter((t) => p.leaf(t) === g.key).length}件</span></span><span class="amt num">${yen(g.sum)}</span></label>`)}</div>` : h`<p class="sub" style="margin:6px 0">給与の月に、税金や社会保険料の支出は見つかりませんでした。${p.use.size ? '' : '手取りのまま取り込みます。'}</p>`}
        ${p.use.size ? h`<p class="sub" style="margin-top:10px">${[tally((v) => v.given && v.same) && `${tally((v) => v.given && v.same)}件は、入力した総額`, tally((v) => !v.given && v.same) && `${tally((v) => !v.given && v.same)}件は、手取りから逆算した給与`].filter(Boolean).join('、') || '今ある記録に合わせた額'}で記録します。所得税の合計 ${yen(sum(adds.map((v) => v.tax)))}${tally((v) => v.refund) ? `と、年末調整の還付（所得税のマイナス）の合計 ${yen(sum(adds.map((v) => v.refund)))}` : ''}は、同じ日の支出に足します。手取りの額は変わりません。</p>` : ''}
        ${p.clash.length ? h`<h2 style="margin-top:14px">所得税や還付がすでに支出にある給与（${p.clash.length}件）</h2><p class="sub" style="margin:6px 0">二重にならないように、今ある記録を使います。今ある記録が、この給与のものでないとき（確定申告の分など）だけ、「足す」を選んでください。</p><div>${p.clash.map((c) => { const v = p.use.get(c.p.id), on = u.both.has(c.key) ? '1' : ''; return h`<div class="bk"><div class="top"><span class="mid"><b>${md(c.p.date)}の${c.what}</b><small>手取り ${yen(c.p.amount)}・今ある記録 ${c.had.length ? c.had.map((t) => `${yen(Math.abs(t.amount))}（${md(t.date)}）`).join('、') : 'はほかの給与に使います'}</small></span><select class="inp" data-i="bank-both" data-id="${c.key}" aria-label="${md(c.p.date)}の${c.what}">${option('', '今ある記録を使う', on)}${option('1', `${c.p.back.given ? 'CSVの額' : '逆算した額'}を足す（${yen(c.amount)}）`, on)}</select></div>${v.same ? '' : h`<p class="sub late">今の選び方では、給与は${yen(v.total)}になります（CSVの総額は${yen(c.p.back.gross)}）。</p>`}</div>`; })}</div>` : ''}
        ${none.length && leaves.length ? h`<p class="sub" style="margin-top:10px">天引きの支出がない給与・賞与が${none.length}件あります。手取りのまま取り込むので、あとで総支給額に直してください。</p>` : ''}
        <details class="td-bad"><summary style="color:var(--accent)">計算の結果を見る（${p.pays.length}件）</summary><table class="ptable"><thead><tr><th>日付</th><th>手取り</th><th>天引き − 還付</th><th>総支給額</th></tr></thead><tbody>${p.pays.map((r) => h`<tr><td>${md(r.date)}${p.use.has(r.id) ? h`<small> ${p.use.get(r.id).given ? '総額を入力' : '逆算'}${r.back.refund ? '・還付あり' : ''}</small>` : ''}</td><td class="num">${yen(r.amount)}</td><td class="num">${yen(cut(r))}</td><td class="num">${yen(r.amount + cut(r))}</td></tr>`)}</tbody></table></details></section>` : ''}
      <section class="card">${p.chosen.length ? h`<h2>取り込む内容</h2><div class="rows" style="margin-top:6px;margin-bottom:12px">${L.groupSum(p.chosen, (r) => r.type).map((g) => line(typeName(g.key), yen(g.sum), `${p.chosen.filter((r) => r.type === g.key).length}件${W.isPay(kindOf(g.key)) ? '。通帳の手取り' : owed(g.key) ? '。借金に登録' : g.key === TAXBACK ? '。支出のマイナス' : backForm(g.key) ? `。${backForm(g.key).name}から移す` : ''}`))}</div>` : ''}<p>${p.chosen.length ? h`<b>${p.chosen.length.toLocaleString()}件、${yen(sum(p.chosen.map((r) => r.amount)))}</b>を取り込みます。` : p.fixes.length || p.noted.length ? '' : '取り込む入金を選んでください。'}${p.fixes.length ? h`${p.chosen.length ? ' ' : ''}取り込み済みの給与<b>${p.fixes.length}件</b>を直します。` : ''}${p.noted.length ? h` 取り込み済みの記録<b>${p.noted.length}件</b>にメモを足します。` : ''}</p><div class="btns" style="margin-top:12px"><button class="btn" data-a="bank-clear">やめる</button><button class="btn pri" data-a="bank-go" ${!p.chosen.length && !p.fixes.length && !p.noted.length && 'disabled'}>${p.chosen.length ? '取り込む' : p.fixes.length ? '直す' : p.noted.length ? 'メモを足す' : '取り込む'}</button></div></section>`;
  }
  async function take() {
    const u = st(), p = plan(u), now = Date.now(); if (!p.chosen.length && !p.fixes.length && !p.noted.length) return;
    // CSVにあった新しいカテゴリを足す
    const names = [...new Set(p.chosen.filter((r) => r.type.startsWith(NEW)).map((r) => r.type.slice(NEW.length)))], { made: added, ids } = S.earnMaker(names.map((n) => n.split(' › '))), debts = new Map();
    // 給与の総支給額は、手取りに天引きを足し、還付を引いた額。est は逆算、given は本人が総額を入力した印
    const grossOf = (r) => { const links = p.links.get(r.id) || [], v = p.use.get(r.id), amount = v ? v.total : r.amount + sum(links.map((t) => t.amount)); return { amount, ...(v?.same && (v.given ? { given: true } : !v.own && { est: true })), ...(links.length && { links: links.map((t) => t.id) }) }; };
    const cutOf = (r) => { const v = p.use.get(r.id), base = { type: 'payment', tags: S.pathOf(TAX), place: '', excluded: false, date: r.date, incomeId: r.id, createdAt: now }; return v ? [v.tax && { id: W.dedId(r.id, TAX), kind: 'tx', data: { ...base, item: '所得税', memo: v.given ? '総額と入金の差' : '手取りから逆算', amount: v.tax } }, v.refund && { id: W.dedId(r.id, REFUND), kind: 'tx', data: { ...base, item: '還付', memo: '年末調整', amount: -v.refund } }].filter(Boolean) : []; };
    const list = p.chosen.map((r, i) => {
      const base = { date: r.date, createdAt: now + i, memo: '' }, { payer, about } = r, memo = memoOf(r), note = memo && { memo };
      if (backForm(r.type)) return { id: r.id, kind: 'move', data: { type: 'back', assetId: r.to.id, amount: r.amount, date: r.date, createdAt: now + i, ...note, ...(r.dep.some && { part: true }) } };
      if (r.type === TAXBACK) return { id: r.id, kind: 'tx', data: { ...base, ...note, type: 'payment', amount: -r.amount, tags: S.pathOf(TAX), place: payer, item: '還付', excluded: false } };
      if (owed(r.type)) {
        const k = lenderKey(r), one = !u.apart.has(k), to = one && (debts.get(k) || debtsOf(k, true)[0]?.id), name = payer || r.desc || '借入';
        if (to) return { id: r.id, kind: 'move', data: { type: 'more', assetId: to, amount: r.amount, date: r.date, createdAt: now + i, ...note } };
        debts.set(k, r.id); return { id: r.id, kind: 'asset', data: { type: 'debt', loan: r.type === LOAN, name, lender: name, amount: r.amount, got: r.amount, date: r.date, monthly: 0, day: Number(r.date.slice(8)), payFrom: r.date, createdAt: now + i, ...note } };
      }
      const kind = kindOf(r.type), tags = r.type.startsWith(NEW) ? ids[names.indexOf(r.type.slice(NEW.length))] : S.pathOf(r.type);
      return { id: r.id, kind: 'income', data: { ...base, ...(r.note && { memo: r.note }), tags, ...grossOf(r), ...(payer && { payer }), ...(about && { about }), ...((W.isPay(kind) || kind === 'dividend') && { net: r.amount }) } };
    });
    list.unshift(...added); list.push(...p.pays.flatMap(cutOf));
    // 直す給与は、前の所得税・還付と入れ替える。元に戻せるように、前の内容を控える
    const fixed = p.fixes.map((r) => { const { est, given, links, ...rest } = S.record(r.id).data; return { id: r.id, kind: 'income', data: { ...rest, ...grossOf(r) } }; }), ids2 = new Set(list.map((r) => r.id)), cuts = p.fixes.flatMap((r) => S.deductions(r.id));
    // メモのない記録にだけ、CSVのメモを足す。直す給与なら、直した内容に足す
    for (const r of p.noted) { const rec = S.record(r.id), f = fixed.find((x) => x.id === r.id), memo = rec.kind === 'income' ? r.note : memoOf(r); if (f) f.data.memo = memo; else fixed.push({ id: r.id, kind: rec.kind, data: { ...rec.data, memo } }); }
    const olds = [...fixed.map((r) => r.id), ...cuts.map((t) => t.id)].map((id) => ({ id, kind: S.record(id).kind, data: S.record(id).data })), gone = cuts.filter((t) => !ids2.has(t.id)).map((t) => ({ id: t.id, kind: 'tx', data: S.record(t.id).data, deleted: true }));
    await S.put([...list, ...fixed, ...gone]);
    ui.bank = null; st().undo = { count: p.chosen.length, fixed: p.fixes.length, noted: p.noted.length, olds, ids: list.map((r) => r.id) }; render();
  }

  const actions = {
    'bank-open': (d) => { const o = st().open; o.has(d.id) ? o.delete(d.id) : o.add(d.id); render(true); },
    'bank-clear': () => { ui.bank = null; render(); }, 'bank-ok': () => { ui.bank = null; render(); },
    'bank-go': take,
    'bank-undo': async () => { const { ids, olds } = st().undo; ui.bank = null; await S.remove(ids); if (olds.length) await S.put(olds); render(); toast('元に戻しました'); },
  };
  async function change(el) {
    const u = st(), k = el.dataset.i;
    if (k === 'bank' && el.files.length) {
      const all = []; for (const f of el.files) all.push(parseBank(await f.text(), S.START.date)); el.value = '';
      const have = new Map(u.rows.map((r) => [r.id, r])); for (const p of all) { for (const r of p.rows) { const was = have.get(r.id); if (!was) { have.set(r.id, r); u.rows.push(r); } else if (r.type && !was.type) Object.assign(was, { type: r.type, payer: r.payer }); if (was && !was.about && r.about) was.about = r.about; if (was && r.note) was.note = r.note; if (was && r.back !== undefined) was.back = r.back; } p.later.forEach((id) => u.later.add(id)); u.bad.push(...p.bad); u.early += p.early; } u.rows.forEach((r) => u.later.delete(r.id));
      for (const r of u.rows) if (r.type && !u.set.has(key(r))) u.set.set(key(r), { type: codeOf(r.type), payer: r.payer || (owed(codeOf(r.type)) ? r.desc : '') });
      if (!u.rows.length) toast(u.later.size ? `抽出済みの入金がありません（未抽出 ${u.later.size.toLocaleString()}件）` : '入金の行がありません'); return render();
    }
    if (k === 'bank-set') u.set.set(el.dataset.key, { ...u.set.get(el.dataset.key), type: el.value });
    else if (k === 'bank-one') u.one.set(el.dataset.id, el.value);
    else if (k === 'bank-dep') u.dep.set(el.dataset.id, { ...u.dep.get(el.dataset.id), to: el.value });
    else if (k === 'bank-some') u.dep.set(el.dataset.id, { ...u.dep.get(el.dataset.id), some: el.checked });
    else if (k === 'bank-fix') u.fix = el.checked;
    else if (k === 'bank-notes') u.notes = el.checked;
    else if (k === 'bank-both') { el.value ? u.both.add(el.dataset.id) : u.both.delete(el.dataset.id); }
    else if (k === 'bank-join') { el.checked ? u.apart.delete(el.dataset.id) : u.apart.add(el.dataset.id); }
    else if (k === 'bank-tax') { el.checked ? u.tax.add(el.dataset.id) : u.tax.delete(el.dataset.id); }
    else if (k === 'bank-payer') { const c = u.set.get(el.dataset.key); c.payer = el.value; if (c.type !== BORROW) return; } else if (k === 'bank-about') { u.set.get(el.dataset.key).about = el.value; return; } else return;
    render(true);
  }
  const views = { bank: () => h`${head('過去の収入', 'settings')}${csv(st())}` };
  return { views, actions, change };
}
