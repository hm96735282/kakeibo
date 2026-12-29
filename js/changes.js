// 保存していない変更の一覧
import * as S from './store.js';
import { asset, catName, isMoreBond, partsOf } from './assets.js';
import { dayName } from './balance.js';
import { h } from './html.js';
import { colorOf } from './legacy.js';
import { yen } from './lib.js';
import { ACCT, PAY, formOf, splitName } from './names.js';
import { freqLabel } from './recurring.js';
import { actions, sheets } from './registry.js';
import { loanName } from './rows.js';
import { closeSheet, drawSheet, form, openSheet, shell } from './sheet.js';
import { markLabels } from './tags.js';
import { catIcon, catNames, groupName, mlabel } from './ui.js';

const HOW = { add: '追加', edit: '変更', del: '削除', join: '統合' };
function changeGroups() {
  // 設定は最初に選んだときも「変更」と呼ぶ
  const all = S.changes().map((x) => (x.kind === 'setting' && x.how === 'add' ? { ...x, how: 'edit' } : x)),
    kindOf = (x) => (x.kind === 'tag' ? (x.now.group ? 'mark' : 'cat') : x.kind);
  const groups = [
    ['tx', '記録'],
    ['recurring', '繰り返し'],
    ['reminder', 'リマインド'],
    ['income', '収入'],
    ['asset', '資産・借金'],
    ['move', '資産・借金の動き'],
    ['cat', 'カテゴリ'],
    ['mark', '集計タグ'],
    ['setting', '設定'],
  ]
    .flatMap(([k, name]) =>
      Object.entries(HOW).map(([how, label]) => ({
        name: `${name}の${label}`,
        max: 30,
        list: all.filter((x) => x.how === how && kindOf(x) === k),
      })),
    )
    .filter((g) => g.list.length);
  groups
    .filter((g) => g.list[0].kind === 'tx')
    .forEach((g) => g.list.sort((a, b) => (a.now.date < b.now.date ? 1 : a.now.date > b.now.date ? -1 : 0)));
  return { groups, same: all.filter((x) => x.how === 'same').length };
}
// 見比べる項目。[項目名, 表示する文字] を同じ順で返す
const FACTS = {
  tx: (d) => {
    const t = S.describe(d);
    return [
      ['日付', d.date?.replace(/-/g, '/')],
      ['金額', yen(d.amount)],
      ['カテゴリ', catNames(t)],
      ['集計タグ', markLabels(S.groups())(t.marks).join('、')],
      ['お店', d.place],
      ['品目', d.item],
      ['メモ', d.memo],
      ['区分', d.refund ? splitName('lent') : d.flow ? '実支出に入れない' : '実支出'],
      ...(d.refund || d.flow ? [] : [['支払い状況', d.due ? '未払い' : '支払済']]),
      brokerFact(d),
      ['集計', d.excluded ? '含めない' : '含める'],
    ];
  },
  recurring: (d) => {
    const { 0: date, ...t } = FACTS.tx(d);
    return [...Object.values(t), ['頻度', freqLabel(d)], ['開始日', d.start], ['終了日', d.end], ['自動記録', d.active ? '有効' : '無効']];
  },
  reminder: (d) => {
    const { 0: date, 1: amount, ...t } = FACTS.tx(d);
    return [
      ['名前', d.name],
      ['毎月の日', d.day === 31 ? '末日' : `${d.day}日`],
      ...Object.values(t).slice(0, 4),
      ['いつから', d.start && mlabel(d.start)],
      ['知らせる', d.active ? '有効' : '無効'],
    ];
  },
  tag: (d) => [
    ['名前', d.name],
    ['アイコン', d.icon],
    ['場所', S.node(d.parent)?.name || groupName(d.parent)],
    ['並び順', String((d.order ?? 0) + 1)],
    ['入力画面', d.hidden ? '出さない' : '出す'],
    ['集計タグ', (d.marks || []).map(groupName).filter(Boolean).join('、')],
  ],
};
// 設定は、今の値だけを1行で書く。印（〜した印）は、知らせに答えたことを覚えておくもの
const SETTINGS = {
  yearType: (v) => `年の区切り: ${v === 'fiscal' ? '年度' : '暦年'}`,
  rate: (v) => `見込みの税率: ${v}%`,
  lentCash: (v) => `立替払い: ${v ? '自己負担' : '返金前提'}`,
  brokerOut: (v) => `証券会社との取引: ${v ? '含めない' : '含める'}`,
  giftOut: (v) => `仕送り: ${v ? '含めない' : '含める'}`,
  refundOnce: () => '出張の記録をまとめて「立替払い」にした印',
  refundFee: () => '参加費の記録をまとめて「立替払い」にした印',
  backKeep: () => '以前の「立替の戻り」を残すことにした印',
  csvCats: (v) => `CSVで入れるときに代わりに使うカテゴリ: ${Object.keys(v).length}件`,
  fuelOnce: () => 'ガソリンの記録を車とバイクに分け終えた印',
};
const LONG = {
  loanSeen: '借入を「奨学金 › 貸与型」に移した知らせを確認した印',
  loanKeep: '奨学金の返済と思われる支出を、支出のまま残すことにした印',
  slipKeep: '源泉徴収票との差として足した給与を残すことにした印',
};
function settingRow(key, v) {
  const row = (title, amount, cls = 't', sub = '') =>
    h`<div class="row"><span class="mid"><span class="${cls}">${title}</span>${sub}</span>${amount === undefined ? '' : h`<span class="amt num">${yen(amount)}</span>`}</div>`;
  if (key === 'start') return row('預金・現金のはじめの設定', v.cash);
  if (key.startsWith('slip-')) return row(`${key.slice(5)}年の源泉徴収票の額（今は使いません）`, v.pay);
  if (key.startsWith('trip-')) {
    const t = S.txs().find((x) => x.id === key.slice(5));
    return row(
      `出張の記録を「${v === 'lent' ? '立替払い' : '実支出のまま'}」に決めた印`,
      t?.amount,
      't wrap',
      t && h`<span class="s">${t.date.replace(/-/g, '/')}　${catNames(t)}</span>`,
    );
  }
  return LONG[key] ? row(LONG[key], undefined, 't wrap') : row((SETTINGS[key] || SETTINGS.yearType)(v));
}
function changeRow({ id, kind, how, now, was }) {
  if (ASSET_FACTS[kind]) {
    const f = ASSET_FACTS[kind],
      was0 = how === 'edit' && was ? f(was) : null;
    return h`<div class="row"><span class="mid"><span class="t">${changeTitle(kind, now)}</span><span class="s">${now.date?.replace(/-/g, '/')}</span>${was0 ? f(now).map(([k, v], i) => ((was0[i][1] || '') !== (v || '') ? h`<span class="diff"><b>${k}</b> <del>${was0[i][1] || 'なし'}</del> → <ins>${v || 'なし'}</ins></span>` : '')) : ''}</span>${now.amount !== undefined ? h`<span class="amt num">${yen(now.amount)}</span>` : ''}</div>`;
  }
  if (kind === 'setting') return settingRow(id.slice(8), now.value);
  if (now.skip)
    return h`<div class="row"><span class="mid"><span class="t">${S.reminders().find((r) => r.id === now.of)?.name || '削除したリマインド'}</span><span class="s">${mlabel(now.ym)}分を「なし」か「入力済み」にする印</span></span></div>`;
  const facts = FACTS[kind] || (() => []),
    old = how === 'edit' && was ? facts(was) : [];
  const lines = facts(now)
    .map(([k, v], i) =>
      old.length && (old[i][1] || '') !== (v || '')
        ? h`<span class="diff"><b>${k}</b> <del>${old[i][1] || 'なし'}</del> → <ins>${v || 'なし'}</ins></span>`
        : '',
    )
    .filter(Boolean);
  if (kind === 'tag' && old.length && colorOf(id, was.color) !== colorOf(id, now.color))
    lines.push(
      h`<span class="diff"><b>色</b> <i class="sw" style="--c:var(--c${colorOf(id, was.color)})"></i> → <i class="sw" style="--c:var(--c${colorOf(id, now.color)})"></i></span>`,
    );
  if (kind === 'tag') {
    const up = S.node(now.parent)?.name || groupName(now.parent);
    return h`<div class="row"><span class="mid"><span class="t">${now.group ? '#' : now.icon ? `${now.icon} ` : ''}${now.name}</span>${up && h`<span class="s">${now.group ? '#' : ''}${up}の中</span>`}${lines}</span></div>`;
  }
  const t = S.describe(now);
  return h`<div class="row">${catIcon(S.catMap().get(t.categoryId))}<span class="mid"><span class="t">${now.name || [now.place, now.item, now.memo].filter(Boolean).join('・') || catNames(t)}</span><span class="s">${kind === 'tx' ? now.date.replace(/-/g, '/') : kind === 'reminder' ? `毎月${now.day === 31 ? '末日' : `${now.day}日`}` : freqLabel(now)}　${catNames(t)}</span>${lines}</span>${kind === 'reminder' ? '' : h`<span class="amt num">${yen(now.amount)}</span>`}</div>`;
}
const brokerFact = (d) => ['証券会社との取引', typeof d.broker === 'boolean' ? (d.broker ? 'はい' : 'いいえ') : ''];
const partFacts = (d) => {
  const p = partsOf(d);
  return [
    ['カテゴリ（探す用）', p.tags.length ? catName(p.tags) : ''],
    ['お店', p.place],
    ['品目', p.item],
    ['メモ', p.memo],
  ];
};
const ASSET_FACTS = {
  income: (d) => [
    ['カテゴリ', catNames(S.describe(d))],
    ['支払元', d.payer],
    ['名目', d.about],
    ['総額の決め方', d.est ? '手取りから逆算' : d.given ? '総額を入力' : ''],
    ['金額', yen(d.amount)],
    ['日付', d.date?.replace(/-/g, '/')],
    ['区分', d.flow ? '実収入に入れない' : '実収入'],
    brokerFact(d),
    ['メモ', d.memo],
  ],
  asset: (d) => [
    ['名前', d.name],
    ['カテゴリ', d.type === 'debt' ? (d.loan ? loanName() : '奨学金以外') : ''],
    ['金額', d.type === 'stock' ? (d.opening ? yen(d.opening.book) : '') : yen(d.amount)],
    ['日付', d.date?.replace(/-/g, '/')],
    ['口座', ACCT[d.acct]],
    ['借入元', d.lender],
    ['毎月の返済', d.monthly ? `${dayName(d.day)}に${yen(d.monthly)}` : ''],
    ['戻る予定', d.due?.replace(/-/g, '/')],
    brokerFact(d),
    ...partFacts(d),
  ],
  move: (d) => [
    ['金額', yen(d.amount)],
    ['日付', d.date?.replace(/-/g, '/')],
    ['税金', d.tax ? yen(d.tax) : ''],
    ['株数', d.type === 'shares' ? `+${d.qty.toLocaleString()}` : ''],
    ['残り', d.left !== undefined ? yen(d.left) : ''],
    ...partFacts(d),
  ],
};
const changeTitle = (kind, d) =>
  kind === 'income'
    ? catNames(S.describe(d))
    : kind === 'asset'
      ? `${{ debt: '借金', deposit: formOf(d.form).name, stock: '株式' }[d.type]}: ${d.name}`
      : `${{ more: isMoreBond(d) ? formOf(asset(d.assetId).form).outName : '追加の借入', repay: '借金返済', pay: PAY, waive: '払わないことにした分', back: formOf(asset(d.assetId)?.form).backName, buy: '株式購入', sell: '株式売却', value: '時価', shares: d.why === 'split' ? '株式分割' : '移管', set: '実際の額に合わせた', refund: '立替が戻った' }[d.type]}${asset(d.assetId) ? `: ${asset(d.assetId).name}` : ''}`;

