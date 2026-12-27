import * as L from './lib.js';
import * as S from './store.js';
import { h, raw } from './html.js';
import { donut, columns, line } from './charts.js';

const $ = (s, r = document) => r.querySelector(s);
const main = $('#main'), nav = $('#nav'), sheet = $('#sheet');
const touch = matchMedia('(pointer:coarse)').matches;
const { yen, today } = L;
const startDay = () => S.setting('startDay', 1);
const curPeriod = () => L.periodOf(today(), startDay());
const ui = {
  period: null, year: null, hist: 'list', q: '', cat: '', acc: '', day: null,
  an: 'cat', span: 'month', anType: 'payment', anCat: null, by: 'place', limit: 300,
};

// ---------- アイコン ----------
const P = {
  home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z', list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01', plus: 'M12 5v14M5 12h14',
  chart: 'M5 20V11M12 20V4M19 20v-6', gear: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 5v4M8 15v4', wallet: 'M4 7h15v12H4zM4 7l11-3v3M15 13h4',
  budget: 'M12 3a9 9 0 1 0 9 9h-9z', left: 'M15 5l-7 7 7 7', right: 'M9 5l7 7-7 7', swap: 'M5 9h13l-4-4M19 15H6l4 4', repeat: 'M4 11a7 7 0 0 1 12-4l3 3M19 5v5h-5M20 13a7 7 0 0 1-12 4l-3-3M5 19v-5h5',
  adjust: 'M5 9h14M5 15h14', tag: 'M4 4h8l8 8-8 8-8-8zM8 8h.01', phone: 'M7 3h10v18H7zM11 18h2', file: 'M6 3h8l4 4v14H6zM9 12h6M9 16h6', save: 'M4 12a8 8 0 1 0 3-6.2L4 8M4 3v5h5', cal: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
};
const icon = (n) => h`<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${P[n]}"/></svg>`;
const color = (c) => `var(--c${c?.color ?? 0})`;
const catIcon = (c) => h`<span class="ico" style="--c:${color(c)}">${c?.icon || '❔'}</span>`;

// ---------- 共通 ----------
let toastT;
function toast(msg, action) {
  const t = $('#toast');
  t.innerHTML = h`<span>${msg}</span>${action && h`<button data-a="toast-act">${action.label}</button>`}`;
  toast.fn = action?.fn;
  // 開いている入力画面より手前に出す
  if (t.showPopover) { if (t.matches(':popover-open')) t.hidePopover(); t.showPopover(); }
  t.classList.add('on');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), action ? 6000 : 3000);
}
const mlabel = (ym) => { const [y, m] = ym.split('-'); return `${y}年${Number(m)}月`; };
const dlabel = (d) => `${Number(d.slice(5, 7))}月${Number(d.slice(8))}日（${'日月火水木金土'[L.weekday(d)]}）`;
const when = (ms) => (ms ? new Date(ms).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'まだありません');
const head = (title, back) => h`<div class="head"><div class="left">${back && h`<a class="back" href="#/${back}" aria-label="戻る">${icon('left')}</a>`}<h1>${title}</h1></div>${syncPill()}</div>${banner()}`;
function banner() {
  const first = !S.txs().length, days = S.isMac ? S.unsavedDays() : 0;
  return h`<div id="banner">${!S.installed && !S.isMac ? h`<p class="note warn"><b>先にホーム画面へ追加してください。</b>共有ボタンから「ホーム画面に追加」を選び、そのアイコンから開いて記録を始めます。Safariで付けた記録は、アイコンの画面には出ません。</p>` : ''}${!S.installed && S.isMac && first ? h`<p class="note"><b>記録を始める前に、Dockへ追加することをおすすめします。</b>Safariのメニューバーの「ファイル」→「Dockに追加」で追加できます。Safariで付けた記録とDockで付けた記録は別々になるので、どちらか一方で使ってください。</p>` : ''}${S.isMac && first && !S.savedAt() ? h`<p class="note">以前の記録がある場合は、<a href="#/transfer">保存したファイルを読み込む</a>と元に戻ります。</p>` : ''}${days >= 3 ? h`<p class="note warn"><b>${days}日間、ファイルに保存していない変更があります。</b>右上の「保存する」を押してください。長く開かないと、ブラウザの中の記録が消えることがあります。</p>` : ''}${!S.isMac && ui.autoAsk && S.autoCount() ? h`<div class="note ask"><span><b>前回までの記録${S.autoCount()}件を、まだ書き出していません。</b>「“ファイル”に保存」か「AirDrop」を選ぶと、控えを残せます。</span><button class="btn pri sm" data-a="auto-share">書き出す</button></div>` : ''}</div>`;
}
function syncPill() {
  const n = S.dirtyCount();
  if (!S.isMac) return h`<button class="sync ${n ? 'pending' : ''}" data-a="go" data-v="transfer">${n ? `Macに未送信 ${n}件` : 'Macに送信済み'}</button>`;
  return n ? h`<button class="sync save" data-a="save-file">保存する（未保存 ${n}件）</button>` : h`<button class="sync" data-a="go" data-v="transfer">${S.savedAt() ? '保存済み' : '未保存なし'}</button>`;
}
function periodNav() {
  const r = L.periodRange(ui.period, startDay());
  const sub = startDay() > 1 && `${L.isDate(r.start) ? r.start.slice(5).replace('-', '/') : ''}〜${r.end.slice(5).replace('-', '/')}`;
  return h`<div class="period"><button data-a="period" data-n="-1" aria-label="前の月">${icon('left')}</button><div class="lab">${mlabel(ui.period)}${sub && h`<small>${sub}</small>`}</div><button data-a="period" data-n="1" aria-label="次の月">${icon('right')}</button></div>`;
}
const yearNav = () => h`<div class="period"><button data-a="year" data-n="-1" aria-label="前の年">${icon('left')}</button><div class="lab">${ui.year}年</div><button data-a="year" data-n="1" aria-label="次の年">${icon('right')}</button></div>`;
const seg = (key, cur, opts) => h`<div class="seg" role="group">${opts.map(([v, l]) => h`<button data-a="set" data-k="${key}" data-v="${v}" aria-pressed="${String(cur === v)}">${l}</button>`)}</div>`;
const accName = (id) => S.accMap().get(id)?.name;

function txRow(t) {
  const c = S.catMap().get(t.categoryId), g = c?.genres?.find((x) => x.id === t.genreId);
  const title = { transfer: '振替', adjust: '残高調整' }[t.type] || c?.name || '未分類';
  const flow = t.type === 'transfer' ? `${accName(t.fromAccountId) || '口座なし'} → ${accName(t.toAccountId) || '口座なし'}` : accName(t.type === 'payment' ? t.fromAccountId : t.toAccountId);
  const ico = t.type === 'transfer' || t.type === 'adjust' ? h`<span class="ico svg">${icon(t.type === 'transfer' ? 'swap' : 'adjust')}</span>` : catIcon(c);
  const amt = t.type === 'income' ? `+${yen(t.amount)}` : t.type === 'adjust' && t.amount > 0 ? `+${yen(t.amount)}` : yen(t.amount);
  return h`<button class="row ${t.excluded ? 'dim' : ''}" data-a="edit" data-id="${t.id}">${ico}<span class="mid"><span class="t">${title}${g && ` › ${g.name}`}</span><span class="s">${[t.place, t.item, t.memo].filter(Boolean).join('・')}</span></span><span class="amt num ${t.type === 'income' ? 'income' : ''}">${amt}<small>${t.excluded ? '集計外' : flow}</small></span></button>`;
}
function txGroups(list) {
  const days = new Map();
  for (const t of list) { if (!days.has(t.date)) days.set(t.date, []); days.get(t.date).push(t); }
  return [...days].map(([d, ts]) => {
    const s = L.totals(ts);
    return h`<div class="day"><span>${d.slice(0, 4) !== today().slice(0, 4) && `${d.slice(0, 4)}年`}${dlabel(d)}</span><span class="sub num">${s.income ? `収入 ${yen(s.income)}　` : ''}${s.payment ? `支出 ${yen(s.payment)}` : ''}</span></div><div class="card"><div class="rows">${ts.map(txRow)}</div></div>`;
  });
}

