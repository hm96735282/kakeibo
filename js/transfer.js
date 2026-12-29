// 保存と受け渡し
import * as S from './store.js';
import { $, sheet, touch } from './dom.js';
import { notices } from './home.js';
import { h } from './html.js';
import { today } from './lib.js';
import { actions, changed, views } from './registry.js';
import { render, route, typing } from './screen.js';
import { confirmSheet } from './sheet.js';
import { curPeriod, head, seg, toast, ui, when } from './ui.js';

export const FREQ = { daily: '毎日', weekly: '毎週', monthly: '毎月' };
export const exportDue = () => !S.isMac && S.autoDue();
export const EXPORT_NOTE =
  'まだ保存していない変更があります。「AirDrop」か「“ファイル”に保存」（保存先は「このiPhone内」）を選んでください。';
export function banner() {
  return h`<div id="banner">${!S.installed && !S.isMac ? h`<p class="note warn"><b>先にホーム画面へ追加してください。</b>共有ボタンから「ホーム画面に追加」を選び、そのアイコンから開いて記録を始めます。Safariで付けた記録は、アイコンの画面には出ません。</p>` : ''}${exportDue() && route() !== 'home' ? h`<div class="note ask"><span><b>${FREQ[S.freq()]}の書き出しの時期です。</b>${EXPORT_NOTE}</span><button class="btn pri sm" data-a="send">書き出す</button></div>` : ''}</div>`;
}
export function syncPill() {
  const n = S.dirtyCount();
  return n
    ? h`<button class="sync ${S.isMac ? 'save' : 'pending'}" data-a="changes">未保存の変更あり</button>`
    : h`<button class="sync" data-a="go" data-v="transfer">${S.savedAt() ? '保存済み' : '未保存なし'}</button>`;
}
const download = (file) => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
};
// 保存とは別に、ファイルを渡す。iPhoneでは共有の画面から「ファイルに保存」できる
export const giveFile = async (file) => {
  if (touch && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] }).catch(() => {});
  else download(file);
};
const packFile = () => {
  const pack = S.makePack(),
    t = new Date(),
    two = (x) => String(x).padStart(2, '0');
  return {
    pack,
    file: new File([pack.text], `家計簿-${S.isMac ? 'Mac' : 'iPhone'}-${today()}-${two(t.getHours())}${two(t.getMinutes())}.json`, {
      type: 'application/json',
    }),
  };
};
// ファイルを選ぶ欄の処理。同じファイルをもう一度選べるように、欄は空に戻す
export const onFiles = (fn) => async (el) => {
  const files = [...el.files];
  if (!files.length) return;
  el.value = '';
  await fn(files);
};
const onFile = (fn) => onFiles(([file]) => fn(file));
// 期限が来ていたら書き出す。iPhoneでは自動で書き出せないので、画面上のお知らせ(banner)に任せる
// 同じ名前のタグをまとめたときの知らせ
export const joinedText = () => {
  const names = S.takeJoined();
  return names.length ? `2つあった「${names.slice(0, 3).join('」「')}」${names.length > 3 ? 'など' : ''}を、それぞれ1つにまとめました` : '';
};
export async function autoExport() {
  await S.settled();
  if (!S.autoDue() || sheet.open || typing() || document.visibilityState !== 'visible') return;
  if (S.isMac) {
    await actions['save-file']();
    return;
  }
  if ($('#banner')) $('#banner').outerHTML = banner();
  if ($('#notices')) $('#notices').outerHTML = notices();
}

