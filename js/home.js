// ホームと「お知らせ」
import * as L from './lib.js';
import * as M from './money.js';
import * as S from './store.js';
import { catDonut, legendRows } from './analysis.js';
import { balances, itemOf, openItems } from './assets.js';
import { hero, result, unpaidNote } from './balance.js';
import { cashView, earnings, flows, groupSum, homeShow, inName, outName, seenAssets, seenIncomes, spent, unseen, viewSeg } from './basis.js';
import { h } from './html.js';
import { signed, sum, today, yen } from './lib.js';
import { fuelNotice, isOldSet, loanNotices, slipPays, tripNotice } from './once.js';
import { actions, views } from './registry.js';
import { anyRow, byDay, entries, inOut, mix } from './rows.js';
import { entryId } from './schedule.js';
import { render, toastUndo } from './screen.js';
import { openSheet } from './sheet.js';
import { blankTx } from './spend.js';
import { EXPORT_NOTE, FREQ, exportDue } from './transfer.js';
import { catIcon, curPeriod, fulldate, head, mlabel, nbtn, notice, seg, ui } from './ui.js';

// 新しい順に8件。最後の日は、途中で切らずにその日の分をすべて出す
function latest(end) {
  const upTo = (l) => l.filter((t) => t.date <= end),
    txs = upTo(S.txs()).filter((t) => !unseen(t)),
    es = upTo(entries()).filter((e) => !unseen(e)),
    from = mix(txs.slice(0, 8), es.slice(0, 8)).slice(0, 8).at(-1)?.date;
  return from
    ? mix(
        txs.filter((t) => t.date >= from),
        es.filter((t) => t.date >= from),
      )
    : [];
}
// まだ入力していない毎月の支出。入力するか「なし」にするまで残す
function pendingNotices() {
  const list = S.pending(),
    tx = list.length ? S.txs() : [];
  return list.map((r) => {
    const last = tx.find((t) => t.id.startsWith(entryId(r.id, ''))),
      near = tx.find(
        (t) =>
          t.date.startsWith(r.ym) &&
          t.categoryId === r.categoryId &&
          t.genreId === r.genreId &&
          t.subId === r.subId &&
          (!r.place || t.place === r.place) &&
          (!r.item || t.item === r.item) &&
          !/^(rem|rec)-/.test(t.id),
      );
    return h`<div class="row notice">${catIcon(S.catMap().get(r.categoryId))}<span class="mid"><span class="t">${r.name}</span><span class="s">${r.ym.slice(0, 4) === today().slice(0, 4) ? '' : `${r.ym.slice(0, 4)}年`}${Number(r.ym.slice(5))}月分（${Number(r.date.slice(8))}日）${last ? `　前回 ${yen(last.amount)}` : ''}</span>${near && h`<span class="s near">似た記録があります: ${Number(near.date.slice(5, 7))}月${Number(near.date.slice(8))}日 ${yen(near.amount)}</span>`}</span><span class="acts"><button class="btn sm" data-a="rem-skip" data-id="${r.id}" data-ym="${r.ym}" aria-label="${r.name}の${Number(r.ym.slice(5))}月分を${near ? '入力済みにする' : 'なしにする'}">${near ? '入力済み' : 'なし'}</button><button class="btn sm pri" data-a="rem-fill" data-id="${r.id}" data-ym="${r.ym}">入力</button></span></div>`;
  });
}
// ホームの「お知らせ」。入力や確認を促すものは、すべてここに並べる
export function notices() {
  const other = S.isMac ? 'iPhone' : 'Mac',
    monthly = pendingNotices();
  const list = [
    exportDue() && notice('📤', `${FREQ[S.freq()]}の書き出しの時期です`, EXPORT_NOTE, nbtn('書き出す', 'send', 'pri')),
    ...monthly,
    ...assetNotices(notice, nbtn),
    isOldSet() &&
      notice(
        '🏷️',
        'カテゴリが以前の構成です',
        `${other}が新しい構成になっていれば、${other}の家計簿で作ったファイルを読み込むと、この${S.isMac ? 'Mac' : 'iPhone'}もカテゴリと記録がそろいます。`,
        nbtn('読み込む画面へ', 'go', 'pri', h`data-v="transfer"`),
      ),
    tripNotice(),
    fuelNotice(),
  ].filter(Boolean);
  return h`<section id="notices" class="card ${list.length ? 'due' : 'calm'}"><header><h2>お知らせ${list.length ? h`<b class="count num">${list.length}</b>` : ''}</h2>${monthly.length ? h`<a href="#/recurring">毎月の項目を編集</a>` : ''}</header>${list.length ? h`<div class="rows">${list}</div>` : h`<p class="sub">今はありません。</p>`}</section>`;
}
// ホームの「お知らせ」に出すもの。時価の入力と、戻る予定の日が来た預け先
const arrived = () => openItems('deposit').filter((a) => !a.hide && a.due && a.due <= today());
export const waiting = () => !!(S.valuesDue() || arrived().length);
function assetNotices(notice, btn) {
  const d = S.valuesDue(),
    olds = S.moves().filter((m) => m.type === 'refund'),
    slips = slipPays();
  return [
    d &&
      notice(
        '📈',
        `株式・投資信託の${d.year}年末の時価を入れる`,
        `${d.year}年12月31日の時価を入れると、${d.year}年の損益にさかのぼって入れます。`,
        btn('入力', 'values', 'pri', h`data-due="1"`),
      ),
    ...loanNotices(notice, btn),
    ...arrived().map((a) =>
      notice(
        '🏦',
        `${a.name}が戻る予定の日になりました`,
        `${fulldate(a.due)}・${yen(itemOf(a.id).left)}。戻ってきた額を記録します。`,
        btn('入力', 'mv', 'pri', h`data-v="back" data-id="${a.id}"`),
      ),
    ),
    olds.length &&
      !S.setting('backKeep') &&
      notice(
        '🏢',
        `以前に入れた「立替の戻り」が${olds.length}件あります`,
        `合計 ${yen(sum(olds.map((m) => m.amount)))}。立替の戻りは記録しないことにしたので、収支や預金・現金に数えていません。`,
        h`${btn('残す', 'back-keep')}${btn('削除', 'back-drop', 'pri')}`,
      ),
    slips.length &&
      !S.setting('slipKeep') &&
      notice(
        '🧾',
        `源泉徴収票との差として足した給与が${slips.length}件あります`,
        `${slips.map((t) => `${t.date.slice(0, 4)}年 ${yen(t.amount)}`).join('、')}。照らし合わせる機能はなくしましたが、足した記録は残っています。通帳や明細から同じ年の給与を入れたときは、二重にならないか確かめてください。`,
        h`${btn('残す', 'slip-keep')}${btn('削除', 'slip-drop')}`,
      ),
  ].filter(Boolean);
}
function worthCard() {
  if (!seenIncomes().length && !seenAssets().length && S.moves().every((m) => m.hide)) return ''; // 支出しかないうちは、大きなマイナスになるだけなので出さない
  const s = balances(),
    prev = S.money(L.addDays(`${today().slice(0, 7)}-01`, -1));
  if ((ui.basis || 'cash') === 'cash')
    return h`<section class="card hero"><header><p class="sub">預金・現金（今日）</p><button class="link" data-a="home-go" data-v="assets">資産</button></header><p class="big num">${yen(s.cash)}</p>${prev.started ? h`<p class="sub">先月末より ${signed(s.cash - prev.cash)}</p>` : ''}</section>`;
  return h`<section class="card hero"><header><p class="sub">純資産（今日）</p><button class="link" data-a="home-go" data-v="assets">資産</button></header><p class="big num">${yen(s.net)}</p>${prev.started ? h`<p class="sub">先月末より ${signed(s.net - prev.net)}</p>` : ''}<div class="two"><div class="asset"><span class="k">資産</span><b class="num">${yen(s.assets)}</b></div><div class="debt"><span class="k">負債</span><b class="num">${yen(s.debt)}</b></div></div></section>`;
}
// 次の返済と、満期などで戻る予定
function planCard() {
  const list = [
    ...openItems('debt').map((a) => {
      const p = M.nextPayment(a, itemOf(a.id).left, today());
      return (
        p && {
          date: p.date,
          h: h`<button class="row" data-a="debt" data-id="${a.id}"><span class="mid"><span class="t">${a.name}の返済</span><span class="s">${fulldate(p.date)}・自動で記録</span></span><span class="amt num">${yen(p.amount)}</span></button>`,
        }
      );
    }),
    ...openItems('deposit')
      .filter((a) => !a.hide && a.due > today())
      .map((a) => ({
        date: a.due,
        h: h`<button class="row" data-a="asset-edit" data-id="${a.id}"><span class="mid"><span class="t">${a.name}</span><span class="s">${fulldate(a.due)}に戻る予定</span></span><span class="amt num">${yen(itemOf(a.id).left)}</span></button>`,
      })),
  ]
    .filter(Boolean)
    .sort((a, b) => (a.date < b.date ? -1 : 1))
    .slice(0, 4);
  return list.length
    ? h`<section class="card"><header><h2>これからの予定</h2></header><div class="rows">${list.map((p) => p.h)}</div></section>`
    : '';
}