// ---------- 画面 ----------
const views = {
  home() {
    const range = L.periodRange(ui.period, startDay()), tx = L.inRange(S.txs(), range), s = L.totals(tx);
    const bt = [...S.budgets()].filter(([id]) => S.catMap().has(id)).reduce((a, [, v]) => a + v, 0);
    const budgeted = tx.filter((t) => S.budgets().get(t.categoryId)), used = L.totals(budgeted).payment;
    const isCur = ui.period === curPeriod(), left = L.daysBetween(today(), range.end) + 1;
    const cats = L.groupSum(tx, 'payment', (t) => t.categoryId);
    const accs = S.accounts().filter((a) => !a.hidden);
    return h`${head('ホーム')}${periodNav()}<div class="grid2"><div>
      <section class="card hero"><p class="sub">支出</p><p class="big num">${yen(s.payment)}</p>
        <div class="pair"><div><span class="sub">収入</span><b class="num">${yen(s.income)}</b></div><div><span class="sub">収支</span><b class="num ${s.net < 0 ? 'neg' : ''}">${s.net > 0 ? '+' : ''}${yen(s.net)}</b></div></div></section>
      <section class="card"><header><h2>予算</h2><a href="#/budget">${bt ? '詳しく見る' : '予算を決める'}</a></header>
        ${bt ? h`<div class="bt"><span>${used > bt ? '予算を超えています' : 'あと使えるお金'}</span><b class="num ${used > bt ? 'neg' : ''}">${yen(bt - used)}</b></div>${meter(used, bt)}
          <p class="sub num">${yen(used)} / ${yen(bt)}${isCur && used < bt ? `　残り${left}日・1日あたり ${yen(Math.floor((bt - used) / left))}` : ''}</p>` : h`<p class="sub">カテゴリごとに月の予算を決めると、残りの金額がここに出ます。</p>`}</section>
      <section class="card"><header><h2>口座</h2><a href="#/accounts">すべて見る</a></header><div class="rows">${accs.map((a) => accRow(a))}</div></section>
      </div><div>
      <section class="card"><header><h2>支出の内訳</h2><a href="#/analysis">分析</a></header>${cats.length ? h`<div class="rows">${cats.slice(0, 5).map((g) => catBar(g, s.payment))}</div>` : h`<p class="sub">この月の支出はまだありません。</p>`}</section>
      <section class="card"><header><h2>最近の記録</h2><a href="#/history">履歴</a></header>${tx.length ? h`<div class="rows">${tx.slice(0, 6).map(txRow)}</div>` : h`<div class="empty"><p>まだ記録がありません。</p><p style="margin-top:12px"><button class="btn pri" data-a="add">最初の記録を入力する</button></p></div>`}</section>
      </div></div>`;
  },
  history() {
    const cats = S.categories(), opt = (v, l, cur) => h`<option value="${v}" ${v === cur && 'selected'}>${l}</option>`;
    return h`${head('履歴')}${seg('hist', ui.hist, [['list', 'リスト'], ['cal', 'カレンダー']])}
      <div class="filters"><div class="search"><input type="search" data-i="q" value="${ui.q}" placeholder="お店・品目・メモ・金額で全期間を検索" aria-label="検索"></div>
      <select data-i="cat" aria-label="カテゴリで絞り込む">${opt('', 'すべてのカテゴリ', ui.cat)}<optgroup label="支出">${cats.filter((c) => c.type === 'payment').map((c) => opt(c.id, c.name, ui.cat))}</optgroup><optgroup label="収入">${cats.filter((c) => c.type === 'income').map((c) => opt(c.id, c.name, ui.cat))}</optgroup></select>
      <select data-i="acc" aria-label="口座で絞り込む">${opt('', 'すべての口座', ui.acc)}${S.accounts().map((a) => opt(a.id, a.name, ui.acc))}</select></div>
      <div id="hist">${histBody()}</div>`;
  },
  analysis() {
    const tabs = seg('an', ui.an, [['cat', 'カテゴリ'], ['trend', '推移'], ['year', '年間表'], ['by', 'お店・口座'], ['asset', '資産']]);
    return h`${head('分析')}${tabs}${analysis[ui.an]()}`;
  },
  accounts() {
    const accs = S.accounts(), vis = accs.filter((a) => !a.hidden), hid = accs.filter((a) => a.hidden);
    const total = accs.reduce((s, a) => s + L.balance(a, S.txs(), today()), 0);
    return h`${head('口座', 'settings')}<section class="card hero"><p class="sub">残高の合計（今日時点）</p><p class="big num ${total < 0 ? 'neg' : ''}">${yen(total)}</p></section>
      <section class="card"><div class="rows">${vis.map((a) => accRow(a))}</div></section>${hid.length ? h`<h2 class="sub">非表示の口座</h2><section class="card"><div class="rows">${hid.map((a) => accRow(a))}</div></section>` : ''}
      <button class="btn" data-a="acc-new">${icon('plus')}口座を追加</button>`;
  },
  budget() {
    const tx = L.inRange(S.txs(), L.periodRange(ui.period, startDay())), sums = new Map(L.groupSum(tx, 'payment', (t) => t.categoryId).map((g) => [g.key, g.sum]));
    const cats = S.categories().filter((c) => c.type === 'payment' && !c.hidden), total = cats.reduce((s, c) => s + (S.budgets().get(c.id) || 0), 0);
    return h`${head('予算', 'settings')}${periodNav()}<p class="note">1か月の予算をカテゴリごとに入力してください。毎月同じ予算が使われます。合計は <b class="num">${yen(total)}</b> です。</p>
      <section class="card"><div class="rows">${cats.map((c) => { const b = S.budgets().get(c.id) || 0, u = sums.get(c.id) || 0; return h`<label class="row">${catIcon(c)}<span class="mid"><span class="t">${c.name}</span><span class="s num">使った金額 ${yen(u)}${b ? `` : ''}</span>${b ? h`<span class="s num">${u > b ? '超過' : '残り'} ${yen(Math.abs(b - u))}</span>` : ''}${b ? meter(u, b) : ''}</span><input class="inp num" style="width:116px;text-align:right" inputmode="numeric" data-i="budget" data-id="${c.id}" value="${b || ''}" placeholder="なし" aria-label="${c.name}の予算"></label>`; })}</div></section>`;
  },
  recurring() {
    const rs = S.recurring();
    return h`${head('繰り返し', 'settings')}<p class="note">家賃や定額サービスなどを登録すると、その日が来たときに自動で記録されます。</p>
      ${rs.length ? h`<section class="card"><div class="rows">${rs.map((r) => { const c = S.catMap().get(r.categoryId); return h`<button class="row ${r.active ? '' : 'dim'}" data-a="rec-edit" data-id="${r.id}">${r.type === 'transfer' ? h`<span class="ico svg">${icon('swap')}</span>` : catIcon(c)}<span class="mid"><span class="t">${r.item || r.place || c?.name || '振替'}</span><span class="s">${freqLabel(r)}${r.active ? '' : '（停止中）'}</span></span><span class="amt num">${yen(r.amount)}</span></button>`; })}</div></section>` : ''}
      <button class="btn" data-a="rec-new">${icon('plus')}繰り返しを追加</button>`;
  },
  categories() {
    return h`${head('カテゴリ', 'settings')}<div class="grid2">${[['payment', '支出'], ['income', '収入']].map(([t, l]) => h`<div><section class="card"><header><h2>${l}</h2><button class="btn sm" data-a="cat-new" data-t="${t}">追加</button></header><div class="rows">${S.categories().filter((c) => c.type === t).map((c) => h`<button class="row ${c.hidden ? 'dim' : ''}" data-a="cat-edit" data-id="${c.id}">${catIcon(c)}<span class="mid"><span class="t">${c.name}${c.hidden ? '（非表示）' : ''}</span><span class="s">${(c.genres || []).map((g) => g.name).join('・')}</span></span></button>`)}</div></section></div>`)}</div>`;
  },
  settings() {
    const item = (href, ic, t, s) => h`<a class="row" href="#/${href}"><span class="ico svg">${icon(ic)}</span><span class="mid"><span class="t">${t}</span><span class="s">${s}</span></span></a>`;
    return h`${head('設定')}<section class="card"><div class="rows">
      ${item('accounts', 'wallet', '口座', '残高の確認・追加・残高合わせ')}${item('budget', 'budget', '予算', 'カテゴリごとの月の予算')}${item('recurring', 'repeat', '繰り返し', '家賃や定額サービスの自動記録')}${item('categories', 'tag', 'カテゴリ', '名前・アイコン・内訳の編集')}</div></section>
      <section class="card"><div class="rows"><label class="row"><span class="ico svg">${icon('cal')}</span><span class="mid"><span class="t">月の開始日</span><span class="s">給料日に合わせて集計できます</span></span><select class="inp" style="width:92px" data-i="startDay">${Array.from({ length: 28 }, (_, i) => h`<option value="${i + 1}" ${startDay() === i + 1 && 'selected'}>${i + 1}日</option>`)}</select></label></div></section>
      <section class="card"><div class="rows">${item('csv', 'file', 'CSVの読み込み・書き出し', 'Zaimからの移行にも使えます')}${item('transfer', 'swap', S.isMac ? '保存と受け渡し' : 'Macと受け渡し', S.isMac ? 'ファイルへの保存・読み込みと、iPhoneとの受け渡し' : 'AirDropで記録をそろえます')}</div></section>`;
  },
  csv() {
    const batches = new Map();
    for (const t of S.txs()) if (t.importId) batches.set(t.importId, (batches.get(t.importId) || 0) + 1);
    return h`${head('CSV', 'settings')}<section class="card"><h2>読み込む</h2><p class="sub" style="margin:6px 0 12px">Zaimのファイル出力、またはこのアプリで書き出したCSVを選んでください。足りないカテゴリと口座は自動で追加します。同じ行は二重に取り込みません。</p><label class="btn pri">ファイルを選ぶ<input type="file" accept=".csv,text/csv,text/plain" data-i="csv" hidden></label></section>
      ${batches.size ? h`<section class="card"><h2>読み込みの取り消し</h2><div class="rows" style="margin-top:8px">${[...batches].map(([id, n]) => h`<div class="row"><span class="mid">${n}件の読み込み</span><button class="btn sm danger" data-a="undo-import" data-id="${id}">取り消す</button></div>`)}</div></section>` : ''}
      <section class="card"><h2>書き出す</h2><p class="sub" style="margin:6px 0 12px">すべての記録（${S.txs().length}件）をCSVにします。ExcelやNumbersで開けます。</p><button class="btn" data-a="export">CSVを書き出す</button></section>`;
  },
  transfer() {
    const n = S.dirtyCount(), sub = (t) => h`<p class="sub" style="margin:6px 0 12px">${t}</p>`;
    const pick = (i) => h`<label class="btn">ファイルを選ぶ<input type="file" accept=".json,application/json" data-i="${i}" ${i === 'pack' && 'multiple'} hidden></label>`;
    const last = (t, l) => (t ? h`<br>${l}: ${when(t)}` : '');
    const note = h`<p class="sub">同じ記録を両方で直したときは、あとから直したほうが残ります。同じファイルを何度読み込んでも、二重にはなりません。</p>`;
    if (!S.isMac) return h`${head('Macと受け渡し', 'settings')}
      <section class="card"><h2>Macへ送る</h2>${sub(h`${n ? `まだ送っていない記録が${n}件あります。` : ''}共有の画面で「AirDrop」を選び、Macに送ってください。${last(S.handed(), '最後に送った日時')}`)}<button class="btn pri" data-a="send">Macへ送る</button></section>
      <section class="card"><h2>Macから読み込む</h2>${sub('Macから届いたファイル（家計簿-Mac-….json）を選んでください。書き出した「自動」のファイルも、まとめて選べます。AirDropで届いたファイルは「ファイル」アプリに保存してから選びます。')}${pick('pack')}</section>${note}`;
    return h`${head('保存と受け渡し', 'settings')}
      <section class="card"><h2>ファイルに保存</h2>${sub(h`${n ? `まだ保存していない変更が${n}件あります。` : ''}すべての記録を1つのファイル（家計簿-Mac-….json）にします。「書類」の「家計簿」フォルダに置いてください。途中でキャンセルしたときは、もう一度押してください。${last(S.savedAt(), '最後に保存した日時')}`)}<button class="btn pri" data-a="save-file">保存する</button></section>
      <section class="card"><h2>自動の書き出し</h2><p class="sub" style="margin-top:6px">入力が終わって1分たつと、開いてから変わった記録だけを「家計簿-自動-Mac-….json」に書き出します。元に戻すには「保存する」で作ったファイルも必要です。「保存する」を押したあとは、それより前の自動のファイルは消してかまいません。</p></section>
      <section class="card"><h2>iPhoneへ送る</h2>${sub(h`共有の画面で「AirDrop」を選び、iPhoneに送ってください。保存したファイルをFinderからAirDropで送っても同じです。${last(S.handed(), '最後に送った日時')}`)}<button class="btn" data-a="send">iPhoneへ送る</button></section>
      <section class="card"><h2>ファイルを読み込む</h2>${sub('iPhoneから届いたファイルも、このMacで保存したファイルや自動のファイルも読み込めます。まとめて選べて、順番は問いません。今の記録に合流します。AirDropで届いたファイルは「ダウンロード」フォルダに入ります。')}${pick('pack')}</section>
      <section class="card"><h2>保存した時点に戻す</h2>${sub('間違えて消したり直したりしたときに、選んだファイルを作った時点の内容に戻します。そのあとに付けた記録は消えるので、先に「保存する」を押しておくと安心です。')}${pick('rollback')}</section>${note}`;
  },
};
const meter = (u, b) => h`<div class="meter ${u > b ? 'over' : ''}"><i style="width:${Math.min(100, Math.max(0, (u / b) * 100))}%"></i></div>`;
const accRow = (a) => { const b = L.balance(a, S.txs(), today()); return h`<button class="row" data-a="acc-open" data-id="${a.id}"><span class="ico svg">${icon('wallet')}</span><span class="mid"><span class="t">${a.name}</span><span class="s">${ACC[a.type] || ''}</span></span><span class="amt num ${b < 0 ? 'neg' : ''}">${yen(b)}</span></button>`; };
const ACC = { cash: '現金', bank: '銀行', card: 'クレジットカード', emoney: '電子マネー', point: 'ポイント', invest: '投資', other: 'その他' };
const freqLabel = (r) => (r.freq === 'weekly' ? `毎週${'日月火水木金土'[r.weekday]}曜日` : `${r.freq === 'yearly' ? `毎年${r.month}月` : '毎月'}${Number(r.day) === 31 ? '末日' : `${r.day}日`}`);
function catBar(g, total, action = 'an-cat') {
  const c = S.catMap().get(g.key);
  return h`<button class="row" data-a="${action}" data-id="${g.key}">${catIcon(c)}<span class="mid"><span class="t">${c?.name || '未分類'}</span><span class="bar" style="display:block;--c:${color(c)}"><i style="width:${Math.max(0, (g.sum / total) * 100)}%"></i></span></span><span class="amt num">${yen(g.sum)}<small>${total > 0 ? ((g.sum / total) * 100).toFixed(1) : 0}%</small></span></button>`;
}

