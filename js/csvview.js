// 「CSVで入れる」の画面。ひな形を書き出し、埋めたCSVを確かめてから取り込む。ファイルはこの端末の中だけで読む
import * as S from './store.js';
import { COLS, KINDS, decode, listText, need, parse, plan, template } from './csv.js';
import { claudeMemo } from './csvmemo.js';
import { h, raw } from './html.js';
import { today, yen } from './lib.js';
import { RATE } from './money.js';
import { ACCT, acctName } from './names.js';
import { SHARE_KINDS, compareHeld, isRakuten, planReports, readReport, statementRows } from './rakuten.js';
import { actions, changed, typed, views } from './registry.js';
import { render } from './screen.js';
import { earnMaker, spendMaker } from './tagedit.js';
import { LOAN_ID } from './tags.js';
import { giveFile, onFiles } from './transfer.js';
import { catPath, head, option, toast, ui } from './ui.js';

const CHANGED = {
  type: 'まとめ方',
  cat: 'カテゴリ',
  marks: '集計タグ',
  date: '日付',
  due: '支払い状況',
  refund: '立替払い',
  ref: '記録ID',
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
  qty: '株数',
  why: '株式分割か移管か',
  loan: 'カテゴリ',
};
const st = () =>
  (ui.csv ??= {
    rows: null,
    name: '',
    skipped: 0,
    unknown: [],
    picks: new Map(),
    undo: null,
    paste: '',
    memo: false,
    error: '',
    reports: null,
    links: new Map(),
    shares: new Map(),
    prices: new Map(),
    cats: new Map(),
  });
