// Claudeで過去の記録を整理する画面
import * as S from './store.js';
import { $ } from './dom.js';
import { h } from './html.js';
import { actions, changed, typed, views } from './registry.js';
import { render } from './screen.js';
import { confirmSheet } from './sheet.js';
import { applyTidy, tidyMatches } from './tagedit.js';
import { findPath } from './tags.js';
import { parseTidy, tidyRows, tidyText } from './tidytext.js';
import { choices, field, head, option, toast, ui, when } from './ui.js';

const tidyRow = (r) => [r.place, r.item].filter(Boolean).join('・');
const tidyPath = (r) => S.pathOf(r.leaf).map((id) => S.node(id).name);
const tidyShown = (list) => {
  const q = ui.tidy.q.trim().normalize('NFKC').toLowerCase();
  return q
    ? list.rows.filter((r) => [r.place, r.item, ...tidyPath(r)].some((x) => x.normalize('NFKC').toLowerCase().includes(q)))
    : list.rows;
};
const tidyParts = (list) => {
  const out = new Set(list.out),
    rows = list.rows.filter((r) => !out.has(r.id)),
    n = list.size;
  return Array.from({ length: Math.ceil(rows.length / n) }, (_, i) => rows.slice(i * n, (i + 1) * n));
};
const tidyPart = (list, i) => {
  const ps = tidyParts(list);
  return tidyText(ps[i], S.categories(), tidyPath, i + 1, ps.length);
};
function tidyList(list) {
  const u = ui.tidy,
    sub = (t) => h`<p class="sub" style="margin:6px 0 12px">${t}</p>`;
  const intro = h`<section class="card"><h2>一覧を作る</h2>${sub('お店・品目・今のカテゴリの組み合わせを、重複をまとめて一覧にします。金額・日付・メモは入れません。このアプリから自動で送ることはなく、内容を確かめてからご自分でコピーして貼り付けます。')}<button class="btn ${list ? '' : 'pri'}" data-a="td-make">${list ? '今の記録で作り直す' : '一覧を作る'}</button>${list ? h`<p class="sub" style="margin-top:10px">${when(list.time)}に作成。作り直すと、前の一覧への整理案は読み込めなくなります。</p>` : ''}</section>`;
  if (!list) return intro;
  if (!list.rows.length) return h`${intro}<p class="empty">お店か品目を書いた記録がありません。</p>`;
  const out = new Set(list.out),
    rows = tidyShown(list),
    parts = tidyParts(list),
    on = rows.some((r) => !out.has(r.id));
  return h`${intro}
    <section class="card"><h2>送る内容を確かめる</h2>${sub(`${list.rows.length}行のうち${list.rows.length - out.size}行を送ります。知られたくない行は、押してチェックを外してください。`)}
      <div class="filters"><input type="search" data-i="td-q" value="${u.q}" placeholder="お店・品目・カテゴリで探す" aria-label="一覧を探す"></div>
      <div id="td-rows">${tidyRowsHtml(list, rows, out, on)}</div></section>
    <section class="card"><h2>コピーして送る</h2>${sub('claude.aiで新しいチャットを開き、右上のおばけのアイコンでシークレットチャットにしてから、貼り付けて送ってください。シークレットチャットの内容も、Claude側に30日ほど保管されます。')}
      ${field('1回の行数', h`<select data-i="td-size">${[100, 300, 500].map((n) => option(n, `${n}行ずつ`, list.size))}</select>`)}
      ${parts.length ? h`<div class="rows">${parts.map((p, i) => h`<div class="row td-part"><span class="mid"><span class="t">${parts.length > 1 ? `${i + 1}回目` : '全部'}（${p.length}行）</span><span class="s">${p[0].id}〜${p.at(-1).id}${u.copied.has(i) ? '　コピー済み' : ''}</span></span><button class="btn sm" data-a="td-view" data-i="${i}">${u.view === i ? '閉じる' : '全文を見る'}</button><button class="btn sm pri" data-a="td-copy" data-i="${i}">コピー</button></div>${u.view === i ? h`<pre class="td-text" tabindex="0">${tidyPart(list, i)}</pre>` : ''}`)}</div>` : h`<p class="sub">送る行がありません。</p>`}</section>`;
}
const tidyRowsHtml = (
  list,
  rows,
  out,
  on,
) => h`<div class="pick-bar"><button class="btn sm" data-a="td-all">${`${ui.tidy.q.trim() ? '見つかった' : 'すべての'}${rows.length}行を${on ? '外す' : '入れる'}`}</button></div>
  <div class="rows">${rows.slice(0, ui.tidy.max).map((r) => h`<button class="row pick" data-a="td-row" data-id="${r.id}" role="checkbox" aria-checked="${String(!out.has(r.id))}"><span class="ck" aria-hidden="true"></span><span class="mid"><span class="t">${tidyRow(r)}</span><span class="s">${r.id}　${tidyPath(r).join(' › ') || '未分類'}</span></span></button>`)}</div>
  ${rows.length > ui.tidy.max ? h`<button class="btn sm" style="margin-top:10px" data-a="td-more">さらに表示（残り${rows.length - ui.tidy.max}行）</button>` : ''}`;