function filtered() {
  const q = ui.q.normalize('NFKC').trim().toLowerCase(), qn = q.replace(/[,¥]/g, '');
  let tx = q ? S.txs() : L.inRange(S.txs(), L.periodRange(ui.period, startDay()));
  if (ui.cat) tx = tx.filter((t) => t.categoryId === ui.cat);
  if (ui.acc) tx = tx.filter((t) => t.fromAccountId === ui.acc || t.toAccountId === ui.acc);
  if (q) tx = tx.filter((t) => {
    const c = S.catMap().get(t.categoryId);
    return String(t.amount) === qn || [t.place, t.item, t.memo, c?.name, c?.genres?.find((g) => g.id === t.genreId)?.name].some((x) => x && x.normalize('NFKC').toLowerCase().includes(q));
  });
  return tx;
}
// せまい画面のカレンダーでは大きい金額を「56万」のように縮める
const calNum = (n) => (innerWidth < 820 && Math.abs(n) >= 100000 ? `${Math.round(n / 10000)}万` : n.toLocaleString());
function histBody() {
  const tx = filtered(), s = L.totals(tx), search = !!ui.q.trim();
  const sum = h`<p class="sub num" style="margin:0 4px 12px">${search ? `全期間から${tx.length}件　` : ''}支出 ${yen(s.payment)}　収入 ${yen(s.income)}　収支 ${yen(s.net)}</p>`;
  if (ui.hist === 'cal' && !search) {
    const r = L.periodRange(ui.period, startDay()), by = new Map();
    for (const t of tx) { if (!by.has(t.date)) by.set(t.date, []); by.get(t.date).push(t); }
    const cells = Array.from({ length: L.weekday(r.start) }, () => h`<span></span>`);
    for (let d = r.start; d <= r.end; d = L.addDays(d, 1)) {
      const x = L.totals(by.get(d) || []), w = L.weekday(d);
      cells.push(h`<button data-a="day" data-d="${d}" class="${d === today() ? 'today' : ''}" aria-pressed="${String(ui.day === d)}" aria-label="${dlabel(d)} 支出${x.payment}円 収入${x.income}円"><b class="${w === 0 ? 'sun' : w === 6 ? 'sat' : ''}">${Number(d.slice(8))}</b>${x.payment ? h`<span class="num">${calNum(x.payment)}</span>` : ''}${x.income ? h`<span class="num income">+${calNum(x.income)}</span>` : ''}</button>`);
    }
    const day = ui.day && ui.day >= r.start && ui.day <= r.end ? ui.day : null, dt = day ? by.get(day) || [] : [];
    return h`${periodNav()}${sum}<section class="card"><div class="cal">${[...'日月火水木金土'].map((w) => h`<div class="wd">${w}</div>`)}${cells}</div></section>
      ${day ? h`${dt.length ? txGroups(dt) : h`<p class="sub" style="margin:0 4px 10px">${dlabel(day)}の記録はありません。</p>`}<button class="btn" data-a="add" data-d="${day}">${icon('plus')}この日に入力</button>` : h`<p class="sub">日付を選ぶと、その日の記録が出ます。</p>`}`;
  }
  return h`${search ? '' : periodNav()}${sum}${tx.length ? txGroups(tx.slice(0, ui.limit)) : h`<p class="empty">${search || ui.cat || ui.acc ? '条件に合う記録はありません。' : 'この月の記録はありません。'}</p>`}${tx.length > ui.limit ? h`<button class="btn" data-a="more">さらに表示</button>` : ''}`;
}
const spanTx = () => L.inRange(S.txs(), ui.span === 'year' ? L.yearRange(ui.year, startDay()) : L.periodRange(ui.period, startDay()));
const spanNav = () => h`${seg('span', ui.span, [['month', '月ごと'], ['year', '年ごと']])}${ui.span === 'year' ? yearNav() : periodNav()}`;
const typeSeg = () => seg('anType', ui.anType, [['payment', '支出'], ['income', '収入']]);
const months12 = () => Array.from({ length: 12 }, (_, i) => L.addMonths(ui.period, i - 11));