Object.assign(views, {
  transfer() {
    const total = `いまの記録は${S.txs().length.toLocaleString()}件です。${S.dirtyCount() ? 'まだ保存していない変更があります（消した記録や、カテゴリの変更も含みます）。' : ''}`,
      sub = (t) => h`<p class="sub" style="margin:6px 0 12px">${t}</p>`;
    const pick = (i) =>
      h`<label class="btn">ファイルを選ぶ<input type="file" accept=".json,application/json" data-i="${i}" hidden></label>`;
    const last = (t, l) => (t ? h`<br>${l}: ${when(t)}` : '');
    const note = h`<p class="sub">同じ記録を両方で直したときは、あとから直したほうが残ります。同じファイルを何度読み込んでも、二重にはなりません。</p>`;
    const auto = h`<section class="card"><h2>自動の書き出し</h2>${sub(S.isMac ? '選んだ間隔で、すべての記録を自動でファイルに書き出します。期限が来たあと、家計簿を開いたときに書き出します。変更がなければ書き出しません。' : '選んだ間隔で、家計簿を開いたときにお知らせを出します。「書き出す」を押すと、すべての記録をファイルにできます。変更がなければお知らせしません。')}${seg('freq', S.freq(), Object.entries(FREQ))}<p class="sub" style="margin-top:10px">この設定は、この${S.isMac ? 'Mac' : 'iPhone'}だけに使われます。</p></section>`;
    const old = S.backupTime()
      ? h`<section class="card"><h2>更新前の控え</h2>${sub(`${when(S.backupTime())}に、分類の持ち方をタグの形に変えました。その直前の記録を、控えとしてこの${S.isMac ? 'Mac' : 'iPhone'}のブラウザに残しています。`)}<button class="btn" data-a="save-old">控えをファイルにする</button></section>`
      : '';
    if (!S.isMac)
      return h`${head('保存と受け渡し', 'settings')}
      <section class="card"><h2>ファイルに書き出す</h2>${sub(h`${total}すべての記録を1つのファイルにします。Macへ送るときは「AirDrop」、iPhoneに控えを残すときは「“ファイル”に保存」を選んでください。保存先は「このiPhone内」にします。「iCloud Drive」を選ぶと、記録がiCloudに送られます。${last(S.savedAt(), '最後に書き出した日時')}`)}<button class="btn pri" data-a="send">書き出す</button></section>
      ${auto}
      <section class="card"><h2>ファイルを読み込む</h2>${sub('Macから届いたファイルも、このiPhoneで書き出したファイルも読み込めます。今の記録に合流します。AirDropで届いたファイルは「ファイル」アプリに保存してから選びます。')}${pick('pack')}</section>${old}${note}`;
    return h`${head('保存と受け渡し', 'settings')}
      <section class="card"><h2>ファイルに保存</h2>${sub(h`${total}すべての記録を1つのファイル（家計簿-Mac-….json）にします。「書類」→「webアプリ」→「家計簿」→「data」フォルダに置いてください。途中でキャンセルしたときは、もう一度押してください。${last(S.savedAt(), '最後に保存した日時')}`)}<button class="btn pri" data-a="save-file">保存する</button></section>
      ${auto}
      <section class="card"><h2>iPhoneへ送る</h2>${sub('共有の画面で「AirDrop」を選び、iPhoneに送ってください。保存したファイルをFinderからAirDropで送っても同じです。')}<button class="btn" data-a="send">iPhoneへ送る</button></section>
      <section class="card"><h2>ファイルを読み込む</h2>${sub('iPhoneから届いたファイルも、このMacで保存したファイルも読み込めます。今の記録に合流します。AirDropで届いたファイルは「ダウンロード」フォルダに入ります。')}${pick('pack')}</section>
      <section class="card"><h2>保存した時点に戻す</h2>${sub('間違えて消したり直したりしたときに、選んだファイルを作った時点の内容に戻します。そのあとに付けた記録は消えるので、先に「保存する」を押しておくと安心です。')}${pick('rollback')}</section>${old}${note}`;
  },
});

Object.assign(actions, {
  send: async () => {
    // 共有の画面はボタンを押した直後しか開けないので、ここで待ち時間を作らない
    const { pack, file } = packFile();
    if (!navigator.canShare?.({ files: [file] }))
      throw new Error(
        S.isMac
          ? '共有の画面を開けません。「保存する」で作ったファイルを、FinderからAirDropで送ってください'
          : '共有の画面を開けません。Safariで開き直してください',
      );
    try {
      await navigator.share({ files: [file] });
    } catch (e) {
      if (e.name === 'AbortError') return;
      throw new Error('共有の画面を開けませんでした');
    }
    // MacからiPhoneへ送っただけでは、Macにファイルは残らない
    if (!S.isMac) await S.markPacked(pack);
    render(true);
    toast(S.isMac ? '送りました。iPhoneで読み込んでください' : '書き出しました');
  },
  'save-old': async () => {
    const file = new File([S.backupText()], '家計簿-更新前の控え.json', { type: 'application/json' });
    await giveFile(file);
  },
  'save-file': async () => {
    const { pack, file } = packFile();
    download(file);
    await S.markPacked(pack);
    render(true);
    toast(`${file.name} を書き出しました`);
  },
});

Object.assign(changed, {
  pack: onFile(async (file) => {
    const r = S.readPack(await file.text());
    if (!r.changed) return toast('新しい内容はありません。すでにそろっています');
    confirmSheet(
      '読み込みますか？',
      `${when(r.createdAt)} に${r.from === 'mac' ? 'Mac' : 'iPhone'}で作られたファイルです。記録${r.tx}件と、設定${r.changed - r.tx}件を取り込みます。`,
      '読み込む',
      async () => {
        await S.applyPack(r.rows);
        await S.runRecurring();
        ui.period = curPeriod();
        render();
        toast(joinedText() || '読み込みました');
      },
    );
  }),
  rollback: onFile(async (file) => {
    const r = S.readRollback(await file.text());
    if (!r.changed) return toast('今の内容と同じです');
    confirmSheet(
      'この時点に戻しますか？',
      `${when(r.createdAt)} の内容に戻します。${r.changed}件が変わり、そのあとに付けた記録は消えます。`,
      '戻す',
      async () => {
        await S.put(r.list);
        ui.period = curPeriod();
        render();
        toast('戻しました');
      },
    );
  }),
});