function drawTidyRows() {
  const list = S.tidy(),
    rows = tidyShown(list),
    out = new Set(list.out);
  $('#td-rows').innerHTML = tidyRowsHtml(
    list,
    rows,
    out,
    rows.some((r) => !out.has(r.id)),
  );
}
// 貼り付けた整理案を、今の記録と突き合わせる
function tidyPlan(list, text) {
  const { rows, bad } = parseTidy(text),
    by = new Map(list.rows.map((r) => [r.id, r])),
    out = new Set(list.out),
    match = tidyMatches(),
    plan = [];
  let same = 0;
  for (const [id, path] of rows) {
    const r = by.get(id),
      line = `${id} | ${path.join(' | ')}`;
    if (!r || out.has(id)) {
      bad.push([line, r ? '送る内容から外した行です' : 'この一覧にない番号です']);
      continue;
    }
    const to = findPath(S.categories(), path),
      now = S.pathOf(r.leaf),
      ids = match(r);
    if (!to.missing.length && to.ids.join() === now.join()) {
      same++;
      continue;
    }
    if (!ids.length) {
      bad.push([line, '当てはまる記録が今はありません']);
      continue;
    }
    plan.push({ id, r, ids, from: tidyPath(r), names: [...to.names, ...to.missing], fresh: to.missing.length });
  }
  return { rows: plan, bad, same };
}
function tidyPaste(list) {
  const u = ui.tidy,
    p = u.plan,
    sub = (t) => h`<p class="sub" style="margin:6px 0 12px">${t}</p>`;
  const undo = u.undo
    ? h`<section class="card"><h2>直前の反映</h2>${sub(`${u.undo.count}件の記録のカテゴリを変えました。この画面を閉じたり読み込み直したりすると、元に戻せなくなります。`)}<button class="btn" data-a="td-undo">元に戻す</button></section>`
    : '';
  if (!list) return h`${undo}<p class="empty">先に「1. 一覧を送る」で一覧を作ってください。</p>`;
  const box = h`<section class="card"><h2>返ってきた整理案を貼り付ける</h2>${sub('何回かに分けたときは、1回分ずつでも、続けて貼り付けてもかまいません。まだ何も変わりません。')}<textarea class="td-in" data-i="td-paste" rows="7" placeholder="${`${list.rows[0]?.id || 'A1'} | 食費 | カフェ | -`}" aria-label="整理案">${u.paste}</textarea><button class="btn pri" data-a="td-read" style="margin-top:12px">内容を確かめる</button></section>`;
  if (!p) return h`${undo}${box}`;
  const on = p.rows.filter((x) => !u.off.has(x.id)),
    count = on.reduce((n, x) => n + x.ids.length, 0),
    fresh = [...new Set(on.filter((x) => x.fresh).map((x) => x.names.join(' › ')))];
  return h`${undo}${box}<section class="card"><h2>変更の確認</h2>${sub(`${p.rows.length}行の変更があります。${p.same ? `今と同じ${p.same}行は省きました。` : ''}反映しない行は、押してチェックを外してください。`)}
    ${fresh.length ? h`<p class="note">新しく作るカテゴリ: ${fresh.join('、')}</p>` : ''}
    ${p.bad.length ? h`<details class="td-bad"><summary>読み込めなかった${p.bad.length}行</summary>${p.bad.slice(0, 200).map(([l, why]) => h`<p><b>${why}</b><br>${l.slice(0, 120)}</p>`)}</details>` : ''}
    ${
      p.rows.length
        ? h`<div class="pick-bar"><button class="btn sm" data-a="td-planall">${on.length ? 'すべて外す' : 'すべて入れる'}</button></div><div class="rows">${p.rows.slice(0, u.pmax).map((x) => h`<button class="row pick" data-a="td-plan" data-id="${x.id}" role="checkbox" aria-checked="${String(!u.off.has(x.id))}"><span class="ck" aria-hidden="true"></span><span class="mid"><span class="t">${tidyRow(x.r)}</span><span class="s">${x.from.join(' › ') || '未分類'}</span><span class="to">→ ${x.names.join(' › ')}${x.fresh ? '（新規）' : ''}</span></span><span class="amt num"><small>${x.ids.length}件</small></span></button>`)}</div>
    ${p.rows.length > u.pmax ? h`<button class="btn sm" style="margin-top:10px" data-a="td-pmore">さらに表示（残り${p.rows.length - u.pmax}行）</button>` : ''}
    <button class="btn pri" style="margin-top:14px" data-a="td-apply" ${!count && 'disabled'}>選んだ${on.length}行（記録${count}件）を反映する</button>`
        : ''
    }</section>`;
}
// 送る行を変えたら、分け方も変わるのでコピー済みの印を消す
async function tidyOut(list, out) {
  await S.setTidy({ ...list, out: [...out] });
  ui.tidy.copied.clear();
  ui.tidy.view = null;
  render(true);
}