const analysis = {
  cat() {
    const tx = spanTx(), gs = L.groupSum(tx, ui.anType, (t) => t.categoryId), total = gs.reduce((s, g) => s + g.sum, 0);
    const label = ui.anType === 'payment' ? '支出' : '収入', cat = ui.anCat && S.catMap().get(ui.anCat);
    if (cat && cat.type === ui.anType) {
      const inCat = tx.filter((t) => t.categoryId === cat.id), sub = L.groupSum(inCat, ui.anType, (t) => t.genreId), st = sub.reduce((s, g) => s + g.sum, 0);
      return h`${spanNav()}<section class="card"><header><h2>${cat.icon} ${cat.name}</h2><button class="btn sm" data-a="an-cat" data-id="">すべてのカテゴリへ</button></header><p class="num" style="font-size:1.5rem;font-weight:700">${yen(st)}</p><div class="rows" style="margin-top:8px">${sub.map((g) => h`<div class="row"><span class="mid"><span class="t">${cat.genres?.find((x) => x.id === g.key)?.name || '内訳なし'}</span><span class="bar" style="display:block;--c:${color(cat)}"><i style="width:${Math.max(0, (g.sum / st) * 100)}%"></i></span></span><span class="amt num">${yen(g.sum)}<small>${g.count}件</small></span></div>`)}</div></section>${txGroups(inCat.slice(0, ui.limit))}`;
    }
    const top = gs.filter((g) => g.sum > 0), big = top.slice(0, 7), rest = top.slice(7).reduce((s, g) => s + g.sum, 0), pos = top.reduce((s, g) => s + g.sum, 0);
    const parts = big.map((g) => { const c = S.catMap().get(g.key); return { value: g.sum, color: color(c), tip: `${c?.name || '未分類'}\n${yen(g.sum)}（${((g.sum / pos) * 100).toFixed(1)}%）` }; });
    if (rest) parts.push({ value: rest, color: 'var(--c0)', tip: `ほか${top.length - 7}カテゴリ\n${yen(rest)}` });
    return h`${typeSeg()}${spanNav()}${pos ? h`<div class="grid2"><div><section class="card">${donut(parts, pos, label, yen(total))}</section></div><div><section class="card"><div class="rows">${gs.map((g) => catBar(g, total))}</div></section></div></div>` : h`<p class="empty">この期間の${label}はありません。</p>`}`;
  },
  trend() {
    const ms = months12().map((ym) => ({ ym, ...L.totals(L.inRange(S.txs(), L.periodRange(ym, startDay()))) }));
    const act = ms.filter((m) => m.payment || m.income), avg = (k) => (act.length ? Math.round(act.reduce((s, m) => s + m[k], 0) / act.length) : 0);
    return h`${periodNav()}<section class="card"><header><h2>収入と支出（12か月）</h2></header><div class="legend"><span><i style="background:var(--c1)"></i>収入</span><span><i style="background:var(--c2)"></i>支出</span></div>
      ${columns(ms.map((m) => ({ ...m, label: `${Number(m.ym.slice(5))}月`, tip: `${mlabel(m.ym)}\n収入 ${yen(m.income)}\n支出 ${yen(m.payment)}\n収支 ${yen(m.net)}` })))}</section>
      <section class="card"><p class="sub">記録がある${act.length}か月の平均</p><div class="hero"><div class="pair" style="border:0;margin:0;padding-top:6px;flex-wrap:wrap"><div><span class="sub">収入</span><b class="num">${yen(avg('income'))}</b></div><div><span class="sub">支出</span><b class="num">${yen(avg('payment'))}</b></div><div><span class="sub">収支</span><b class="num">${yen(avg('net'))}</b></div></div></div></section>`;
  },
  year() {
    const ms = Array.from({ length: 12 }, (_, i) => `${ui.year}-${String(i + 1).padStart(2, '0')}`), tx = L.inRange(S.txs(), L.yearRange(ui.year, startDay()));
    const rowOf = (name, arr, cls = '') => h`<tr class="${cls}"><th scope="row">${name}</th>${arr.map((v) => h`<td>${v ? v.toLocaleString() : '–'}</td>`)}<td class="sum">${arr.reduce((a, b) => a + b, 0).toLocaleString()}</td></tr>`;
    const per = ms.map(() => []); tx.forEach((t) => per[Number(L.periodOf(t.date, startDay()).slice(5)) - 1].push(t));
    const tot = per.map((x) => L.totals(x));
    const byCat = (type) => { const maps = per.map((x) => new Map(L.groupSum(x, type, (t) => t.categoryId).map((g) => [g.key, g.sum]))); return [...S.categories().filter((c) => c.type === type), { id: '', name: '未分類' }].map((c) => [c.name, maps.map((m) => m.get(c.id) || 0)]).filter(([, a]) => a.some(Boolean)).map(([n, a]) => rowOf(n, a)); };
    return h`${yearNav()}<section class="card"><div class="scroll"><table><thead><tr><th>円</th>${ms.map((m) => h`<th scope="col">${Number(m.slice(5))}月</th>`)}<th scope="col">合計</th></tr></thead><tbody>${rowOf('収入', tot.map((t) => t.income), 'sum')}${byCat('income')}${rowOf('支出', tot.map((t) => t.payment), 'sum')}${byCat('payment')}${rowOf('収支', tot.map((t) => t.net), 'sum')}</tbody></table></div></section>`;
  },
  by() {
    const place = ui.by === 'place', gs = L.groupSum(spanTx(), ui.anType, (t) => (place ? t.place || '' : (ui.anType === 'payment' ? t.fromAccountId : t.toAccountId) || '')), total = gs.reduce((s, g) => s + g.sum, 0);
    return h`${seg('by', ui.by, [['place', 'お店'], ['account', '口座']])}${typeSeg()}${spanNav()}${gs.length ? h`<section class="card"><div class="rows">${gs.map((g) => h`<div class="row"><span class="mid"><span class="t">${(place ? g.key : accName(g.key)) || (place ? 'お店の記入なし' : '口座なし')}</span><span class="bar" style="display:block;--c:var(--c1)"><i style="width:${Math.max(0, (g.sum / total) * 100)}%"></i></span></span><span class="amt num">${yen(g.sum)}<small>${g.count}件</small></span></div>`)}</div></section>` : h`<p class="empty">この期間の記録はありません。</p>`}`;
  },
  asset() {
    const accs = S.accounts(), data = months12().map((ym) => {
      const end = L.periodRange(ym, startDay()).end, until = end > today() ? today() : end;
      return { label: `${Number(ym.slice(5))}月`, value: accs.reduce((s, a) => s + L.balance(a, S.txs(), until), 0), until };
    });
    data.forEach((d) => { d.tip = `${dlabel(d.until)}時点\n${yen(d.value)}`; });
    return h`${periodNav()}<section class="card"><header><h2>残高の合計（12か月）</h2><b class="num">${yen(data.at(-1).value)}</b></header>${line(data)}</section><section class="card"><div class="rows">${accs.filter((a) => !a.hidden).map((a) => accRow(a))}</div></section>`;
  },
};

