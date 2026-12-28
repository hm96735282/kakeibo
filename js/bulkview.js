// 「資産・未払いをCSVで入れる」の画面。ひな形を書き出し、埋めたCSVを確かめてから取り込む。ファイルはこの端末の中だけで読む
import { h, raw } from './html.js';
import * as L from './lib.js';
import * as S from './store.js';
import { KINDS, LABEL, decode, listText, parse, plan, template } from './bulk.js';
import { RATE } from './money.js';

const { yen, today } = L;
const ACCT = { nisa: 'NISA', tokutei: '特定口座' };

export function bulkView(x) {
  const { ui, head, toast, render, giveFile } = x, st = () => (ui.bulk ??= { rows: null, name: '', skipped: 0, picks: new Map(), undo: null });
  const catNames = (t) => { const c = S.describe(t); return [c.categoryId, c.genreId, c.subId].map((id) => id && S.node(id)?.name).filter(Boolean); };
  const ctx = () => ({ start: S.start(), today: today(), now: Date.now(), rate: S.setting('rate', RATE), assets: S.assets(), moves: S.moves(), txs: S.txs().map((t) => ({ id: t.id, ...S.record(t.id).data })), cats: S.categories(), pathOf: S.pathOf, catOf: catNames });
  const md = (d) => d.replace(/-/g, '/'), when = (it) => (it.kind === 'value' ? `${it.v.date.slice(0, 4)}年末` : md(it.v.date));
  const show = (k, v) => (v === undefined || v === '' ? 'なし' : ['amount', 'tax'].includes(k) ? yen(v) : ['date', 'from', 'back'].includes(k) ? md(v) : k === 'acct' ? ACCT[v] || v : k === 'part' ? (v ? '一部' : '全部') : k === 'cat' ? [v].flat().join(' › ') : String(v));
  // その行で何が起きるか
  function effect(it) {
    const { kind, v } = it, t = it.target;
    return [v.acct && (ACCT[v.acct] || v.acct), it.made && '新しい銘柄', kind === 'due' && [v.cat].flat().join(' › '), ['back', 'pay'].includes(kind) && t && `${md(t.date)}の${kind === 'back' ? '預け入れ' : '未払い'}の${v.part ? '一部' : '全部'}`, it.gain ? (it.gain > 0 ? `利息 ${yen(it.gain)}` : `損失 ${yen(-it.gain)}`) : '', it.fee ? `手数料 ${yen(it.fee)}` : '', kind === 'sell' && it.data?.tax ? `税金 ${yen(it.data.tax)}` : '', kind === 'sell' && v.held && `${v.held}のうち${v.sold}を売却`, v.back && `戻る予定 ${md(v.back)}`, v.memo].filter(Boolean).join('・');
  }
  const line = (it, more = '') => h`<span class="mid"><span class="t wrap">${it.v.name}</span><span class="s wrap">${when(it)}・${KINDS[it.kind].name}${effect(it) ? `・${effect(it)}` : ''}</span>${more}${it.extra ? h`<span class="s wrap late">使わない列（${it.extra.join('、')}）は読みません</span>` : ''}</span><span class="amt num">${yen(it.v.amount)}</span>`;
  const tick = (it, more) => h`<label class="row"><input type="checkbox" data-i="bulk-on" data-line="${it.line}" ${it.on && 'checked'}>${line(it, more)}</label>`;
  const changes = (it) => (it.diff?.length ? it.diff.map((k) => h`<span class="s wrap">${LABEL[k]}: ${show(k, it.was.v[k])} → <b>${show(k, it.v[k])}</b></span>`) : '');
  const part = (title, note, list, open = true) => (!list.length ? '' : h`<details class="bulk" ${open && 'open'}><summary>${title}（${list.length}件）</summary>${note && h`<p class="sub">${note}</p>`}<div class="rows">${list}</div></details>`);
  const guide = () => h`<section class="card"><h2>種類ごとの列</h2><p class="sub" style="margin:6px 0 4px">太字は必ず入れる列、細字は任意の列です。使わない列は空のままにします。</p><div class="rows">${Object.values(KINDS).map((k) => h`<div class="row"><span class="mid"><span class="t wrap">${k.name}</span><span class="s wrap cols"><b>${k.need.map((c) => LABEL[c]).join('、')}</b>${k.may.length ? `　${k.may.map((c) => LABEL[c]).join('、')}` : ''}</span><span class="s wrap">${k.note}</span></span></div>`)}</div></section>`;
  const file = (label, cls) => h`<label class="btn ${cls}">${label}<input type="file" accept=".csv,.txt,.tsv,text/csv" data-i="bulk" hidden></label>`;
  function start() {
    return h`<section class="card"><h2>1. ひな形を書き出して埋める</h2><p class="sub" style="margin:6px 0 12px">NumbersやExcelで開き、1行に1件ずつ入れて、CSVで書き出します。説明と記入例の行は、残したままでも読み込みません。行の順番は自由です。</p><div class="btns"><button class="btn pri" data-a="bulk-template">ひな形を書き出す</button><button class="btn" data-a="bulk-list">今ある記録を書き出す</button></div><p class="sub" style="margin-top:12px">すでにある記録の日付や名前をまとめて直すときは、「今ある記録を書き出す」を使います。「番号」の列は、どの記録かを見分けるためのものなので、変えないでください。</p></section>
      <section class="card"><h2>2. 埋めたCSVを読み込む</h2><p class="sub" style="margin:6px 0 12px">読み込んだ内容を確かめてから保存します。ファイルの内容は、どこにも送りません。</p>${file('ファイルを選ぶ', 'pri')}</section>${guide()}`;
  }
  function check(u) {
    const p = plan(u.rows, ctx(), u.picks), of = (...s) => p.items.filter((it) => s.includes(it.st)), data = new Map(p.list.map((r) => [r.id, r.data])); for (const it of p.items) if (it.on) it.data = data.get(it.id);
    const news = of('new'), edits = of('change'), asks = of('check'), sames = of('same'), bads = of('bad'), n = p.items.filter((it) => it.on).length;
    return h`<section class="card"><h2>${u.name}</h2><div class="rows">${[['新しく入る', news], ['内容を変える', edits], ['確かめてほしい', asks], ['すでにある（何もしない）', sames], ['入れられない', bads]].filter(([, l]) => l.length).map(([t, l]) => h`<div class="row"><span class="mid"><span class="t">${t}</span></span><span class="amt num">${l.length.toLocaleString()}件</span></div>`)}</div>${!p.items.length ? h`<p class="sub" style="margin-top:8px">${u.skipped ? '説明と記入例の行しかありません。その下に、記録を入れてください。' : '記録の行がありません。'}</p>` : ''}
      ${part('入れられない', 'ほかの行は取り込めます。直したCSVを読み直せば、残りだけが入ります。', bads.map((it) => h`<div class="row"><span class="mid"><span class="t wrap">${it.line}行目${it.raw.name ? `　${it.raw.name}` : ''}</span><span class="s wrap">${[it.raw.date, it.raw.kind].filter(Boolean).join('・')}</span>${it.why.map((w) => h`<span class="s wrap late">${w}</span>`)}</span><span class="amt num">${it.raw.amount}</span></div>`))}
      ${part('確かめてほしい', 'チェックを付けたものだけ、取り込みます。', asks.map((it) => tick(it, h`<span class="s wrap late">${it.note}</span>${changes(it)}`)))}
      ${part('内容を変える', '', edits.map((it) => tick(it, changes(it))))}
      ${part('新しく入る', '', news.map((it) => tick(it)), news.length <= 30)}
      ${part('すでにある', '', sames.map((it) => h`<div class="row">${line(it)}</div>`), false)}
      <div class="btns" style="margin-top:14px"><button class="btn" data-a="bulk-clear">やめる</button>${file('別のファイルを選ぶ', '')}<button class="btn pri" data-a="bulk-go" ${!n && raw('disabled')}>${n.toLocaleString()}件を取り込む</button></div></section>${bads.length ? guide() : ''}`;
  }
  const done = (u) => h`<section class="card"><h2>${[u.undo.fresh && `${u.undo.fresh}件を取り込みました`, u.undo.edits && `${u.undo.edits}件の内容を変えました`].filter(Boolean).join('。')}</h2><p class="sub" style="margin:6px 0 12px">「資産」や「履歴」で確かめられます。「元に戻す」は、家計簿を閉じるまで使えます。</p><div class="btns"><button class="btn" data-a="bulk-undo">元に戻す</button><button class="btn pri" data-a="bulk-clear">閉じる</button></div></section>`;
  const views = { bulk: () => { const u = st(); return h`${head('資産・未払いのCSV', 'settings')}${u.undo ? done(u) : u.rows ? check(u) : start()}`; } };
  const give = (text, name) => giveFile(new File([text], name, { type: 'text/csv' }));
  let busy = false;
  const actions = {
    'bulk-template': () => give(template(), '家計簿-資産と未払いのひな形.csv'),
    'bulk-list': () => give(listText(ctx()), `家計簿-資産と未払いの記録-${today()}.csv`),
    'bulk-clear': () => { ui.bulk = null; render(); },
    'bulk-go': async () => {
      const u = st(); if (busy || !u.rows) return; busy = true;
      try {
        const p = plan(u.rows, ctx(), u.picks), going = p.items.filter((it) => it.on); if (!going.length) return;
        // 取り消せるように、変える前の内容を控える
        const live = p.list.filter((r) => { const now = S.record(r.id); return now && !now.deleted; }), olds = live.map((r) => ({ id: r.id, kind: r.kind, data: S.record(r.id).data })), ids = p.list.filter((r) => !live.includes(r)).map((r) => r.id);
        await S.put(p.list); const edits = going.filter((it) => it.was).length; ui.bulk = null; st().undo = { olds, ids, edits, fresh: going.length - edits }; render();
      } finally { busy = false; }
    },
    'bulk-undo': async () => { const { undo } = st(); if (!undo) return; ui.bulk = null; await S.put([...undo.olds, ...undo.ids.map((id) => ({ ...S.record(id), updatedAt: undefined, deleted: true }))]); render(); toast('元に戻しました'); },
  };
  async function change(el) {
    const u = st();
    if (el.dataset.i === 'bulk-on') { u.picks.set(Number(el.dataset.line), el.checked); return render(true); }
    const f = el.files[0]; if (!f) return; el.value = '';
    const { rows, skipped } = parse(decode(await f.arrayBuffer())); ui.bulk = null; Object.assign(st(), { rows, skipped, name: f.name }); render();
  }
  return { views, actions, change };
}