Object.assign(views, {
  tidy() {
    const list = S.tidy(),
      u = ui.tidy,
      tabs = h`<div class="seg" role="group">${choices(
        'td-step',
        [
          ['list', '1. 一覧を送る'],
          ['paste', '2. 整理案を反映'],
        ],
        u.step,
      )}</div>`;
    return h`${head('Claudeで整理', 'settings')}${tabs}${u.step === 'paste' ? tidyPaste(list) : tidyList(list)}`;
  },
});

Object.assign(actions, {
  // Claudeで過去の記録を整理する
  'td-step': (d) => {
    ui.tidy.step = d.v;
    render(true);
  },
  'td-make': async () => {
    const old = S.tidy(),
      make = async () => {
        const serial = String.fromCharCode(65 + ((old ? old.serial.charCodeAt(0) - 64 : 0) % 26));
        await S.setTidy({ serial, time: Date.now(), size: old?.size || 300, rows: tidyRows(S.txs(), serial), out: [] });
        Object.assign(ui.tidy, { copied: new Set(), view: null, plan: null, max: 100, q: '' });
        render(true);
      };
    if (old)
      confirmSheet('一覧を作り直しますか？', '前の一覧への整理案は読み込めなくなります。外した行の選択も元に戻ります。', '作り直す', make);
    else await make();
  },
  'td-row': async (d) => {
    const l = S.tidy(),
      out = new Set(l.out);
    out.has(d.id) ? out.delete(d.id) : out.add(d.id);
    await tidyOut(l, out);
  },
  'td-all': async () => {
    const l = S.tidy(),
      out = new Set(l.out),
      rows = tidyShown(l),
      on = rows.some((r) => !out.has(r.id));
    rows.forEach((r) => (on ? out.add(r.id) : out.delete(r.id)));
    await tidyOut(l, out);
  },
  'td-more': () => {
    ui.tidy.max += 500;
    drawTidyRows();
  },
  'td-view': (d) => {
    ui.tidy.view = ui.tidy.view === Number(d.i) ? null : Number(d.i);
    render(true);
  },
  'td-copy': async (d) => {
    try {
      await navigator.clipboard.writeText(tidyPart(S.tidy(), Number(d.i)));
    } catch {
      ui.tidy.view = Number(d.i);
      render(true);
      return toast('コピーできませんでした。表示した全文を選んでコピーしてください');
    }
    ui.tidy.copied.add(Number(d.i));
    render(true);
    toast('コピーしました。シークレットチャットに貼り付けてください');
  },
  'td-read': () => {
    const u = ui.tidy;
    if (!u.paste.trim()) return toast('整理案を貼り付けてください');
    u.plan = tidyPlan(S.tidy(), u.paste);
    u.off = new Set();
    u.pmax = 200;
    render(true);
    if (!u.plan.rows.length) toast(u.plan.same ? '今のカテゴリと同じで、変更はありません' : '読み込める行がありません');
  },
  'td-plan': (d) => {
    const o = ui.tidy.off;
    o.has(d.id) ? o.delete(d.id) : o.add(d.id);
    render(true);
  },
  'td-planall': () => {
    const { off, plan } = ui.tidy,
      on = plan.rows.some((x) => !off.has(x.id));
    plan.rows.forEach((x) => (on ? off.add(x.id) : off.delete(x.id)));
    render(true);
  },
  'td-pmore': () => {
    ui.tidy.pmax += 500;
    render(true);
  },
  'td-apply': async () => {
    // 確かめたあとに記録が変わっていることがあるので、今の記録で突き合わせ直す
    const u = ui.tidy,
      rows = tidyPlan(S.tidy(), u.paste).rows.filter((x) => !u.off.has(x.id)),
      count = rows.reduce((n, x) => n + x.ids.length, 0);
    if (!count) return toast('反映する行がありません');
    const fn = await applyTidy(rows.map((x) => ({ ids: x.ids, path: x.names })));
    Object.assign(u, { undo: { fn, count }, plan: null, paste: '' });
    render();
    toast(`${count}件の記録のカテゴリを変えました`);
  },
  'td-undo': async () => {
    const { fn } = ui.tidy.undo;
    ui.tidy.undo = null;
    await fn();
    render(true);
    toast('元に戻しました');
  },
});

Object.assign(typed, {
  'td-q': (el) => {
    ui.tidy.q = el.value;
    ui.tidy.max = 100;
    drawTidyRows();
  },
  'td-paste': (el) => {
    ui.tidy.paste = el.value;
  },
});

Object.assign(changed, {
  'td-size': async (el) => {
    await S.setTidy({ ...S.tidy(), size: Number(el.value) });
    ui.tidy.copied.clear();
    ui.tidy.view = null;
    render(true);
  },
});