// ---------- シート（入力・編集） ----------
let form = null; // { kind, ... }
function openSheet(f) { form = f; drawSheet(); if (!sheet.open) sheet.showModal(); $('.sh-body', sheet).scrollTop = 0; if (!touch) $('[autofocus]', sheet)?.focus(); }
function closeSheet() { form = null; if (sheet.open) sheet.close(); }
function drawSheet() {
  const top = $('.sh-body', sheet)?.scrollTop || 0;
  sheet.innerHTML = sheets[form.kind](form);
  $('.sh-body', sheet).scrollTop = top;
}
const shell = (title, body, foot, submit = '保存') => h`<div class="sh-head"><button data-a="close">閉じる</button><h2>${title}</h2><button data-a="submit">${submit}</button></div><div class="sh-body">${body}</div>${foot || ''}`;
const field = (label, inner) => h`<label class="field"><span>${label}</span>${inner}</label>`;
const accSelect = (k, cur, label) => field(label, h`<select data-f="${k}"><option value="">指定しない</option>${S.accounts().filter((a) => !a.hidden || a.id === cur).map((a) => h`<option value="${a.id}" ${a.id === cur && 'selected'}>${a.name}</option>`)}</select>`);
function amountBox(f) {
  return h`<div class="amount ${f.pad ? 'on' : ''}"><span>¥</span><input data-f="expr" data-amount value="${f.expr}" placeholder="0" aria-label="金額" autocomplete="off" ${touch ? raw('readonly inputmode="none"') : raw('inputmode="decimal" autofocus')}></div><p class="amount-calc sub num" id="calc">${calcText(f)}</p>`;
}
const calcText = (f) => { const v = L.calc(f.expr); return /[+\-*/×÷−xX]/.test(f.expr.replace(/^[-−]/, '')) && v !== null ? `= ${yen(v)}` : ''; };
const padKeys = () => h`<div class="pad">${[...'789÷456×123−'].map((k) => key(k))}${key('0')}${key('00')}${key('⌫')}${key('+')}<button class="ok" style="grid-column:1/-1" data-a="pad" data-v="ok">金額を決定</button></div>`;
const key = (k) => h`<button data-a="pad" data-v="${k}" class="${'÷×−+'.includes(k) ? 'op' : ''}" aria-label="${k === '⌫' ? '1文字消す' : k}">${k}</button>`;
function catPicker(f) {
  const cats = S.categories().filter((c) => c.type === f.type && (!c.hidden || c.id === f.categoryId)), c = S.catMap().get(f.categoryId);
  return h`<div class="cats">${cats.map((x) => h`<button data-a="pick-cat" data-id="${x.id}" aria-pressed="${String(x.id === f.categoryId)}">${catIcon(x)}<span>${x.name}</span></button>`)}</div>${c?.genres?.length ? h`<div class="chips">${c.genres.map((g) => h`<button data-a="pick-genre" data-id="${g.id}" aria-pressed="${String(g.id === f.genreId)}">${g.name}</button>`)}</div>` : ''}`;
}
const typeButtons = (f) => h`<div class="seg" role="group">${[['payment', '支出'], ['income', '収入'], ['transfer', '振替']].map(([v, l]) => h`<button data-a="f-type" data-v="${v}" aria-pressed="${String(f.type === v)}">${l}</button>`)}</div>`;
const recent = (k) => [...new Set(S.txs().slice(0, 1500).map((t) => t[k]).filter(Boolean))].slice(0, 60);
const common = (f) => h`${f.type === 'transfer' ? '' : catPicker(f)}
  ${f.type !== 'income' ? accSelect('fromAccountId', f.fromAccountId, f.type === 'transfer' ? '出金する口座' : '支払元') : ''}${f.type !== 'payment' ? accSelect('toAccountId', f.toAccountId, f.type === 'transfer' ? '入金する口座' : '入金先') : ''}
  ${f.type === 'transfer' ? '' : h`${field('お店', h`<input data-f="place" value="${f.place}" list="places" placeholder="任意" autocomplete="off"><datalist id="places">${recent('place').map((p) => h`<option value="${p}">`)}</datalist>`)}${field('品目', h`<input data-f="item" value="${f.item}" list="items" placeholder="任意" autocomplete="off"><datalist id="items">${recent('item').map((p) => h`<option value="${p}">`)}</datalist>`)}`}`;

const sheets = {
  tx(f) {
    if (f.type === 'adjust') return shell('残高調整', h`<p class="note">「残高を合わせる」で作られた記録です。金額を直すときは、削除して口座画面からやり直してください。</p>${field('日付', h`<input type="date" data-f="date" value="${f.date}">`)}${field('差額', h`<b class="num">${yen(f.amount)}</b>`)}${field('口座', h`<span>${accName(f.toAccountId)}</span>`)}${field('メモ', h`<input data-f="memo" value="${f.memo}">`)}`, h`<div class="sh-foot"><button class="btn danger" data-a="del-tx">削除</button></div>`);
    return shell(f.id ? '記録を編集' : '入力', h`${typeButtons(f)}${amountBox(f)}${field('日付', h`<input type="date" data-f="date" value="${f.date}" required>`)}${common(f)}
      ${field('メモ', h`<input data-f="memo" value="${f.memo}" placeholder="任意" autocomplete="off">`)}
      ${f.type === 'transfer' ? '' : field('集計', h`<span style="display:flex;align-items:center;gap:10px"><input type="checkbox" data-f="excluded" ${f.excluded && 'checked'}>集計に含めない</span>`)}`,
    f.pad ? padKeys() : h`<div class="sh-foot">${f.id ? h`<button class="btn danger" data-a="del-tx">削除</button><button class="btn" data-a="dup-tx">複製</button>` : h`<button class="btn" data-a="submit" data-next="1">保存して続ける</button>`}<button class="btn pri" data-a="submit">保存</button></div>`);
  },
  rec(f) {
    return shell(f.id ? '繰り返しを編集' : '繰り返しを追加', h`${typeButtons(f)}${amountBox(f)}
      ${field('頻度', h`<select data-f="freq" data-redraw>${[['monthly', '毎月'], ['weekly', '毎週'], ['yearly', '毎年']].map(([v, l]) => h`<option value="${v}" ${v === f.freq && 'selected'}>${l}</option>`)}</select>`)}
      ${f.freq === 'yearly' ? field('月', h`<select data-f="month">${Array.from({ length: 12 }, (_, i) => h`<option value="${i + 1}" ${Number(f.month) === i + 1 && 'selected'}>${i + 1}月</option>`)}</select>`) : ''}
      ${f.freq === 'weekly' ? field('曜日', h`<select data-f="weekday">${[...'日月火水木金土'].map((w, i) => h`<option value="${i}" ${Number(f.weekday) === i && 'selected'}>${w}曜日</option>`)}</select>`) : field('日', h`<select data-f="day">${Array.from({ length: 31 }, (_, i) => h`<option value="${i + 1}" ${Number(f.day) === i + 1 && 'selected'}>${i === 30 ? '末日' : `${i + 1}日`}</option>`)}</select>`)}
      ${field('開始日', h`<input type="date" data-f="start" value="${f.start}">`)}${field('終了日', h`<input type="date" data-f="end" value="${f.end || ''}">`)}${common(f)}${field('メモ', h`<input data-f="memo" value="${f.memo}" placeholder="任意">`)}
      ${field('自動記録', h`<span style="display:flex;align-items:center;gap:10px"><input type="checkbox" data-f="active" ${f.active && 'checked'}>有効にする</span>`)}<p class="sub" style="margin-top:10px">開始日が過去のときは、今日までの分もまとめて記録します。変更はこれから記録する分に反映されます。</p>`,
    f.pad ? padKeys() : f.id && h`<div class="sh-foot"><button class="btn danger" data-a="del-rec">削除</button></div>`);
  },
  acc(f) {
    return shell(f.id ? '口座を編集' : '口座を追加', h`${field('名前', h`<input data-f="name" value="${f.name}" autofocus>`)}${field('種類', h`<select data-f="type">${Object.entries(ACC).map(([v, l]) => h`<option value="${v}" ${v === f.type && 'selected'}>${l}</option>`)}</select>`)}
      ${field('最初の残高', h`<input data-f="initial" inputmode="text" value="${f.initial}">`)}${field('入力時', h`<span style="display:flex;align-items:center;gap:10px"><input type="checkbox" data-f="default" ${f.default && 'checked'}>最初に選んでおく</span>`)}${field('表示', h`<span style="display:flex;align-items:center;gap:10px"><input type="checkbox" data-f="hidden" ${f.hidden && 'checked'}>この口座を隠す</span>`)}`,
    f.id && h`<div class="sh-foot"><button class="btn" data-a="move" data-k="account" data-n="-1">上へ</button><button class="btn" data-a="move" data-k="account" data-n="1">下へ</button><button class="btn danger" data-a="del-acc">削除</button></div>`);
  },
  accView(f) {
    const a = S.accMap().get(f.id), b = L.balance(a, S.txs(), today()), tx = S.txs().filter((t) => t.fromAccountId === a.id || t.toAccountId === a.id).slice(0, 100);
    return shell(a.name, h`<div class="hero" style="margin:8px 0 14px"><p class="sub">残高（今日時点）</p><p class="big num ${b < 0 ? 'neg' : ''}">${yen(b)}</p></div>
      <div class="field" style="grid-template-columns:1fr auto;border:0"><input class="inp" style="border:1px solid var(--line);padding:0 12px;border-radius:11px" data-f="real" inputmode="text" placeholder="実際の残高" value="${f.real}" aria-label="実際の残高"><button class="btn" data-a="adjust">残高を合わせる</button></div><p class="sub" style="margin:6px 0 18px">差額を「残高調整」として記録します。収入や支出には入りません。</p><h2>最近の動き</h2><div class="rows" style="margin-top:6px">${tx.length ? tx.map(txRow) : h`<p class="empty">まだありません。</p>`}</div>`, '', '編集');
  },
  cat(f) {
    return shell(f.id ? 'カテゴリを編集' : 'カテゴリを追加', h`${field('名前', h`<input data-f="name" value="${f.name}" autofocus>`)}${field('アイコン', h`<input data-f="icon" value="${f.icon}" placeholder="絵文字を1つ">`)}
      <div class="field"><span>色</span><div class="swatches">${[1, 2, 3, 4, 5, 6, 7, 8].map((n) => h`<button data-a="color" data-v="${n}" style="--c:var(--c${n})" aria-label="色${n}" aria-pressed="${String(f.color === n)}"></button>`)}</div></div>
      ${field('表示', h`<span style="display:flex;align-items:center;gap:10px"><input type="checkbox" data-f="hidden" ${f.hidden && 'checked'}>入力画面に出さない</span>`)}
      <h2 style="margin:18px 0 4px">内訳</h2>${f.genres.map((g, i) => h`<div class="field" style="grid-template-columns:1fr auto"><input data-g="${i}" value="${g.name}" aria-label="内訳の名前"><button class="btn sm danger" data-a="g-del" data-i="${i}">削除</button></div>`)}<button class="btn sm" style="margin-top:12px" data-a="g-add">内訳を追加</button>`,
    f.id && h`<div class="sh-foot"><button class="btn" data-a="move" data-k="category" data-n="-1">上へ</button><button class="btn" data-a="move" data-k="category" data-n="1">下へ</button><button class="btn danger" data-a="del-cat">削除</button></div>`);
  },
  confirm(f) { return h`<div class="sh-body" style="padding-top:calc(env(safe-area-inset-top) + 24px)"><h2 style="font-size:1.1rem">${f.title}</h2><p style="margin-top:10px">${f.text}</p></div><div class="sh-foot"><button class="btn" data-a="close">やめる</button><button class="btn pri" data-a="confirm-yes">${f.yes}</button></div>`; },
};
const confirmSheet = (title, text, yes, fn) => openSheet({ kind: 'confirm', title, text, yes, fn });
const defAcc = () => { const a = S.accounts().filter((x) => !x.hidden); return (a.find((x) => x.default) || a[0])?.id || ''; };
const bankAcc = () => (S.accounts().find((a) => !a.hidden && a.type === 'bank')?.id || defAcc());
const blankTx = (o = {}) => ({ kind: 'tx', type: 'payment', expr: '', date: today(), categoryId: null, genreId: null, fromAccountId: defAcc(), toAccountId: bankAcc(), place: '', item: '', memo: '', excluded: false, pad: touch, ...o });
const toForm = (kind, o) => ({ place: '', item: '', memo: '', ...o, kind, expr: String(o.amount ?? ''), pad: false });

