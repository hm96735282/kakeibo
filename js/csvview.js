// 「CSVで入れる」の画面。ひな形を書き出し、埋めたCSVを確かめてから取り込む。ファイルはこの端末の中だけで読む
import * as S from './store.js';
import { COLS, KINDS, decode, listText, need, parse, plan, template } from './csv.js';
import { claudeMemo } from './csvmemo.js';
import { h, raw } from './html.js';
import { today, yen } from './lib.js';
import { RATE } from './money.js';
import { ACCT } from './names.js';
import { actions, changed, typed, views } from './registry.js';
import { render } from './screen.js';
import { earnMaker } from './tagedit.js';
import { LOAN_ID } from './tags.js';
import { giveFile, onFile } from './transfer.js';
import { catPath, head, toast, ui } from './ui.js';

const CHANGED = {
  tags: 'カテゴリ',
  memo: 'メモ',
  acct: '口座',
  sold: '売った数',
  held: '売る前の数',
  place: '相手',
  payer: '相手',
  item: '名前',
  about: '名前',
  assetId: '結び付く先',
  amount: '金額',
  tax: '税金',
  part: '全部か一部か',
  loan: 'カテゴリ',
};
const st = () =>
  (ui.csv ??= { rows: null, name: '', skipped: 0, unknown: [], picks: new Map(), undo: null, paste: '', memo: false, error: '' });
const stored = (list) => list.map((t) => ({ id: t.id, ...S.record(t.id).data }));
const ctx = () => ({
  start: S.start(),
  today: today(),
  now: Date.now(),
  rate: S.setting('rate', RATE),
  assets: S.assets(),
  moves: S.moves(),
  txs: stored(S.txs()),
  incomes: stored(S.incomes()),
  record: S.record,
  cats: S.categories(),
  earns: S.earns(),
  loan: LOAN_ID,
  pathOf: S.pathOf,
  catOf: (t) => catPath(S.describe(t)),
  earnMaker: earnMaker,
});
const md = (d) => d.replace(/-/g, '/');
// カテゴリを「大 > 中 > 小」の形で並べる。いちばん下の段だけ
const paths = (cats) =>
  cats
    .flatMap((c) => (c.genres?.length ? c.genres.flatMap((g) => (g.subs?.length ? g.subs.map((u) => [c, g, u]) : [[c, g]])) : [[c]]))
    .filter((l) => l.at(-1).id !== LOAN_ID)
    .map((l) => l.map((n) => n.name).join(' > '));
const memo = () => claudeMemo(paths(S.categories()), paths(S.earns()));
const csvLine = (it, more = '') => {
  const { v } = it,
    title = v.name || v.who || v.cat?.at(-1) || it.kind;
  return h`<span class="mid"><span class="t wrap">${title}</span><span class="s wrap">${[md(v.date), it.kind, v.who !== title && v.who, ACCT[v.acct], v.cat?.join(' › '), it.info, v.memo].filter(Boolean).join('・')}</span>${more}${it.extra ? h`<span class="s wrap late">この区分で使わない列（${it.extra.join('、')}）は読みません</span>` : ''}</span><span class="amt num">${yen(v.amount)}</span>`;
};
const tick = (it, more) =>
  h`<label class="row"><input type="checkbox" data-i="csv-on" data-line="${it.line}" ${it.on && 'checked'}>${csvLine(it, more)}</label>`;
const changes = (it) => {
  if (it.now !== undefined) return h`<span class="s wrap">${yen(it.now)} → <b>${yen(it.v.amount)}</b></span>`;
  const l = [
    ...new Set(
      (it.recs || []).flatMap((r) => {
        const was = S.record(r.id)?.data || {};
        return Object.keys(CHANGED)
          .filter((k) => JSON.stringify(was[k] || '') !== JSON.stringify(r.data[k] || ''))
          .map((k) => CHANGED[k]);
      }),
    ),
  ];
  return l.length ? h`<span class="s wrap">変わる項目: ${l.join('、')}</span>` : '';
};
const part = (title, note, list, open = true) =>
  !list.length
    ? ''
    : h`<details class="bulk" ${open && 'open'}><summary>${title}（${list.length.toLocaleString()}件）</summary>${note && h`<p class="sub">${note}</p>`}<div class="rows">${list}</div></details>`;
const file = (label, cls) =>
  h`<label class="btn ${cls}">${label}<input type="file" accept=".csv,.txt,.tsv,text/csv" data-i="csv" hidden></label>`;
const use = (k, must) =>
  ['name', 'who', 'cat', 'acct', 'sold', 'held']
    .map((c) => [c, need(k, c)])
    .filter(([, n]) => n && !!n.must === must)
    .map(
      ([c, n]) =>
        `${{ name: '名前', who: '相手', cat: 'カテゴリ', acct: '口座', sold: '売った数', held: '売る前の数' }[c]}${n.text ? `（${n.text}）` : ''}`,
    )
    .join('、');