Object.assign(sheets, {
  // 保存していない変更の一覧。確かめてから保存に進む
  changes(f) {
    const count = f.groups.map((g) => `${g.name}${g.list.length.toLocaleString()}件`),
      all = f.groups.flatMap((g) => g.list);
    return shell(
      '保存していない変更',
      h`<p style="margin:10px 0 6px">${count.length ? count.join('、') : '前に保存した内容から変わったものはありません。'}</p>
      <p class="sub">${f.same ? `このほかに、変えたあとで元に戻したものが${f.same.toLocaleString()}件あります。` : ''}${all.some((x) => x.how === 'edit' && !x.was) ? '変わる前の内容が残っていない変更は、今の内容だけを表示します。' : ''}</p>
      ${f.groups.map((g, i) => h`<section class="chg"><h2>${g.name}<small>${g.list.length.toLocaleString()}件</small></h2><div class="rows">${g.list.slice(0, g.max).map(changeRow)}</div>${g.list.length > g.max ? h`<button class="btn sm" data-a="changes-more" data-i="${i}">さらに表示（残り${(g.list.length - g.max).toLocaleString()}件）</button>` : ''}</section>`)}`,
      h`<div class="sh-foot col"><p class="sub">${S.isMac ? 'すべての記録を1つのファイルに保存します。' : '「AirDrop」か「“ファイル”に保存」（保存先は「このiPhone内」）を選んでください。'}</p><button class="btn pri" data-a="changes-save">${S.isMac ? '保存する' : '書き出す'}</button></div>`,
      '',
    );
  },
});

Object.assign(actions, {
  changes: () => openSheet({ kind: 'changes', ...changeGroups() }),
  'changes-more': (d) => {
    form.groups[d.i].max += 200;
    drawSheet();
  },
  // 共有の画面を途中で閉じたときは、一覧に戻れるように開いたままにする
  'changes-save': async () => {
    await actions[S.isMac ? 'save-file' : 'send']();
    if (form?.kind === 'changes' && (S.isMac || !S.dirtyCount())) closeSheet();
  },
});
