// カテゴリの移動・統合・削除
import * as S from './store.js';
import { catsOf } from './categories.js';
import { KEYS, LEVEL } from './fields.js';
import { h } from './html.js';
import { yen } from './lib.js';
import { actions, sheets } from './registry.js';
import { render, toastUndo } from './screen.js';
import { closeSheet, drawSheet, form, openSheet, shell } from './sheet.js';
import { relocate } from './tagedit.js';
import { field, option } from './ui.js';

const recsOf = (id) => (S.isEarn(id) ? S.incomes().map((t) => ({ ...t, place: t.payer || '', item: t.about || '' })) : S.txs());
const affected = (f) => recsOf(f.id).filter((t) => t[KEYS[f.level]] === f.id);
const shown = (f) => affected(f).filter((t) => !f.by || (f.by[0] === 'p' ? t.place : t[KEYS[f.level + 1]]) === f.by.slice(1));
const pathName = (ids) => {
  const p = ids.filter(Boolean).map((id) => S.node(id));
  return `${p[0].icon} ${p.map((n) => n.name).join(' › ')}`;
};
function pickList(f) {
  const all = affected(f),
    list = shown(f),
    low = KEYS[f.level + 1];
  if (!all.length) return '';
  const count = (key) =>
    [...all.reduce((m, t) => (key(t) ? m.set(key(t), (m.get(key(t)) || 0) + 1) : m), new Map())].sort((a, b) => b[1] - a[1]);
  const opts = (kids) => kids.filter((n) => n.id !== f.id && !S.isLoan(n.id)).map((n) => [n.id, n.name]),
    cat = S.node(f.pickCat),
    mid = S.node(f.pickGenre),
    lows = low ? count((t) => t[low]) : [];
  const sel = (k, label, list) =>
    h`<select data-f="${k}" data-redraw aria-label="${label}">${option('', k === 'pickCat' ? '大カテゴリを選ぶ' : `${label}なし`, f[k])}${list.map(([v, l]) => option(v, l, f[k]))}</select>`;
  return h`<h2 style="margin:22px 0 4px">記録ごとに移し先を選ぶ</h2><p class="sub">選ばなかった記録は、上の移し先になります。${f.picks.size ? `いま${f.picks.size}件に別の移し先を付けています。` : ''}</p>
    ${field('絞り込み', h`<select data-f="by" data-redraw>${option('', `すべて（${all.length}件）`, f.by)}${lows.length ? h`<optgroup label="${LEVEL[f.level + 1]}">${lows.map(([g, n]) => option(`g${g}`, `${S.node(g).name}（${n}件）`, f.by))}</optgroup>` : ''}<optgroup label="${S.isEarn(f.id) ? '支払元' : 'お店'}">${count((t) => t.place).map(([p, n]) => option(`p${p}`, `${p}（${n}件）`, f.by))}</optgroup></select>`)}
    <div class="pick-bar"><button class="btn sm" data-a="pick-all">${list.length && list.every((t) => f.sel.has(t.id)) ? '選択を外す' : `${f.by ? 'この' : 'すべての'}${list.length}件を選ぶ`}</button></div>
    <div class="rows">${list.slice(0, f.max).map((t) => {
      const g = low && S.node(t[low]),
        p = f.picks.get(t.id);
      return h`<button class="row pick" data-a="pick" data-id="${t.id}" role="checkbox" aria-checked="${String(f.sel.has(t.id))}"><span class="ck" aria-hidden="true"></span><span class="mid"><span class="t">${[t.place, t.item, t.memo].filter(Boolean).join('・') || '記入なし'}</span><span class="s">${t.date.replace(/-/g, '/')}${g ? `　${g.name}` : ''}</span>${p ? h`<span class="to">→ ${pathName(p)}</span>` : ''}</span><span class="amt num">${yen(t.amount)}</span></button>`;
    })}</div>
    ${list.length > f.max ? h`<button class="btn sm" style="margin-top:10px" data-a="pick-more">さらに表示（残り${list.length - f.max}件）</button>` : ''}
    ${
      f.sel.size
        ? h`<div class="pick-to"><b>選んだ${f.sel.size}件の移し先</b><div>${sel(
            'pickCat',
            '大カテゴリ',
            catsOf(f.id)
              .filter((c) => c.id !== f.id)
              .map((c) => [c.id, `${c.icon} ${c.name}`]),
          )}${cat ? sel('pickGenre', '中カテゴリ', opts(cat.kids)) : ''}</div>${mid && opts(mid.kids).length ? h`<div>${sel('pickSub', '小カテゴリ', opts(mid.kids))}</div>` : ''}
      <div>${[...f.sel].some((id) => f.picks.has(id)) ? h`<button class="btn sm" data-a="pick-clear">上の移し先に戻す</button>` : ''}<button class="btn sm pri" data-a="pick-set" ${!cat && 'disabled'}>この移し先にする</button></div></div>`
        : ''
    }`;
}
// 移し先の初期値。別の親へは名前のまま移し、同じ親の中ではまとめて削除する
const KEEP = 'keep';
const NONE = 'none';
export function destDefaults(f, changed) {
  const n = S.node(f.id),
    [, m0] = n.path;
  if (changed === 'toCat') f.toGenre = f.level === 1 || (f.level === 2 && f.toCat !== n.path[0]) ? KEEP : NONE;
  if (changed !== 'toSub')
    f.toSub = f.level === 2 && ![KEEP, NONE].includes(f.toGenre) ? KEEP : f.level === 3 && ![m0, NONE].includes(f.toGenre) ? KEEP : NONE;
}
// 選んだ移し先を、保存の処理に渡す形にする
function destOf(f) {
  const mid = ![KEEP, NONE].includes(f.toGenre) && f.toGenre,
    sub = mid && ![KEEP, NONE].includes(f.toSub) && f.toSub;
  if (!f.toCat) return {};
  if (sub) return { into: sub };
  if (mid) return f.toSub === KEEP ? (f.level === 3 ? { under: mid } : { into: mid, keepKids: true }) : { into: mid };
  if (f.toGenre === KEEP) return f.level === 1 ? { into: f.toCat, keepKids: true } : { under: f.toCat };
  return { into: f.toCat };
}
export function openShift(id, count) {
  const n = S.node(id),
    level = n.path.length,
    first = catsOf(id).find((c) => c.id !== id);
  const f = {
    kind: 'shift',
    id,
    level,
    count,
    by: '',
    max: 50,
    picks: new Map(),
    sel: new Set(),
    pickCat: '',
    pickGenre: '',
    pickSub: '',
    toCat: level > 1 ? n.path[0] : count ? first.id : '',
    toGenre: level === 1 ? KEEP : level === 3 ? n.path[1] : NONE,
  };
  destDefaults(f);
  openSheet(f);
}