const guide = () =>
  h`<section class="card"><h2>区分ごとに書く列</h2><p class="sub" style="margin:6px 0 4px">日付、区分、金額は、どの区分でも必ず書きます。太字は必ず書く列、細字は書かなくてもよい列です。メモは、どの区分にも書けます。</p><div class="rows">${Object.entries(
    KINDS,
  ).map(([k, { note }]) => {
    const a = use(k, true),
      b = use(k, false);
    return h`<div class="row"><span class="mid"><span class="t wrap">${k}</span><span class="s wrap cols">${a && h`<b>${a}</b>`}${b ? `${a ? '　' : ''}${b}` : ''}</span>${note ? h`<span class="s wrap">${note}</span>` : ''}</span></div>`;
  })}</div></section>`;
function start(u) {
  return h`${u.error ? h`<section class="card" role="alert"><h2>読み込めませんでした</h2><p class="late" style="margin:6px 0 0;overflow-wrap:anywhere">${u.error}</p></section>` : ''}<section class="card"><h2>1. ひな形を埋める</h2><p class="sub" style="margin:6px 0 12px">収入も支出も資産も、1件を1行に書きます。列はどの区分でも同じです。NumbersやExcelで埋めて、CSVで書き出します。説明と例の行は、残したままでも読み込みません。</p><div class="btns"><button class="btn pri" data-a="csv-template">ひな形を書き出す</button><button class="btn" data-a="csv-list">今ある資産・借金・未払いを書き出す</button></div></section>
      <section class="card"><h2>Claudeに書類から作ってもらう</h2><p class="sub" style="margin:6px 0 12px">給与明細や、証券会社・年金などの書類と、この説明をClaudeに渡すと、同じ形のCSVにしてもらえます。説明には、カテゴリの名前が入ります。記録や金額は入りません。</p><div class="btns"><button class="btn pri" data-a="csv-memo-copy">説明をコピー</button><button class="btn" data-a="csv-memo">説明を書き出す</button></div>${u.memo ? h`<textarea class="td-in" rows="8" readonly aria-label="Claudeに渡す説明" style="margin-top:12px">${memo()}</textarea>` : ''}</section>
      <section class="card"><h2>2. CSVを読み込む</h2><p class="sub" style="margin:6px 0 12px">読み込んだ内容を確かめてから保存します。同じCSVを読み直しても、二重にはなりません。読み込んだCSVは、どこにも送りません。</p>${file('ファイルを選ぶ', 'pri')}<details class="bulk" ${u.paste && 'open'}><summary>文字を貼り付けて読み込む</summary><textarea class="td-in" data-i="csv-paste" rows="6" placeholder="${COLS.join(',')}" aria-label="CSVの文字" style="margin-top:10px">${u.paste}</textarea><button class="btn" data-a="csv-read" style="margin-top:10px">内容を確かめる</button></details></section>${guide()}`;
}
function check(u) {
  const p = plan(u.rows, ctx(), u.picks),
    of = (s) => p.items.filter((it) => it.st === s),
    news = of('new'),
    edits = of('change'),
    asks = of('check'),
    sames = of('same'),
    bads = of('bad'),
    n = p.items.filter((it) => it.on).length;
  return h`<section class="card"><h2>${u.name}</h2><div class="rows">${[
    ['新しく入る', news],
    ['内容を変える', edits],
    ['確かめてほしい', asks],
    ['取り込み済み（何もしない）', sames],
    ['入れられない', bads],
  ]
    .filter(([, l]) => l.length)
    .map(
      ([t, l]) =>
        h`<div class="row"><span class="mid"><span class="t">${t}</span></span><span class="amt num">${l.length.toLocaleString()}件</span></div>`,
    )}</div>${!p.items.length ? h`<p class="sub" style="margin-top:8px">${u.skipped ? '説明と例の行しかありません。その下に、記録を書いてください。' : '記録の行がありません。'}</p>` : ''}${u.unknown.length ? h`<p class="sub late" style="margin-top:8px">知らない列（${u.unknown.join('、')}）は読みません。</p>` : ''}${p.cats.length ? h`<p class="sub" style="margin-top:8px">家計簿にない収入のカテゴリ（${p.cats.join('、')}）を足します。</p>` : ''}
      ${part(
        '入れられない',
        'ほかの行は取り込めます。直したCSVを読み直せば、残りだけが入ります。',
        bads.map(
          (it) =>
            h`<div class="row"><span class="mid"><span class="t wrap">${it.line}行目${it.raw.name || it.raw.who ? `　${it.raw.name || it.raw.who}` : ''}</span><span class="s wrap">${[it.raw.date, it.raw.kind].filter(Boolean).join('・')}</span>${it.why.map((w) => h`<span class="s wrap late">${w}</span>`)}</span><span class="amt num">${it.raw.amount}</span></div>`,
        ),
      )}
      ${part(
        '確かめてほしい',
        'チェックを付けたものだけ、取り込みます。もうある記録と同じものなら、付けないでください。',
        asks.map((it) => tick(it, h`<span class="s wrap late">${it.ask}</span>${it.st === 'check' && it.had ? changes(it) : ''}`)),
      )}
      ${part(
        '内容を変える',
        '',
        edits.map((it) => tick(it, changes(it))),
      )}
      ${part(
        '新しく入る',
        '',
        news.map((it) => tick(it)),
        news.length <= 30,
      )}
      ${part(
        '取り込み済み',
        '',
        sames.map((it) => h`<div class="row">${csvLine(it)}</div>`),
        false,
      )}
      <div class="btns" style="margin-top:14px"><button class="btn" data-a="csv-clear">やめる</button>${file('別のファイルを選ぶ', '')}<button class="btn pri" data-a="csv-go" ${!n && raw('disabled')}>${n.toLocaleString()}件を取り込む</button></div></section>${bads.length ? guide() : ''}`;
}
const done = (u) =>
  h`<section class="card"><h2>${[u.undo.fresh && `${u.undo.fresh.toLocaleString()}件を取り込みました`, u.undo.edits && `${u.undo.edits.toLocaleString()}件の内容を変えました`].filter(Boolean).join('。')}</h2><p class="sub" style="margin:6px 0 12px">「履歴」や「資産」で確かめられます。「元に戻す」は、家計簿を閉じるまで使えます。</p><div class="btns"><button class="btn" data-a="csv-undo">元に戻す</button><button class="btn pri" data-a="csv-clear">閉じる</button></div></section>`;
