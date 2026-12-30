// 設定
import * as L from './lib.js';
import * as S from './store.js';
import { h } from './html.js';
import { homeShow } from './basis.js';
import { actions, changed, views } from './registry.js';
import { render } from './screen.js';
import { choices, firstMonth, head, icon, toast, ui } from './ui.js';

const HOME_NOTE = {
  in: '今月の収入の合計と、収入のカテゴリごとの金額を表示します。',
  out: '今月の支出の合計と、支出のカテゴリごとの金額を表示します。',
  pl: '今月の収支と、カテゴリごとの金額を表示します。カテゴリは、ホームのボタンで収入と支出を切り替えられます。',
};

Object.assign(views, {
  settings() {
    const item = (href, ic, t, s) =>
      h`<a class="row" href="#/${href}"><span class="ico svg">${icon(ic)}</span><span class="mid"><span class="t">${t}</span><span class="s">${s}</span></span></a>`;
    return h`${head('設定')}<section class="card"><div class="rows">
      ${item('recurring', 'repeat', '繰り返し', '家賃などの自動記録と、毎月の入力のリマインド')}${item('categories', 'tag', 'カテゴリ', '支出と収入の、大・中・小カテゴリの編集')}${item('marks', 'tag', '集計タグ', 'カテゴリとは別に、横断して集計する')}</div></section>
      <section class="card"><div class="rows"><label class="row"><span class="ico svg">${icon('cal')}</span><span class="mid"><span class="t">年の区切り</span><span class="s">分析の年の範囲</span></span><select class="inp" style="width:auto" data-i="yearType">${[
        ['calendar', '暦年（1月〜12月）'],
        ['fiscal', '年度（4月〜翌3月）'],
      ].map(
        ([v, l]) => h`<option value="${v}" ${(firstMonth() === 4) === (v === 'fiscal') && 'selected'}>${l}</option>`,
      )}</select></label></div></section>
      <section class="card"><h2>ホームの表示</h2><p class="sub" style="margin:6px 0 12px">ホームに、今月の何を表示するかを選びます。</p><div class="seg" role="group" aria-label="ホームの表示" style="margin-bottom:10px">${choices(
        'home-show',
        [
          ['in', '収入'],
          ['out', '支出'],
          ['pl', '収支'],
        ],
        homeShow(),
      )}</div><p class="sub">${HOME_NOTE[homeShow()]}</p></section>
      <section class="card"><h2>立替払い</h2><p class="sub" style="margin:6px 0 12px">会社などからあとで戻る支出を、どう計算するかを選びます。</p><div class="seg" role="group" aria-label="立替払い" style="margin-bottom:10px">${choices(
        'lent-cash',
        [
          ['', '返金前提'],
          ['1', '自己負担'],
        ],
        S.setting('lentCash') === true ? '1' : '',
      )}</div><p class="sub">${S.setting('lentCash') === true ? '自分で払った支出として、実支出に数えます。預金・現金と純資産も減ります。' : '戻ってくるお金なので、支出がなかったものとして計算します。預金・現金と純資産も減りません。'}記録は変わらないので、いつでも切り替えられます。</p></section>
      <section class="card"><h2>${S.giftNode()?.name || '仕送り'}を含める</h2><p class="sub" style="margin:6px 0 12px">仕送りを、収入と収支だけでなく、預金・現金と純資産にも含めるかどうかを選びます。</p><div class="seg" role="group" aria-label="仕送りを含める" style="margin-bottom:10px">${choices(
        'gift-out',
        [
          ['', '含める'],
          ['1', '含めない'],
        ],
        S.giftOut() ? '1' : '',
      )}</div><p class="sub">${S.giftOut() ? '仕送りは、最初からなかったものとして計算します。預金・現金と純資産は、これまでの仕送りの合計だけ少なくなります。記録は消えず、「含める」に戻すと元の額に戻ります。' : 'ほかの収入と同じように数えます。'}</p></section>
      <section class="card"><h2>証券会社との取引を含める</h2><p class="sub" style="margin:6px 0 12px">株式や投資信託の売買、時価、配当などを、収支と資産に含めるかどうかを選びます。</p><div class="seg" role="group" aria-label="証券会社との取引を含める" style="margin-bottom:10px">${choices(
        'broker-out',
        [
          ['', '含める'],
          ['1', '含めない'],
        ],
        S.brokerOut() ? '1' : '',
      )}</div><p class="sub">${S.brokerOut() ? '証券会社との取引は、最初からなかったものとして計算します。記録は「履歴」に残り、「含める」に戻すと元の額に戻ります。' : 'ほかの記録と同じように数えます。'}株式、投資信託、配当は、はじめから証券会社との取引として扱います。債券、利息、税金は、記録ごとに選べます。</p></section>
      <section class="card"><div class="rows">${item('csv', 'flow', 'CSVで入れる', '収入、支出、資産、未払いをまとめて')}${item('tidy', 'tag', 'Claudeで過去の記録を整理', 'お店と品目の一覧をコピーし、整理案を読み込みます')}</div></section>
      <section class="card"><div class="rows">${item('transfer', 'swap', '保存と受け渡し', `ファイルへの保存・読み込みと、${S.isMac ? 'iPhone' : 'Mac'}との受け渡し`)}</div></section>`;
  },
});

Object.assign(actions, {
  'broker-out': async (d) => {
    await S.setSetting('brokerOut', !!d.v);
    render(true);
  },
  'gift-out': async (d) => {
    await S.setSetting('giftOut', !!d.v);
    render(true);
  },
  'home-show': async (d) => {
    await S.setSetting('home', d.v);
    render(true);
  },
  'lent-cash': async (d) => {
    await S.setSetting('lentCash', !!d.v);
    render(true);
  },
});

Object.assign(changed, {
  yearType: async (el) => {
    await S.setSetting('yearType', el.value);
    ui.year = L.yearOf(ui.period, firstMonth());
    render(true);
    toast(`年の区切りを「${firstMonth() === 1 ? '暦年' : '年度'}」にしました`);
  },
});