Object.assign(sheets, {
  // カテゴリの移動・統合・削除
  shift(f) {
    const n = S.node(f.id),
      lv = LEVEL[f.level],
      to = S.node(f.toCat),
      mid = S.node(f.toGenre),
      same = (id) => (n.path.includes(id) ? '（今と同じ）' : '');
    const d = destOf(f),
      stays = !!d.under,
      kids = n.kids.length > 0,
      down = LEVEL.slice(f.level + 1).join('・');
    const mids = to
      ? [
          f.level === 1 || (f.level === 2 && f.toCat !== n.path[0])
            ? [KEEP, f.level === 1 ? '中・小カテゴリごと移す' : `「${n.name}」のまま移す`]
            : '',
          [NONE, '中カテゴリなし'],
          ...to.kids.filter((x) => x.id !== n.id).map((x) => [x.id, `${x.name}${f.level === 3 ? same(x.id) : ''}`]),
        ].filter(Boolean)
      : [];
    const subs = mid
      ? [
          f.level === 2 && kids
            ? [KEEP, '小カテゴリごと移す']
            : f.level === 3 && mid.id !== n.path[1]
              ? [KEEP, `「${n.name}」のまま移す`]
              : '',
          [NONE, '小カテゴリなし'],
          ...mid.kids.filter((x) => x.id !== n.id).map((x) => [x.id, x.name]),
        ].filter(Boolean)
      : [];
    const keeps = d.under || d.keepKids;
    return shell(
      `${lv}の${f.level === 1 ? '統合' : '移動'}・削除`,
      h`<p style="margin:14px 0"><b>${n.name}</b>${f.count ? `の記録${f.count}件を、次のカテゴリに移します。記録は消えません。` : 'を使っている記録はありません。'}</p>
      ${field(
        '大カテゴリ',
        h`<select data-f="toCat" data-redraw>${f.level > 1 || f.count ? '' : option('', '移さずに削除', f.toCat)}${catsOf(n.id)
          .filter((c) => c.id !== n.id)
          .map((c) => option(c.id, `${c.icon} ${c.name}${same(c.id)}`, f.toCat))}</select>`,
      )}
      ${to ? field('中カテゴリ', h`<select data-f="toGenre" data-redraw>${mids.map(([v, l]) => option(v, l, f.toGenre))}</select>`) : ''}
      ${subs.length > 1 || (mid && f.level === 3) ? field('小カテゴリ', h`<select data-f="toSub" data-redraw>${subs.map(([v, l]) => option(v, l, f.toSub === KEEP && !subs.some(([x]) => x === KEEP) ? NONE : f.toSub))}</select>`) : ''}
      <p class="sub" style="margin-top:12px">${keeps ? '移し先に同じ名前のカテゴリがあるときは、1つにまとめます。' : ''}${stays ? 'これまでの記録も、新しい場所で表示・集計します。' : `「${n.name}」はカテゴリの一覧から消えます。`}${kids && !keeps ? `中にある${down}も消えます。` : ''}</p>${f.count ? pickList(f) : ''}`,
      h`<div class="sh-foot"><button class="btn" data-a="close">やめる</button><button class="btn pri" data-a="shift-do">${stays ? '移動する' : f.level === 1 && to ? '統合して削除' : f.count ? 'まとめて削除' : '削除する'}</button></div>`,
      '',
    );
  },
});

Object.assign(actions, {
  pick: (d) => {
    form.sel.has(d.id) ? form.sel.delete(d.id) : form.sel.add(d.id);
    drawSheet();
  },
  'pick-all': () => {
    const ids = shown(form).map((t) => t.id),
      on = !ids.every((id) => form.sel.has(id));
    ids.forEach((id) => (on ? form.sel.add(id) : form.sel.delete(id)));
    drawSheet();
  },
  'pick-more': () => {
    form.max += 200;
    drawSheet();
  },
  'pick-set': () => {
    for (const id of form.sel) form.picks.set(id, [form.pickCat, form.pickGenre || null, form.pickSub || null]);
    form.sel.clear();
    drawSheet();
  },
  'pick-clear': () => {
    for (const id of form.sel) form.picks.delete(id);
    form.sel.clear();
    drawSheet();
  },
  'shift-do': async () => {
    const f = form,
      name = S.node(f.id).name,
      d = destOf(f),
      to = S.node(d.under || d.into),
      undo = await relocate(f.id, d, f.picks);
    closeSheet();
    render(true);
    toastUndo(
      f.picks.size
        ? `「${name}」の記録を、選んだ移し先に移しました`
        : to && (d.under || f.count)
          ? `「${name}」を「${to.name}」に移しました`
          : `「${name}」を削除しました`,
      undo,
    );
  },
});