const give = (text, name) => giveFile(new File([text], name, { type: 'text/csv' }));
let busy = false;
function read(text, name) {
  const { paste } = st();
  ui.csv = null;
  try {
    Object.assign(st(), parse(text), { name, paste });
  } catch (e) {
    Object.assign(st(), { error: e.message, paste });
  }
  render();
  scrollTo(0, 0);
}

Object.assign(views, {
  csv: () => {
    const u = st();
    return h`${head('CSVで入れる', 'settings')}${u.undo ? done(u) : u.rows ? check(u) : start(u)}`;
  },
});

Object.assign(actions, {
  'csv-template': () => give(template(), '家計簿-CSVのひな形.csv'),
  'csv-list': () => give(listText(ctx()), `家計簿-資産・借金・未払い-${today()}.csv`),
  'csv-memo': () => giveFile(new File([memo()], 'Claudeに渡す説明.md', { type: 'text/markdown' })),
  'csv-memo-copy': async () => {
    try {
      await navigator.clipboard.writeText(memo());
      toast('コピーしました。書類と一緒にClaudeに渡してください');
    } catch {
      st().memo = true;
      render(true);
      toast('コピーできませんでした。表示した全文を選んでコピーしてください');
    }
  },
  'csv-read': () => {
    const { paste } = st();
    if (!paste.trim()) return toast('CSVの文字を貼り付けてください');
    read(paste.replace(/^\s*```.*$/gm, ''), '貼り付けたCSV');
  },
  'csv-clear': () => {
    ui.csv = null;
    render();
  },
  'csv-go': async () => {
    const u = st();
    if (busy || !u.rows) return;
    busy = true;
    try {
      const p = plan(u.rows, ctx(), u.picks),
        going = p.items.filter((it) => it.on);
      if (!going.length) return;
      // 取り消せるように、変える前の内容を控える
      const live = p.list.filter((r) => {
          const now = S.record(r.id);
          return now && !now.deleted;
        }),
        olds = live.map((r) => ({ id: r.id, kind: r.kind, data: S.record(r.id).data })),
        ids = p.list.filter((r) => !live.includes(r)).map((r) => r.id);
      await S.put(p.list);
      const edits = going.filter((it) => it.had || it.now !== undefined).length;
      ui.csv = null;
      st().undo = { olds, ids, edits, fresh: going.length - edits };
      render();
    } finally {
      busy = false;
    }
  },
  'csv-undo': async () => {
    const { undo } = st();
    if (!undo) return;
    ui.csv = null;
    await S.put([...undo.olds, ...undo.ids.map((id) => ({ ...S.record(id), updatedAt: undefined, deleted: true }))]);
    render();
    toast('元に戻しました');
  },
});

Object.assign(typed, {
  'csv-paste': (el) => {
    st().paste = el.value;
  },
});

Object.assign(changed, {
  'csv-on': (el) => {
    st().picks.set(Number(el.dataset.line), el.checked);
    render(true);
  },
  csv: onFile(async (f) => read(decode(await f.arrayBuffer()), f.name)),
});