// 今月の収入か支出の、カテゴリごとの円グラフと金額。tabs は、収支のときに収入と支出を切り替えるボタン
function catCard(side, month, tx, tabs) {
  const name = side === 'in' ? inName() : outName(),
    cats = groupSum(tx, (t) => t.categoryId);
  return h`<section class="card"><header><h2>${month}の${name}</h2><button class="link" data-a="an-cat" data-side="${side}" data-id="" aria-label="${name}の分析">分析</button></header>${tabs}${cats.length ? h`${catDonut(cats, name, spent(tx))}<div class="legend-rows">${legendRows(cats, side)}</div>` : h`<p class="sub">今月の${name}はまだありません。</p>`}</section>`;
}
const WORD = { in: '収入', out: '支出', pl: '収支' };
// 収入か支出だけを表示するときの、今月の合計。すぐ下の円グラフと同じ額にする
const sumCard = (name, tx, note) =>
  h`<section class="card hero"><p class="sub">${name}</p><p class="big num">${yen(spent(tx))}</p>${note}</section>`;

Object.assign(views, {
  home() {
    // ホームはいつも今月を表示する。月を選ぶのは履歴と分析
    const now = curPeriod(),
      range = L.periodRange(now),
      recent = latest(range.end),
      show = homeShow(),
      month = `${Number(now.slice(5))}月`,
      side = show === 'pl' ? ui.homeSide : show,
      tx = side === 'in' ? L.inRange(earnings(), range) : flows(L.inRange(S.txs(), range), range);
    const top =
      show === 'pl'
        ? hero(mlabel(now), result(range), range)
        : sumCard(
            `${mlabel(now)}の${cashView() ? '現金' : '実'}${WORD[show]}`,
            tx,
            side === 'out' && cashView() && unpaidNote(result(range)),
          );
    const tabs =
      show === 'pl' &&
      seg('homeSide', side, [
        ['in', '収入'],
        ['out', '支出'],
      ]);
    return h`${head('ホーム')}${notices()}${viewSeg(WORD[show])}<div class="grid2"><div>
      ${top}
      ${catCard(side, month, tx, tabs)}
      </div><div>${planCard()}
      <section class="card"><header><h2>最近の記録</h2><button class="link" data-a="home-go" data-v="history">履歴</button></header>${recent.length ? h`${byDay(recent).map(([d, ts]) => h`<div class="day in"><span>${fulldate(d)}</span><span class="sub num">${inOut(ts)}</span></div><div class="rows">${ts.map((t) => anyRow(t))}</div>`)}` : h`<div class="empty"><p>まだ記録がありません。</p><p style="margin-top:12px"><button class="btn pri" data-a="add">最初の記録を入力する</button></p></div>`}</section>
      ${worthCard()}</div></div>`;
  },
});

Object.assign(actions, {
  'rem-fill': (d) => {
    const r = S.pending().find((x) => x.id === d.id && x.ym === d.ym);
    if (r)
      openSheet(
        blankTx({
          newId: entryId(r.id, r.ym),
          title: `${r.name}（${Number(r.ym.slice(5))}月分）`,
          date: r.date,
          categoryId: r.categoryId,
          genreId: r.genreId,
          subId: r.subId,
          own: r.own,
          off: r.off,
          place: r.place || '',
          item: r.item || '',
        }),
      );
  },
  'rem-skip': async (d) => {
    const r = S.reminders().find((x) => x.id === d.id),
      undo = await S.skipReminder(d.id, d.ym);
    render(true);
    toastUndo(`${r.name}の${Number(d.ym.slice(5))}月分を消しました`, undo);
  },
});
