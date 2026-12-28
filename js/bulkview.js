// 「資産・未払いをCSVで入れる」の画面。ひな形を書き出し、埋めたCSVを確かめてから取り込む。ファイルはこの端末の中だけで読む
import { h, raw } from './html.js';
import * as L from './lib.js';
import * as S from './store.js';
import { KINDS, LABEL, askForm, decode, kindName, listText, parse, plan, template } from './bulk.js';
import { RATE } from './money.js';
import * as Y from './yearly.js';
import { claudeMemo } from './formemo.js';

const { yen, today } = L;
const ACCT = { nisa: 'NISA', tokutei: '特定口座' };

export function bulkView(x) {
  const { ui, head, toast, render, giveFile } = x, st = () => (ui.bulk ??= { rows: null, name: '', skipped: 0, picks: new Map(), forms: new Map(), undo: null, paste: '', memo: false });
  const catNames = (t) => { const c = S.describe(t); return [c.categoryId, c.genreId, c.subId].map((id) => id && S.node(id)?.name).filter(Boolean); };
  const ctx = () => ({ start: S.start(), today: today(), now: Date.now(), rate: S.setting('rate', RATE), assets: S.assets(), moves: S.moves(), txs: S.txs().map((t) => ({ id: t.id, ...S.record(t.id).data })), cats: S.categories(), pathOf: S.pathOf, catOf: catNames });
  const md = (d) => d.replace(/-/g, '/'), when = (it) => (it.kind === 'value' ? `${it.v.date.slice(0, 4)}年末` : md(it.v.date));
  const show = (k, v) => (v === undefined || v === '' ? 'なし' : ['amount', 'tax'].includes(k) ? yen(v) : ['date', 'from', 'back'].includes(k) ? md(v) : k === 'acct' ? ACCT[v] || L.formOf(v).name : k === 'part' ? (v ? '一部' : '全部') : k === 'cat' ? [v].flat().join(' › ') : String(v));
  // その行で何が起きるか
  function effect(it) {
    const { kind, v } = it, t = it.target;
    return [ACCT[v.acct], it.made && '新しい銘柄', kind === 'due' && [v.cat].flat().join(' › '), ['back', 'pay'].includes(kind) && t && `${md(t.date)}の${kind === 'back' ? '預け入れ' : '未払い'}の${v.part ? '一部' : '全部'}`, it.gain ? (it.gain > 0 ? `利息 ${yen(it.gain)}` : `損失 ${yen(-it.gain)}`) : '', it.fee ? `手数料 ${yen(it.fee)}` : '', kind === 'sell' && it.data?.tax ? `税金 ${yen(it.data.tax)}` : '', kind === 'sell' && v.held && `${v.held}のうち${v.sold}を売却`, v.back && `戻る予定 ${md(v.back)}`, v.memo].filter(Boolean).join('・');
  }
  const line = (it, more = '') => (it.steps ? yline(it, more) : h`<span class="mid"><span class="t wrap">${it.v.name}</span><span class="s wrap">${when(it)}・${kindName(it.kind, it.v.acct || it.target?.form)}${effect(it) ? `・${effect(it)}` : ''}</span>${more}${it.extra ? h`<span class="s wrap late">使わない列（${it.extra.join('、')}）は読みません</span>` : ''}</span><span class="amt num">${yen(it.v.amount)}</span>`);
  const tick = (it, more) => h`<label class="row"><input type="checkbox" data-i="bulk-on" data-line="${it.line}" ${it.on && 'checked'}>${line(it, more)}</label>`;
  const changes = (it) => (it.diff?.length ? it.diff.map((k) => h`<span class="s wrap">${k === 'acct' && it.kind === 'lend' ? '種類' : LABEL[k]}: ${show(k, it.was.v[k])} → <b>${show(k, it.v[k])}</b></span>`) : '');
  const part = (title, note, list, open = true) => (!list.length ? '' : h`<details class="bulk" ${open && 'open'}><summary>${title}（${list.length}件）</summary>${note && h`<p class="sub">${note}</p>`}<div class="rows">${list}</div></details>`);
  const rowsOf = (list) => h`<div class="rows">${list.map(([t, a, b, n]) => h`<div class="row"><span class="mid"><span class="t wrap">${t}</span><span class="s wrap cols">${a && h`<b>${a}</b>`}${b ? `${a ? '　' : ''}${b}` : ''}</span><span class="s wrap">${n}</span></span></div>`)}</div>`;
  const byDay = () => rowsOf(Object.values(KINDS).map((k) => [k.name, k.need.map((c) => LABEL[c]).join('、'), k.may.map((c) => LABEL[c]).join('、'), k.note]));
  const guide = () => h`<section class="card"><h2>種類ごとの額の意味</h2><p class="sub" style="margin:6px 0 4px">種類、名前、最初の日、最初の額は必ず入れます。未払いはカテゴリも要ります。年末の額は、分からなければ空のままにします。0は「0円だった」という意味です。「変わった日」の列は「変わった日3」「変わった後の額3」のように足せます。同じ日の額がいくつもあるときは、「2024/3/31」のような日付を見出しにした列も使えます。</p>${rowsOf(Y.USED.map((k) => [k.name, '', `最初: ${k.first}　年末: ${k.year}　終わり: ${k.end}`, k.note]))}</section>`;
  const file = (label, cls) => h`<label class="btn ${cls}">${label}<input type="file" accept=".csv,.txt,.tsv,text/csv" data-i="bulk" hidden></label>`;
  // 支出のカテゴリを「大 > 中 > 小」の形で並べる。いちばん下の段だけ
  const paths = () => S.categories().flatMap((c) => (c.genres?.length ? c.genres.flatMap((g) => (g.subs?.length ? g.subs.map((u) => [c, g, u]) : [[c, g]])) : [[c]])).map((l) => l.map((n) => n.name).join(' > '));
  function start(u) {
    return h`<section class="card"><h2>1. ひな形を埋める</h2><p class="sub" style="margin:6px 0 12px">1つの資産や未払いを1行にし、最初の額と、年末ごとの額を横に並べます。年の途中に変わった日が分かれば、「変わった日」と「変わった後の額」に入れると、その日の記録になります。NumbersやExcelで埋めて、CSVで書き出します。説明と記入例の行は、残したままでも読み込みません。</p><div class="btns"><button class="btn pri" data-a="bulk-template">ひな形を書き出す</button><button class="btn" data-a="bulk-list">今ある記録を同じ形で書き出す</button></div></section>
      <section class="card"><h2>Claudeに書類から作ってもらう</h2><p class="sub" style="margin:6px 0 12px">証券会社や年金などの書類と、この説明をClaudeに渡すと、同じ形のCSVにしてもらえます。説明には、支出のカテゴリの名前が入ります。記録や金額は入りません。</p><div class="btns"><button class="btn pri" data-a="bulk-memo-copy">説明をコピー</button><button class="btn" data-a="bulk-memo">説明を書き出す</button></div>${u.memo ? h`<textarea class="td-in" rows="8" readonly aria-label="Claudeに渡す説明" style="margin-top:12px">${claudeMemo(paths())}</textarea>` : ''}</section>
      <section class="card"><h2>2. CSVを読み込む</h2><p class="sub" style="margin:6px 0 12px">読み込んだ内容を確かめてから保存します。読み込んだCSVは、どこにも送りません。</p>${file('ファイルを選ぶ', 'pri')}<details class="bulk" ${u.paste && 'open'}><summary>文字を貼り付けて読み込む</summary><textarea class="td-in" data-i="bulk-paste" rows="6" placeholder="種類,名前,最初の日,最初の額,…" aria-label="CSVの文字" style="margin-top:10px">${u.paste}</textarea><button class="btn" data-a="bulk-read" style="margin-top:10px">内容を確かめる</button></details></section>${guide()}
      <section class="card"><details class="plain"><summary>買い足しや一部の売却を、日付ごとに入れる</summary><p class="sub" style="margin:6px 0 12px">年末の額だけでは、買い足しと値動きを区別できません。買い足し、一部の売却、手数料のある支払いなどは、1件を1行にした別のCSVで入れられます。読み込む場所は同じです。</p><div class="btns"><button class="btn" data-a="bulk-day">日付ごとのひな形を書き出す</button><button class="btn" data-a="bulk-daylist">今ある記録を日付ごとに書き出す</button></div><p class="sub" style="margin:12px 0 0">太字は必ず入れる列、細字は任意の列です。「番号」は、すでにある記録を直すときに見分けるためのものです。</p>${byDay()}</details></section>`;
  }
  // 1行が1つの資産のときの、確かめる行
  const yline = (it, more = '') => h`<span class="mid"><span class="t wrap">${it.v.name}</span><span class="s wrap">${Y.KINDS[it.kind].name}${it.v.date ? `・${md(it.v.date)}から` : ''}</span>${more}${it.st === 'same' ? '' : h`${it.steps.map(([l, n]) => h`<span class="s wrap step"><span>${l}</span><span class="num">${yen(n)}</span></span>`)}${it.gone.length ? h`<span class="s wrap late">CSVで空になったので消すもの: ${it.gone.join('、')}</span>` : ''}${it.guess ? h`<span class="s wrap">「◯年に…」の分は、日付が分からないので、その年の12月31日の記録にします。日付が分かれば、CSVの「変わった日」に入れて読み直せます。</span>` : ''}`}</span><span class="amt num">${it.v.amount === undefined ? '' : yen(it.v.amount)}</span>`;
  // 種類が分からない行は、本人が選んだ種類で読む
  const planned = (u) => { const c = ctx(); return u.plan(u.rows.map((r) => u.ask(r, c, u.forms.get(r.line))), c, u.picks); };
  const formPick = (it) => h`<select class="inp" data-i="bulk-form" data-line="${it.line}" aria-label="${it.raw.name}の種類" style="margin-top:8px"><option value="">種類を選ぶ</option>${L.FORMS.map((f) => h`<option value="${f.form}" ${it.asked === f.form && 'selected'}>${f.name}</option>`)}</select>`;
  function check(u) {
    const p = planned(u), of = (...s) => p.items.filter((it) => s.includes(it.st)), data = new Map(p.list.map((r) => [r.id, r.data])); for (const it of p.items) if (it.on) it.data = data.get(it.id);
    const news = of('new'), edits = of('change'), asks = of('check'), sames = of('same'), bads = of('bad').filter((it) => !it.ask), kinds = p.items.filter((it) => it.ask || it.asked), n = p.items.filter((it) => it.on).length;
    return h`<section class="card"><h2>${u.name}</h2><div class="rows">${[['新しく入る', news], ['内容を変える', edits], ['種類を選んでほしい', kinds.filter((it) => it.ask)], ['確かめてほしい', asks], ['すでにある（何もしない）', sames], ['入れられない', bads]].filter(([, l]) => l.length).map(([t, l]) => h`<div class="row"><span class="mid"><span class="t">${t}</span></span><span class="amt num">${l.length.toLocaleString()}件</span></div>`)}</div>${!p.items.length ? h`<p class="sub" style="margin-top:8px">${u.skipped ? '説明と記入例の行しかありません。その下に、記録を入れてください。' : '記録の行がありません。'}</p>` : ''}
      ${part('入れられない', 'ほかの行は取り込めます。直したCSVを読み直せば、残りだけが入ります。', bads.map((it) => h`<div class="row"><span class="mid"><span class="t wrap">${it.line}行目${it.raw.name ? `　${it.raw.name}` : ''}</span><span class="s wrap">${[it.raw.date, it.raw.kind].filter(Boolean).join('・')}</span>${it.why.map((w) => h`<span class="s wrap late">${w}</span>`)}</span><span class="amt num">${it.raw.amount}</span></div>`))}
      ${part('種類を選んでほしい', '前の版の名前で書かれていて、種類が分からないものです。選ぶまでは取り込みません。', kinds.map((it) => h`<div class="row"><span class="mid"><span class="t wrap">${it.raw.name}</span><span class="s wrap">${[it.raw.date, it.raw.kind].filter(Boolean).join('・')}</span>${formPick(it)}</span><span class="amt num">${it.raw.amount}</span></div>`))}
      ${part('確かめてほしい', 'チェックを付けたものだけ、取り込みます。', asks.map((it) => tick(it, h`<span class="s wrap late">${it.note}</span>${changes(it)}`)))}
      ${part('内容を変える', '', edits.map((it) => tick(it, changes(it))))}
      ${part('新しく入る', '', news.map((it) => tick(it)), news.length <= 30)}
      ${part('すでにある', '', sames.map((it) => h`<div class="row">${line(it)}</div>`), false)}
      <div class="btns" style="margin-top:14px"><button class="btn" data-a="bulk-clear">やめる</button>${file('別のファイルを選ぶ', '')}<button class="btn pri" data-a="bulk-go" ${!n && raw('disabled')}>${n.toLocaleString()}件を取り込む</button></div></section>${bads.length ? guide() : ''}`;
  }
  const done = (u) => h`<section class="card"><h2>${[u.undo.fresh && `${u.undo.fresh}件を取り込みました`, u.undo.edits && `${u.undo.edits}件の内容を変えました`].filter(Boolean).join('。')}</h2><p class="sub" style="margin:6px 0 12px">「資産」や「履歴」で確かめられます。「元に戻す」は、家計簿を閉じるまで使えます。</p><div class="btns"><button class="btn" data-a="bulk-undo">元に戻す</button><button class="btn pri" data-a="bulk-clear">閉じる</button></div></section>`;
  const views = { bulk: () => { const u = st(); return h`${head('資産・未払いのCSV', 'settings')}${u.undo ? done(u) : u.rows ? check(u) : start(u)}`; } };
  const give = (text, name) => giveFile(new File([text], name, { type: 'text/csv' }));
  let busy = false;
  const actions = {
    'bulk-template': () => give(Y.template(ctx()), '家計簿-資産と未払いのひな形.csv'),
    'bulk-list': () => give(Y.listText(ctx()), `家計簿-資産と未払いの記録-${today()}.csv`),
    'bulk-day': () => give(template(), '家計簿-日付ごとのひな形.csv'),
    'bulk-daylist': () => give(listText(ctx()), `家計簿-日付ごとの記録-${today()}.csv`),
    'bulk-memo': () => giveFile(new File([claudeMemo(paths())], 'Claudeに渡す説明.md', { type: 'text/markdown' })),
    'bulk-memo-copy': async () => { try { await navigator.clipboard.writeText(claudeMemo(paths())); toast('コピーしました。書類と一緒にClaudeに渡してください'); } catch { st().memo = true; render(true); toast('コピーできませんでした。表示した全文を選んでコピーしてください'); } },
    'bulk-read': () => { const { paste } = st(); if (!paste.trim()) return toast('CSVの文字を貼り付けてください'); try { read(paste.replace(/^\s*```.*$/gm, ''), '貼り付けたCSV'); } catch (e) { toast(e.message); } },
    'bulk-clear': () => { ui.bulk = null; render(); },
    'bulk-go': async () => {
      const u = st(); if (busy || !u.rows) return; busy = true;
      try {
        const p = planned(u), going = p.items.filter((it) => it.on); if (!going.length) return;
        // 取り消せるように、変える前の内容を控える
        const live = p.list.filter((r) => { const now = S.record(r.id); return now && !now.deleted; }), olds = live.map((r) => ({ id: r.id, kind: r.kind, data: S.record(r.id).data })), ids = p.list.filter((r) => !live.includes(r)).map((r) => r.id);
        await S.put(p.list); const edits = going.filter((it) => it.was).length; ui.bulk = null; st().undo = { olds, ids, edits, fresh: going.length - edits }; render();
      } finally { busy = false; }
    },
    'bulk-undo': async () => { const { undo } = st(); if (!undo) return; ui.bulk = null; await S.put([...undo.olds, ...undo.ids.map((id) => ({ ...S.record(id), updatedAt: undefined, deleted: true }))]); render(); toast('元に戻しました'); },
  };
  // 見出しで、年末ごとの形か日付ごとの形かを見分ける
  function read(text, name) { const way = Y.isYearly(text) ? Y : { parse, plan, askForm }, { rows, skipped } = way.parse(text), { paste } = st(); ui.bulk = null; Object.assign(st(), { rows, skipped, name, plan: way.plan, ask: way.askForm, paste }); render(); }
  async function change(el) {
    if (el.dataset.i === 'bulk-paste') return; const u = st();
    if (el.dataset.i === 'bulk-on') { u.picks.set(Number(el.dataset.line), el.checked); return render(true); }
    if (el.dataset.i === 'bulk-form') { u.forms.set(Number(el.dataset.line), el.value); return render(true); }
    const f = el.files[0]; if (!f) return; el.value = '';
    read(decode(await f.arrayBuffer()), f.name);
  }
  return { views, actions, change, typed: (t) => { st().paste = t; } };
}