const stored = (list) => list.map((t) => ({ id: t.id, ...S.record(t.id).data }));
// CSVの記録ID → 記録のID。消した記録も覚えておき、読み直しで戻らないようにする
const refs = () => {
  const m = new Map();
  for (const r of S.recs.values()) if (r.data?.ref && (!r.deleted || !m.has(r.data.ref))) m.set(r.data.ref, r.id);
  return m;
};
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
  earnMaker,
  spendMaker,
  groups: S.groups(),
  refs: refs(),
  catMemo: S.setting('csvCats', {}),
  catPicks: ui.csv?.cats,
});
// 楽天証券の報告書は、銘柄の結び付けを変えるたびに行を作り直す
const made = (u) => (u.reports ? statementRows(u.reports, ctx(), u.links, u.shares, u.prices) : { rows: u.rows });
const decide = (u, m) => (u.reports ? planReports(m, ctx(), u.picks) : plan(m.rows, ctx(), u.picks));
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
  return h`<span class="mid"><span class="t wrap">${title}</span><span class="s wrap">${[
    md(v.date),
    it.kind,
    v.who !== title && v.who,
    acctName(v.acct, v.date),
    v.cat?.join(' › ') ||
      (v.leaf &&
        ctx()
          .catOf({ tags: S.pathOf(v.leaf) })
          .join(' › ')),
    it.info,
    v.marks?.map((m) => `#${m}`).join(' '),
    v.memo,
  ]
    .filter(Boolean)
    .join(
      '・',
    )}</span>${more}${it.extra ? h`<span class="s wrap late">この区分で使わない列（${it.extra.join('、')}）は読みません</span>` : ''}</span><span class="amt num">${v.why ? `+${v.qty.toLocaleString()}株` : yen(v.amount)}</span>`;
};
const tick = (it, more) =>
  h`<label class="row"><input type="checkbox" data-i="csv-on" data-line="${it.line}" ${it.on && 'checked'}>${csvLine(it, more)}</label>`;
const changes = (it) => {
  if (it.now !== undefined) return h`<span class="s wrap">${yen(it.now)} → <b>${yen(it.v.amount)}</b></span>`;
  const l = [
    ...new Set(
      (it.recs || []).flatMap((r) => {
        const was = S.record(r.id)?.data || {};
        const split = (d) => ({
          ...d,
          cat: (d.tags || []).filter((x) => !S.record(x)?.data.group),
          marks: (d.tags || []).filter((x) => S.record(x)?.data.group).sort(),
        });
        const a = split(was),
          b = split(r.data);
        return Object.keys(CHANGED)
          .filter((k) => JSON.stringify(a[k] || '') !== JSON.stringify(b[k] || ''))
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
  h`<label class="btn ${cls}">${label}<input type="file" accept=".csv,.txt,.tsv,text/csv" data-i="csv" multiple hidden></label>`;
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
// 家計簿にない支出のカテゴリ。新しく足すか、今あるカテゴリを使うかを選ぶ
const pathsCard = (list) => {
  const cats = S.categories().flatMap((c) => [[c], ...c.genres.flatMap((g) => [[c, g], ...g.subs.map((x) => [c, g, x])])]),
    news = list.filter((x) => !x.to).length,
    // いちばん下の名前が同じカテゴリを、先に並べる
    first = (x) => [...cats].sort((a, b) => (b.at(-1).name === x.path.at(-1)) - (a.at(-1).name === x.path.at(-1)));
  return h`<section class="card"><details class="bulk" style="margin:0;padding:0;border:0" ${(news || list.some((x) => x.set)) && 'open'}><summary>家計簿にない支出のカテゴリ（${list.length.toLocaleString()}件）</summary><p class="sub" style="margin:6px 0 12px">そのまま取り込むと、新しいカテゴリとして足します。今あるカテゴリに入れるときは、選んでください。次からは覚えています。</p>${list.map(
    (x) =>
      h`<label class="field" style="display:block;padding:10px 0"><span style="display:block;width:auto;margin-bottom:4px">${x.name}<small style="display:inline">（${x.n.toLocaleString()}件）</small></span><select data-i="csv-cat" style="width:100%" data-key="${x.key}">${option('', '新しく足す', x.to)}${first(x).map((l) => option(l.at(-1).id, l.map((n) => n.name).join(' > '), x.to))}</select></label>`,
  )}</details></section>`;
};
// 買った記録がなく、最初に出てきた月に移管で入ったものとする銘柄
const firstsCard = (list) =>
  h`<section class="card"><details class="bulk" style="margin:0;padding:0;border:0" ${list.length <= 5 && 'open'}><summary>移管として入れる銘柄（${list.length.toLocaleString()}件）</summary><p class="sub" style="margin:6px 0 12px">買った記録がないので、最初に出てきた月に、ほかの証券会社から移したものとして「株式購入」「債券購入」に入れます。預金・現金は、買った額だけ減ります。買った額は、報告書の平均取得単価から計算し、なければ最初の評価額を仮に使います。取り込んだあと、「履歴」から日付も額も直せます。</p><div class="rows">${list.map(
    (x) =>
      h`<div class="row"><span class="mid"><span class="t wrap">${x.name}</span><span class="s wrap">${[md(x.day), ACCT[x.acct] || '債券', x.exact ? '平均取得単価から計算' : '評価額で仮置き'].join('・')}</span></span><span class="amt num">${yen(x.cost)}</span></div>`,
  )}</div></details></section>`;
// 評価金額のない銘柄。本人が調べた値段を入れると、その日の時価になる
const num2 = (n) => n.toLocaleString('ja-JP', { maximumFractionDigits: 2 });
const askLine = (q) => {
  const unit = q.per >= 1000 ? '口' : '株',
    each = q.bond ? `額面${q.per.toLocaleString()}円あたりの値段` : `${q.per === 1 ? '1' : q.per.toLocaleString()}${unit}の値段`,
    s = q.split?.before > 0 && q.split,
    cur = q.cur === 'JPY' ? '円' : q.cur;
  return h`<div class="val"><p class="vh"><b>${q.name}</b><small>${q.bond ? `額面 ${q.qty.toLocaleString()}円` : `${q.qty.toLocaleString()}${unit}`}</small></p>${s ? h`<p class="sub">${md(s.day)}に、1株が${num2((s.before + s.qty) / s.before)}株になりました（${s.before.toLocaleString()}株 → ${(s.before + s.qty).toLocaleString()}株）。</p>` : ''}<label class="field money"><span>${s ? `分割後の、${each}` : each}（${cur}）<small>${md(q.day)}の終値。休みの日なら、その前の営業日</small></span><input data-i="csv-price" data-key="${q.key}" value="${q.text}" inputmode="decimal" autocomplete="off"></label>${
    q.bad
      ? h`<p class="sub late">値段を読めません。数字で入れてください</p>`
      : q.value !== null
        ? h`<p class="sub">評価額 ${q.cur === 'JPY' ? yen(Math.round(q.value)) : `${q.cur} ${num2(q.value)}`}</p>`
        : ''
  }${q.near ? h`<p class="sub ${q.far && 'late'}">${q.far ? '前後の月と大きく違います。分割前の値段か、あとの分割に合わせて直された値段でないか、確かめてください。' : ''}目安: ${md(q.near.day)}の報告書では${s ? '、分割後に直すと' : ''} ${num2(q.near.price)}${cur}</p>` : ''}${q.poor && q.value === null ? h`<p class="sub late">買った記録もない銘柄です。値段を入れるまで、買った額が決まらないので取り込めません。</p>` : ''}</div>`;
};
const asksCard = (list) =>
  h`<section class="card"><h2>値段を入れてください（${list.length.toLocaleString()}件）</h2><p class="sub" style="margin:6px 0 12px">株式分割のあった月などで、報告書に評価単価と評価金額がない銘柄です。その日の値段を調べて入れると、時価として取り込みます。空のままでも、ほかの記録は取り込めます。あとで同じ報告書を読み直すか、「入力」の「時価」から入れられます。</p>${list.map(askLine)}</section>`;
// お金が動かず、株数だけが増えた取引。株式分割か移管かを選ぶ
const sharesCard = (list) =>
  h`<section class="card"><h2>株数だけが増えた取引</h2><p class="sub" style="margin:6px 0 12px">報告書に金額がなく、株数だけが増えたものです。株式分割は、買った額を変えずに株数だけを足します。他社からの移管で、買った記録が家計簿になければ、前の証券会社で買った日と額を入れてください。何回かに分けて買っていれば、先に「入力」の「株式購入」で1回ずつ記録し、「買った記録は家計簿にある」を選びます。</p>${list.map(
    (s) =>
      h`<div class="val"><p class="vh"><b>${s.name}</b><small>${md(s.day)}・${acctName(s.acct, s.day)}・${s.deal}・+${s.qty.toLocaleString()}株${s.before > 0 ? `（${s.before.toLocaleString()}株から）` : ''}</small></p><label class="field"><span>種類</span><select data-i="csv-share" data-k="as" data-id="${s.id}">${s.as ? '' : option('', '選んでください', '')}${Object.entries(SHARE_KINDS).map(([k, l]) => option(k, l, s.as))}</select></label>${
        s.as === 'bought'
          ? h`<label class="field"><span>買った日</span><input type="date" data-i="csv-share" data-k="date" data-id="${s.id}" value="${s.date}" max="${s.day}"></label><label class="field money"><span>買った額</span><input data-i="csv-share" data-k="cost" data-id="${s.id}" value="${typeof s.cost === 'number' ? s.cost.toLocaleString('ja-JP') : s.cost}" inputmode="numeric" autocomplete="off"></label>${s.hint ? h`<p class="sub">はじめの額は、報告書の平均取得単価×株数です。</p>` : ''}`
          : ''
      }</div>`,
  )}</section>`;
// 報告書を読んだときだけ出す、ファイルの一覧、知らせること、銘柄の結び付け
function reportCards(u, m, p) {
  const files = [...u.reports]
      .sort((x, y) => (x.base < y.base ? -1 : 1))
      .map(
        (r) =>
          h`<div class="row"><span class="mid"><span class="t wrap">${md(r.base)}</span><span class="s wrap">${r.file}</span></span><span class="s num">銘柄 ${r.holdings.length}・取引 ${r.deals.length}</span></div>`,
      ),
    notes = [...m.notes, ...(p.notes || []), ...compareHeld(m, p.after)],
    links = m.groups.filter((g) => !g.known && g.list.length),
    others = [...new Set(u.reports.flatMap((r) => r.others))],
    count = (k) => u.reports.reduce((n, r) => n + r[k], 0),
    cash = count('skipped'),
    later = count('later');
  return h`${notes.length ? h`<section class="card" role="alert"><h2>確かめてください</h2>${notes.map((t) => h`<p class="late" style="margin:6px 0 0;overflow-wrap:anywhere">${t}</p>`)}</section>` : ''}${
    links.length
      ? h`<section class="card"><h2>銘柄の結び付け</h2><p class="sub" style="margin:6px 0 12px">家計簿の銘柄と名前が違うものです。もう記録してある銘柄なら、選んでください。選ばないと、新しい銘柄として入り、二重になります。次からは覚えています。</p>${links.map(
          (g) =>
            h`<label class="field"><span>${g.name}（${ACCT[g.acct]}）</span><select data-i="csv-link" data-key="${g.key}">${option('', '新しい銘柄として入れる', g.fresh ? '' : g.asset)}${g.list.map((a) => option(a.id, a.name, g.fresh ? '' : g.asset))}</select></label>`,
        )}</section>`
      : ''
  }${m.firsts.length ? firstsCard(m.firsts) : ''}${m.shares.length ? sharesCard(m.shares) : ''}${m.asks.length ? asksCard(m.asks) : ''}<section class="card"><details class="bulk" style="margin:0;padding:0;border:0" ${files.length <= 3 && 'open'}><summary>読んだファイル（${files.length}件）</summary><div class="rows">${files}</div></details>${cash ? h`<p class="sub" style="margin-top:8px">入金・出金・振替など、口座の残高だけが動く${cash.toLocaleString()}件は使いません。</p>` : ''}${later ? h`<p class="sub" style="margin-top:8px">受渡日が基準日よりあとの${later.toLocaleString()}件は、次の月の報告書から入れます。</p>` : ''}${others.length ? h`<p class="sub" style="margin-top:8px;overflow-wrap:anywhere">使わない表: ${others.join('、')}</p>` : ''}</section>`;
}
function start(u) {
  return h`${u.error ? h`<section class="card" role="alert"><h2>読み込めませんでした</h2><p class="late" style="margin:6px 0 0;overflow-wrap:anywhere">${u.error}</p></section>` : ''}<section class="card"><h2>1. ひな形を埋める</h2><p class="sub" style="margin:6px 0 12px">収入も支出も資産も、1件を1行に書きます。列はどの区分でも同じです。NumbersやExcelで埋めて、CSVで書き出します。説明と例の行は、残したままでも読み込みません。</p><div class="btns"><button class="btn pri" data-a="csv-template">ひな形を書き出す</button><button class="btn" data-a="csv-list">今ある資産・借金・未払いを書き出す</button></div></section>
      <section class="card"><h2>楽天証券の取引残高報告書</h2><p class="sub" style="margin:6px 0 12px">CSVをそのまま読み込めます。何か月分でも、まとめて選べます。売買と配当・分配金、基準日の時価が入ります。新規公開（IPO）の応募、債券、株式分割、他社からの移管にも対応しています。NISAは枠ごとに分けます。もう記録があるものは、選ぶまで入りません。ファイル名の日付を基準日にするので、名前は変えないでください。</p>${file('報告書を選ぶ', 'pri')}</section>
      <section class="card"><h2>Claudeに書類から作ってもらう</h2><p class="sub" style="margin:6px 0 12px">給与明細や、証券会社・年金などの書類と、この説明をClaudeに渡すと、同じ形のCSVにしてもらえます。説明には、カテゴリの名前が入ります。記録や金額は入りません。</p><div class="btns"><button class="btn pri" data-a="csv-memo-copy">説明をコピー</button><button class="btn" data-a="csv-memo">説明を書き出す</button></div>${u.memo ? h`<textarea class="td-in" rows="8" readonly aria-label="Claudeに渡す説明" style="margin-top:12px">${memo()}</textarea>` : ''}</section>
      <section class="card"><h2>2. CSVを読み込む</h2><p class="sub" style="margin:6px 0 12px">読み込んだ内容を確かめてから保存します。同じCSVを読み直しても、二重にはなりません。「記録ID」の列があるCSV（カーライフなど）は、日付や金額を直して読み直しても、同じ記録が変わります。読み込んだCSVは、どこにも送りません。</p>${file('ファイルを選ぶ', 'pri')}<details class="bulk" ${u.paste && 'open'}><summary>文字を貼り付けて読み込む</summary><textarea class="td-in" data-i="csv-paste" rows="6" placeholder="${COLS.join(',')}" aria-label="CSVの文字" style="margin-top:10px">${u.paste}</textarea><button class="btn" data-a="csv-read" style="margin-top:10px">内容を確かめる</button></details></section>${guide()}`;
}
function check(u) {
  const m = made(u),
    p = decide(u, m),
    of = (s) => p.items.filter((it) => it.st === s),
    news = of('new'),
    edits = of('change'),
    gones = of('gone'),
    asks = of('check'),
    sames = of('same'),
    bads = of('bad'),
    n = p.items.filter((it) => it.on).length;
  return h`${u.reports ? reportCards(u, m, p) : ''}${p.paths.length ? pathsCard(p.paths) : ''}<section class="card"><h2>${u.name}</h2><div class="rows">${[
    ['新しく入る', news],
    ['内容を変える', edits],
    ['消す', gones],
    ['確かめてほしい', asks],
    ['取り込み済み（何もしない）', sames],
    ['入れられない', bads],
  ]
    .filter(([, l]) => l.length)
    .map(
      ([t, l]) =>
        h`<div class="row"><span class="mid"><span class="t">${t}</span></span><span class="amt num">${l.length.toLocaleString()}件</span></div>`,
    )}</div>${!p.items.length ? h`<p class="sub" style="margin-top:8px">${u.skipped ? '説明と例の行しかありません。その下に、記録を書いてください。' : '記録の行がありません。'}</p>` : ''}${u.unknown.length ? h`<p class="sub late" style="margin-top:8px">知らない列（${u.unknown.join('、')}）は読みません。</p>` : ''}${p.cats.length ? h`<p class="sub" style="margin-top:8px">家計簿にない収入のカテゴリ（${p.cats.join('、')}）を足します。</p>` : ''}${p.noMarks.length ? h`<p class="sub late" style="margin-top:8px">家計簿にない集計タグ（${p.noMarks.join('、')}）は付けません。設定の「集計タグ」で作ってから読み直すと、付きます。</p>` : ''}
      ${part(
        '入れられない',
        u.reports ? 'ほかの行は取り込めます。' : 'ほかの行は取り込めます。直したCSVを読み直せば、残りだけが入ります。',
        bads.map(
          (it) =>
            h`<div class="row"><span class="mid"><span class="t wrap">${it.at || `${it.line}行目`}${it.raw.name || it.raw.who ? `　${it.raw.name || it.raw.who}` : ''}</span><span class="s wrap">${[it.raw.date, it.raw.kind].filter(Boolean).join('・')}</span>${it.why.map((w) => h`<span class="s wrap late">${w}</span>`)}</span><span class="amt num">${it.raw.amount}</span></div>`,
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
        '消す',
        'CSVで1件の分け方が変わり、なくなった行です。残すと、金額が二重になることがあります。',
        gones.map((it) => tick(it)),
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
      <div class="btns" style="margin-top:14px"><button class="btn" data-a="csv-clear">やめる</button>${file('別のファイルを選ぶ', '')}<button class="btn pri" data-a="csv-go" ${!n && raw('disabled')}>${n.toLocaleString()}件を取り込む</button></div></section>${bads.length && !u.reports ? guide() : ''}`;
}
const done = (u) =>
  h`<section class="card"><h2>${[u.undo.fresh && `${u.undo.fresh.toLocaleString()}件を取り込みました`, u.undo.edits && `${u.undo.edits.toLocaleString()}件の内容を変えました`, u.undo.gone && `${u.undo.gone.toLocaleString()}件を消しました`].filter(Boolean).join('。')}</h2><p class="sub" style="margin:6px 0 12px">「履歴」や「資産」で確かめられます。「元に戻す」は、家計簿を閉じるまで使えます。</p><div class="btns"><button class="btn" data-a="csv-undo">元に戻す</button><button class="btn pri" data-a="csv-clear">閉じる</button></div></section>`;
const give = (text, name) => giveFile(new File([text], name, { type: 'text/csv' }));
let busy = false;
// files: [{ name, text }]。楽天証券の報告書は何枚でも、ひな形のCSVは1つずつ読む
function read(files) {
  const { paste } = st();
  ui.csv = null;
  try {
    const mine = files.filter((f) => isRakuten(f.text)),
      [one] = files;
    if (mine.length === files.length)
      Object.assign(st(), { reports: files.map((f) => readReport(f.text, f.name)), rows: [], name: '楽天証券の取引残高報告書', paste });
    else if (files.length === 1) Object.assign(st(), parse(one.text), { name: one.name, paste });
    else
      throw new Error(
        mine.length
          ? `楽天証券の取引残高報告書ではないファイルが混ざっています（${files
              .filter((f) => !mine.includes(f))
              .map((f) => f.name)
              .join('、')}）。分けて読み込んでください`
          : 'まとめて読み込めるのは、楽天証券の取引残高報告書だけです。ひな形のCSVは、1つずつ選んでください',
      );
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
    read([{ name: '貼り付けたCSV', text: paste.replace(/^\s*```.*$/gm, '') }]);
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
      const p = decide(u, made(u)),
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
      const gone = going.filter((it) => it.gone).length,
        edits = going.filter((it) => it.had || it.now !== undefined).length - gone;
      ui.csv = null;
      st().undo = { olds, ids, edits, gone, fresh: going.length - edits - gone };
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