async function submit(next) {
  const f = form;
  if (f.kind === 'accView') return openSheet({ kind: 'acc', ...S.accMap().get(f.id) });
  if (f.kind === 'tx' || f.kind === 'rec') {
    const adjust = f.type === 'adjust', amount = adjust ? f.amount : L.calc(f.expr);
    if (amount === null) return toast(f.expr ? '金額の式を読み取れません' : '金額を入力してください');
    if (!adjust && amount === 0) return toast('0円は記録できません');
    if (f.type === 'transfer') {
      if (!f.fromAccountId || !f.toAccountId) return toast('出金する口座と入金する口座を選んでください');
      if (f.fromAccountId === f.toAccountId) return toast('出金と入金に同じ口座は選べません');
      if (amount < 0) return toast('振替の金額は1円以上にしてください');
    } else if (!adjust && !f.categoryId) return toast('カテゴリを選んでください');
    const isCat = f.type === 'payment' || f.type === 'income';
    const base = { type: f.type, amount, categoryId: isCat ? f.categoryId : null, genreId: isCat ? f.genreId || null : null,
      fromAccountId: f.type === 'payment' || f.type === 'transfer' ? f.fromAccountId || null : null, toAccountId: f.type !== 'payment' ? f.toAccountId || null : null,
      place: isCat ? f.place.trim() : '', item: isCat ? f.item.trim() : '', memo: f.memo.trim() };
    if (f.kind === 'tx') {
      if (!L.isDate(f.date)) return toast('日付を入力してください');
      await S.save('tx', { ...base, id: f.id, date: f.date, excluded: isCat && !!f.excluded, createdAt: f.createdAt || Date.now(), ...(f.recurringId && { recurringId: f.recurringId }), ...(f.importId && { importId: f.importId }) });
      if (!f.id) { ui.period = L.periodOf(f.date, startDay()); ui.year = Number(ui.period.slice(0, 4)); }
      toast(`${yen(amount)}を${f.id ? '更新' : '記録'}しました`);
      if (next) { openSheet(blankTx({ type: f.type, date: f.date, fromAccountId: f.fromAccountId, toAccountId: f.toAccountId, place: f.place, categoryId: f.categoryId })); render(); return; }
    } else {
      if (!L.isDate(f.start)) return toast('開始日を入力してください');
      if (f.end && f.end < f.start) return toast('終了日は開始日より後にしてください');
      const old = f.id && S.recurring().find((r) => r.id === f.id);
      let start = f.start;
      // 日程を変えたり再開したりしたとき、過去の分をさかのぼって作らない
      if (old && old.start === f.start && start < today() && (['freq', 'day', 'weekday', 'month'].some((k) => String(old[k]) !== String(f[k])) || (!old.active && f.active))) start = today();
      await S.save('recurring', { ...base, id: f.id, freq: f.freq, day: Number(f.day), weekday: Number(f.weekday), month: Number(f.month), start, end: f.end || null, active: !!f.active });
      const n = await S.runRecurring();
      toast(n ? `保存し、${n}件を記録しました` : '保存しました');
    }
  } else if (f.kind === 'acc') {
    const initial = String(f.initial).trim() ? L.calc(f.initial) : 0;
    if (!f.name.trim()) return toast('名前を入力してください');
    if (initial === null) return toast('最初の残高を数字で入力してください');
    const { kind, ...o } = f, list = [];
    if (o.default) S.accounts().filter((a) => a.default && a.id !== o.id).forEach(({ id, ...d }) => list.push({ id, kind: 'account', data: { ...d, default: false } }));
    const { id, ...data } = { ...o, id: o.id || S.uid(), name: o.name.trim(), initial };
    await S.put([{ id, kind: 'account', data }, ...list]);
  } else if (f.kind === 'cat') {
    if (!f.name.trim()) return toast('名前を入力してください');
    const { kind, ...o } = f;
    await S.save('category', { ...o, name: o.name.trim(), icon: o.icon.trim() || '🏷️', genres: o.genres.filter((g) => g.name.trim()).map((g) => ({ ...g, name: g.name.trim() })) });
  }
  closeSheet(); render();
}