// 入力で行が増えたり減ったりしても、選んだチェックは同じ行に残す
const keepPicks = (fn) => {
  const u = st(),
    ids = new Map(made(u).rows.map((r) => [r.line, r.id])),
    was = new Map([...u.picks].map(([line, on]) => [ids.get(line), on]));
  fn(u);
  u.picks = new Map(
    made(u)
      .rows.filter((r) => r.id && was.has(r.id))
      .map((r) => [r.line, was.get(r.id)]),
  );
  render(true);
};

Object.assign(changed, {
  'csv-cat': (el) => {
    st().cats.set(el.dataset.key, el.value);
    render(true);
  },
  'csv-price': (el) => keepPicks((u) => u.prices.set(el.dataset.key, el.value.trim())),
  'csv-on': (el) => {
    st().picks.set(Number(el.dataset.line), el.checked);
    render(true);
  },
  'csv-link': (el) => {
    keepPicks((u) => u.links.set(el.dataset.key, el.value));
  },
  'csv-share': (el) => {
    const { id, k } = el.dataset;
    keepPicks((u) => u.shares.set(id, { ...u.shares.get(id), [k]: el.value }));
  },
  csv: onFiles(async (fs) => read(await Promise.all(fs.map(async (f) => ({ name: f.name, text: decode(await f.arrayBuffer()) }))))),
});