// ---------- 操作 ----------
const download = (file) => { const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
const packFile = (auto) => {
  const pack = auto ? S.makeAuto() : S.makePack(), t = new Date(), two = (x) => String(x).padStart(2, '0');
  return { pack, file: new File([pack.text], `家計簿-${auto ? '自動-' : ''}${S.isMac ? 'Mac' : 'iPhone'}-${today()}-${two(t.getHours())}${two(t.getMinutes())}.json`, { type: 'application/json' }) };
};
const go = (p) => { if (location.hash === `#/${p}`) render(); else location.hash = `#/${p}`; };
const actions = {
  add: (d) => openSheet(blankTx({ ...(d.d && { date: d.d }), ...(ui.acc && { fromAccountId: ui.acc }) })),
  edit: (d) => { const t = S.txs().find((x) => x.id === d.id); if (t) openSheet(toForm('tx', t)); },
  close: closeSheet,
  submit: (d) => submit(!!d.next),
  period: (d) => { ui.period = L.addMonths(ui.period, Number(d.n)); ui.year = Number(ui.period.slice(0, 4)); ui.day = null; ui.limit = 300; render(true); },
  year: (d) => { ui.year += Number(d.n); render(true); },
  set: (d) => { ui[d.k] = d.v; if (d.k === 'anType' || d.k === 'an') ui.anCat = null; render(true); },
  day: (d) => { ui.day = ui.day === d.d ? null : d.d; render(true); },
  more: () => { ui.limit += 300; render(true); },
  'an-cat': (d) => { ui.anCat = d.id || null; ui.an = 'cat'; const c = S.catMap().get(d.id); if (c) ui.anType = c.type; if (route() !== 'analysis') ui.span = 'month'; go('analysis'); },
  go: (d) => go(d.v),
  send: async () => {
    // 共有の画面はボタンを押した直後しか開けないので、ここで待ち時間を作らない
    const { pack, file } = packFile();
    if (!navigator.canShare?.({ files: [file] })) throw new Error(S.isMac ? '共有の画面を開けません。「保存する」で作ったファイルを、FinderからAirDropで送ってください' : '共有の画面を開けません。Safariで開き直してください');
    try { await navigator.share({ files: [file] }); } catch (e) { if (e.name === 'AbortError') return; throw new Error('共有の画面を開けませんでした'); }
    await S.markPacked(pack, !S.isMac); render(true);
    toast(`送りました。${S.isMac ? 'iPhone' : 'Mac'}で読み込んでください`);
  },
  'auto-share': async () => {
    const { pack, file } = packFile(true);
    if (!navigator.canShare?.({ files: [file] })) throw new Error('共有の画面を開けません。Safariで開き直してください');
    try { await navigator.share({ files: [file] }); } catch (e) { if (e.name === 'AbortError') return; throw new Error('共有の画面を開けませんでした'); }
    await S.markAuto(pack); toast('書き出しました');
  },
  'save-file': async () => {
    const { pack, file } = packFile();
    download(file); await S.markPacked(pack, true); render(true);
    toast(`${file.name} を書き出しました`);
  },
  'toast-act': () => { $('#toast').classList.remove('on'); toast.fn?.(); },
  'confirm-yes': async () => { const fn = form.fn; closeSheet(); await fn(); },
  // 入力シート
  pad: (d) => {
    if (d.v === 'ok') { form.pad = false; const v = L.calc(form.expr); if (v !== null) form.expr = String(v); return drawSheet(); }
    let e = form.expr;
    if (d.v === '⌫') e = e.slice(0, -1);
    else if ('÷×−+'.includes(d.v)) e = e.replace(/[÷×−+]$/, '') + (e || d.v === '−' ? d.v : '');
    else if (e.length < 40) e = (e + d.v).replace(/(^|[÷×−+])0+(?=\d)/g, '$1');
    form.expr = e; $('[data-amount]', sheet).value = e; $('#calc').textContent = calcText(form);
  },
  'f-type': (d) => { form.type = d.v; form.categoryId = null; form.genreId = null; drawSheet(); },
  'pick-cat': (d) => { if (form.categoryId !== d.id) form.genreId = null; form.categoryId = d.id; form.pad = false; drawSheet(); },
  'pick-genre': (d) => { form.genreId = form.genreId === d.id ? null : d.id; drawSheet(); },
  'del-tx': async () => { const id = form.id; closeSheet(); await S.remove([id]); render(); toast('削除しました', { label: '元に戻す', fn: async () => { await S.restoreDeleted([id]); render(); } }); },
  'dup-tx': () => { const { id, createdAt, recurringId, importId, ...o } = form; openSheet({ ...o, date: today() }); toast('複製しました。内容を確認して保存してください'); },
  // 口座
  'acc-new': () => openSheet({ kind: 'acc', name: '', type: 'bank', initial: 0, order: S.accounts().length }),
  'acc-open': (d) => openSheet({ kind: 'accView', id: d.id, real: '' }),
  adjust: async () => {
    const real = L.calc(form.real);
    if (real === null) return toast('実際の残高を数字で入力してください');
    const a = S.accMap().get(form.id), diff = real - L.balance(a, S.txs(), today());
    if (!diff) return toast('残高は合っています');
    await S.save('tx', { type: 'adjust', amount: diff, date: today(), toAccountId: a.id, memo: '', createdAt: Date.now() });
    form.real = ''; drawSheet(); render(); toast(`${yen(diff)}を調整しました`);
  },
  'del-acc': () => { const id = form.id; if (S.txs().some((t) => t.fromAccountId === id || t.toAccountId === id) || S.recurring().some((r) => r.fromAccountId === id || r.toAccountId === id)) return toast('記録がある口座は削除できません。「この口座を隠す」をお使いください'); confirmSheet('口座を削除しますか？', `「${form.name}」を削除します。`, '削除する', async () => { await S.remove([id]); render(); }); },
  // カテゴリ
  'cat-new': (d) => { const n = S.categories().filter((c) => c.type === d.t).length; openSheet({ kind: 'cat', type: d.t, name: '', icon: '', color: (n % 8) + 1, order: n, genres: [] }); },
  'cat-edit': (d) => { const c = S.catMap().get(d.id); openSheet({ kind: 'cat', ...c, genres: (c.genres || []).map((g) => ({ ...g })) }); },
  color: (d) => { form.color = Number(d.v); drawSheet(); },
  'g-add': () => { form.genres.push({ id: `g-${S.uid()}`, name: '' }); drawSheet(); [...sheet.querySelectorAll('[data-g]')].at(-1).focus(); },
  'g-del': (d) => { const g = form.genres[d.i]; if (S.txs().some((t) => t.genreId === g.id)) toast('この内訳の記録は「内訳なし」になります'); form.genres.splice(d.i, 1); drawSheet(); },
  'del-cat': () => { const id = form.id; if (S.txs().some((t) => t.categoryId === id) || S.recurring().some((r) => r.categoryId === id)) return toast('記録があるカテゴリは削除できません。「入力画面に出さない」をお使いください'); confirmSheet('カテゴリを削除しますか？', `「${form.name}」を削除します。`, '削除する', async () => { await S.remove([id, `budget-${id}`]); render(); }); },
  move: async (d) => {
    const list = (d.k === 'account' ? S.accounts() : S.categories().filter((c) => c.type === form.type)).slice(), i = list.findIndex((x) => x.id === form.id), j = i + Number(d.n);
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    await S.put(list.map((x, k) => ({ x, k })).filter(({ x, k }) => x.order !== k).map(({ x: { id, ...data }, k }) => ({ id, kind: d.k, data: { ...data, order: k } })));
    form.order = j; render(); toast(`${j + 1}番目に移動しました`);
  },
  // 繰り返し
  'rec-new': () => openSheet({ ...blankTx(), kind: 'rec', freq: 'monthly', day: Number(today().slice(8)), weekday: L.weekday(today()), month: Number(today().slice(5, 7)), start: today(), end: '', active: true }),
  'rec-edit': (d) => openSheet(toForm('rec', S.recurring().find((r) => r.id === d.id))),
  'del-rec': () => { const id = form.id; confirmSheet('繰り返しを削除しますか？', 'これまでに記録された分は残ります。', '削除する', async () => { await S.remove([id]); render(); }); },
  // CSV
  export: async () => {
    const name = `kakeibo-${today()}.csv`, file = new File([L.exportCSV(S.txs(), S.catMap(), S.accMap())], name, { type: 'text/csv' });
    if (touch && navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file] }).catch(() => {}); return; }
    download(file);
  },
  'undo-import': (d) => { const ids = S.txs().filter((t) => t.importId === d.id).map((t) => t.id); confirmSheet('読み込みを取り消しますか？', `読み込んだ${ids.length}件の記録を削除します。追加されたカテゴリと口座は残ります。`, '取り消す', async () => { await S.remove(ids); render(); toast(`${ids.length}件を取り消しました`); }); },
};
async function run(name, data) { try { await actions[name]?.(data); } catch (e) { console.error(e); toast(e.message || '処理できませんでした'); } }
document.addEventListener('click', (e) => { const el = e.target.closest('[data-a]'); if (el) { e.preventDefault(); run(el.dataset.a, el.dataset); } else if (e.target.closest('[data-amount]') && touch && form && !form.pad) { form.pad = true; drawSheet(); } });
sheet.addEventListener('cancel', () => { form = null; });
sheet.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229 && e.target.matches('input:not([type=checkbox])') && ['tx', 'rec', 'acc', 'cat'].includes(form?.kind)) { e.preventDefault(); if (touch) e.target.blur(); else submit(); } });
sheet.addEventListener('input', (e) => {
  const el = e.target, k = el.dataset.f;
  if (el.dataset.g) form.genres[el.dataset.g].name = el.value;
  if (!k) return;
  form[k] = el.type === 'checkbox' ? el.checked : el.value;
  if (k === 'expr') $('#calc').textContent = calcText(form);
  if ('redraw' in el.dataset) drawSheet();
});
// 前に使ったお店なら、カテゴリを自動で選ぶ
sheet.addEventListener('change', (e) => {
  if (e.target.dataset.f !== 'place' || form?.kind !== 'tx' || form.id || form.categoryId) return;
  const t = S.txs().find((x) => x.type === form.type && x.place === e.target.value.trim());
  if (t) { form.categoryId = t.categoryId; form.genreId = t.genreId; drawSheet(); }
});
main.addEventListener('input', (e) => { if (e.target.dataset.i === 'q') { ui.q = e.target.value; ui.limit = 300; $('#hist').innerHTML = histBody(); } });
main.addEventListener('change', async (e) => {
  const el = e.target, k = el.dataset.i;
  try {
    if (k === 'cat' || k === 'acc') { ui[k] = el.value; $('#hist').innerHTML = histBody(); }
    if (k === 'startDay') { await S.setSetting('startDay', Number(el.value)); ui.period = curPeriod(); ui.year = Number(ui.period.slice(0, 4)); toast('月の開始日を変更しました'); }
    if (k === 'budget') {
      const v = el.value.trim() ? L.calc(el.value) : 0, id = `budget-${el.dataset.id}`;
      if (v === null || v < 0) { toast('予算は0以上の数字で入力してください'); el.value = S.budgets().get(el.dataset.id) || ''; return; }
      if (v) await S.put([{ id, kind: 'budget', data: { categoryId: el.dataset.id, amount: v } }]); else await S.remove([id]);
      const next = document.activeElement?.dataset?.id; render(true); if (next) $(`[data-i=budget][data-id="${next}"]`)?.focus();
    }
    if (k === 'pack' && el.files[0]) {
      const texts = await Promise.all([...el.files].map((f) => f.text())); el.value = '';
      const r = S.readPacks(texts), [p] = r.packs;
      if (!r.changed) { toast('新しい内容はありません。すでにそろっています'); return; }
      confirmSheet('読み込みますか？', `${r.packs.length > 1 ? `選んだ${r.packs.length}個のファイルをまとめて読み込みます。` : `${when(p.createdAt)} に${p.from === 'mac' ? 'Mac' : 'iPhone'}で作られたファイルです。`}記録${r.tx}件と、設定${r.changed - r.tx}件を取り込みます。`, '読み込む', async () => {
        await S.applyPack(r.rows); await S.runRecurring(); ui.period = curPeriod(); render(); toast('読み込みました');
      });
    }
    if (k === 'rollback' && el.files[0]) {
      const text = await el.files[0].text(); el.value = '';
      const r = S.readRollback(text);
      if (!r.changed) { toast('今の内容と同じです'); return; }
      confirmSheet('この時点に戻しますか？', `${when(r.createdAt)} の内容に戻します。${r.changed}件が変わり、そのあとに付けた記録は消えます。`, '戻す', async () => {
        await S.put(r.list); ui.period = curPeriod(); render(); toast('戻しました');
      });
    }
    if (k === 'csv' && el.files[0]) {
      const buf = await el.files[0].arrayBuffer(); let text;
      try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { text = new TextDecoder('shift_jis').decode(buf); }
      const r = L.importCSV(text, { cats: S.catMap(), accs: S.accMap(), exists: S.live, uid: S.uid });
      const skip = r.skipped.length ? `読み込めない行: ${r.skipped.length}件（${r.skipped.slice(0, 3).join('、')}${r.skipped.length > 3 ? ' ほか' : ''}）。` : '';
      if (!r.added) { toast(`新しく読み込む記録はありません。${skip}`); el.value = ''; return; }
      confirmSheet(`${r.added}件を読み込みますか？`, `${r.duplicated ? `読み込み済みの${r.duplicated}件は飛ばします。` : ''}${skip}あとから取り消すこともできます。`, '読み込む', async () => { await S.put(r.records); render(); toast(`${r.added}件を読み込みました`); });
      el.value = '';
    }
  } catch (err) { toast(err.message); el.value = ['csv', 'pack', 'rollback'].includes(k) ? '' : el.value; }
});

// グラフの吹き出し
const tip = $('#tip');
function showTip(e) {
  const el = e.target.closest?.('[data-tip]');
  if (!el) { tip.classList.remove('on'); return; }
  tip.textContent = el.dataset.tip; tip.classList.add('on');
  const w = tip.offsetWidth, ht = tip.offsetHeight;
  tip.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, e.clientX - w / 2))}px`;
  tip.style.top = `${e.clientY - ht - 16 < 8 ? e.clientY + 20 : e.clientY - ht - 16}px`;
}
document.addEventListener('pointermove', showTip); document.addEventListener('pointerdown', showTip);
addEventListener('scroll', () => tip.classList.remove('on'), { passive: true });

// ---------- 描画 ----------
const route = () => { const r = location.hash.slice(2).split('/')[0]; return Object.hasOwn(views, r) ? r : 'home'; };
const SUB = ['transfer', 'accounts', 'budget', 'recurring', 'categories', 'csv'];
function drawNav(r) {
  const a = (id, ic, l, cls = '') => h`<a href="#/${id}" class="${cls}" ${r === id || (id === 'settings' && SUB.includes(r) && !(innerWidth >= 820 && ['accounts', 'budget', 'recurring'].includes(r))) ? raw('aria-current="page"') : ''}>${icon(ic)}${l}</a>`;
  nav.innerHTML = h`<span class="brand">家計簿</span>${a('home', 'home', 'ホーム')}${a('history', 'list', '履歴')}<button class="add" data-a="add">${icon('plus')}入力</button>${a('analysis', 'chart', '分析')}${a('accounts', 'wallet', '口座', 'wide')}${a('budget', 'budget', '予算', 'wide')}${a('recurring', 'repeat', '繰り返し', 'wide')}${a('settings', 'gear', '設定')}`;
}
function render(keep) {
  const r = route(), y = scrollY;
  drawNav(r); main.innerHTML = views[r]();
  scrollTo(0, keep === true ? y : 0);
}
addEventListener('hashchange', () => { if (route() !== 'analysis') ui.anCat = null; closeSheet(); render(); });
const typing = () => main.contains(document.activeElement) && document.activeElement.matches('input,select');
S.subscribe((what) => {
  if (what === 'data') { if (!typing()) render(true); }
  else document.querySelectorAll('.sync').forEach((el) => { el.outerHTML = syncPill(); });
  if (what === 'status' && $('#banner')) $('#banner').outerHTML = banner();
});
// Mac: 入力が落ち着いたら、差分を自動でファイルに書き出す
let autoT;
function autoLater(ms = 60000) {
  if (!S.isMac) return;
  clearTimeout(autoT); autoT = setTimeout(autoExport, ms);
}
async function autoExport() {
  await S.settled();
  if (!S.autoCount()) return;
  if (sheet.open) { autoLater(15000); return; }
  const { pack, file } = packFile(true);
  download(file); await S.markAuto(pack);
  toast(`${file.name} を自動で書き出しました`);
}
S.subscribe((what) => { if (what === 'data' && S.autoCount()) autoLater(); });
// 書き出す前に閉じようとしたら確認を出す。閉じるのをやめたときは、すぐに書き出す
addEventListener('beforeunload', (e) => {
  if (!S.isMac || !S.autoCount()) return;
  e.preventDefault(); e.returnValue = '';
  autoLater(300);
});
// iPhone: 自動では書き出せないので、次に開いたときに知らせる
const askAuto = () => { ui.autoAsk = S.autoCount() > 0; };
const refresh = () => { if (document.visibilityState === 'visible') S.runRecurring(); };
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  askAuto(); if ($('#banner')) $('#banner').outerHTML = banner();
  refresh();
});
setInterval(refresh, 60000);

(async () => {
  try {
    await S.init();
    askAuto(); if (S.autoCount()) autoLater();
    ui.period = curPeriod(); ui.year = Number(ui.period.slice(0, 4));
    render();
    await S.runRecurring();
  } catch (e) { console.error(e); main.innerHTML = h`<p class="empty">開けませんでした。インターネットにつながっているか、プライベートブラウズになっていないかを確認して、読み込み直してください。</p>`; }
  if ('serviceWorker' in navigator) {
    const had = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) toast('新しい版に更新されました', { label: '読み込み直す', fn: () => location.reload() }); });
    navigator.serviceWorker.register('sw.js').catch((e) => console.error(e));
  }
})();
