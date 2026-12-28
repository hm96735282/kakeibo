// カテゴリの編集
import * as L from './lib.js';
import * as S from './store.js';
import { sheet } from './dom.js';
import { KEYS, LEVEL } from './fields.js';
import { h, raw } from './html.js';
import { actions, sheets, submits, views } from './registry.js';
import { render } from './screen.js';
import { drawSheet, form, openSheet, shell } from './sheet.js';
import { openShift } from './shift.js';
import { COLORS, freeColor } from './tags.js';
import { catIcon, field, head, seg, toast, ui } from './ui.js';

// カテゴリを移すときに影響する記録。絞り込んで選び、記録ごとに別の移し先を付けられる
// そのカテゴリと同じ側（支出か収入）の、大カテゴリと記録
export const catsOf = (id) => (S.isEarn(id) ? S.earns() : S.categories());
const EMOJI = [
  ...new Intl.Segmenter('ja').segment(
    '🍚🍞🥬🍱☕🍰🍻🧻🧴🧹🐶👶🚃🚌🚗✈️⛽🅿️👕💄💇👟💊🏥📱💻🌐📮💡🚰🔥🏠🛋️🔧📚🎓✏️🎮🎬🎵🎨⚽🎁💐🙏🧾🏦💴💰💼🤝📥📦🏷️',
  ),
].map((x) => x.segment);
// 下の階層のカテゴリの一覧（名前の変更・並べ替え・追加）
const kidRows = (f, level) =>
  h`<h2 style="margin:18px 0 4px">${LEVEL[level]}</h2>${f.genres.map((g, i) => h`<div class="g-row"><input data-g="${i}" value="${g.name}" placeholder="名前" aria-label="${LEVEL[level]}の名前"><button class="mv" data-a="g-move" data-i="${i}" data-n="-1" aria-label="上へ" ${i === 0 && 'disabled'}>↑</button><button class="mv" data-a="g-move" data-i="${i}" data-n="1" aria-label="下へ" ${i === f.genres.length - 1 && 'disabled'}>↓</button><button class="btn sm" data-a="g-open" data-i="${i}">${level === 2 ? `編集${g.subs?.length ? `（小${g.subs.length}）` : ''}` : '移動・削除'}</button></div>`)}<button class="btn sm" style="margin-top:12px" data-a="g-add">${LEVEL[level]}を追加</button>`;
// カテゴリを使っている記録と繰り返しの数
const uses = (id) => {
  const k = KEYS[S.node(id).path.length];
  return [...S.txs(), ...S.incomes(), ...S.recurring(), ...S.reminders()].filter((t) => t[k] === id).length;
};
// 下の階層の名前を確かめる。問題があれば null
function checkKids(f, label) {
  const list = f.genres.map((g) => ({ ...g, name: g.name.trim() }));
  if (list.some((g) => !g.name && f.old?.has(g.id))) {
    toast(`${label}の名前を入力してください。消すときは「移動・削除」をお使いください`);
    return null;
  }
  const named = list.filter((g) => g.name),
    names = named.map((g) => g.name),
    keys = names.map(L.nameKey),
    same = names.find((x, i) => keys.indexOf(keys[i]) !== i);
  if (same) {
    toast(`${label}「${same}」が2つあります`);
    return null;
  }
  return named;
}
async function saveMid(f) {
  const name = f.name.trim(),
    cat = S.catMap().get(f.catId),
    subs = checkKids(f, '小カテゴリ');
  if (!subs) return false;
  if (!name) {
    toast('名前を入力してください');
    return false;
  }
  if (cat.genres.some((g) => g.id !== f.id && L.nameKey(g.name) === L.nameKey(name))) {
    toast(`「${name}」はすでにあります。1つにするときは「移動・削除」をお使いください`);
    return false;
  }
  await S.save('category', { ...cat, genres: cat.genres.map((g) => (g.id === f.id ? { ...g, name, subs } : g)) });
  return true;
}
const openCat = (id) => {
  const c = S.catMap().get(id);
  openSheet({ kind: 'cat', ...c, genres: c.genres.map((g) => ({ ...g })), old: new Set(c.genres.map((g) => g.id)) });
};
const openMid = (id) => {
  const n = S.node(id);
  openSheet({
    kind: 'mid',
    id,
    catId: n.path[0],
    name: n.name,
    genres: n.kids.map((x) => ({ id: x.id, name: x.name, ...(x.marks && { marks: x.marks }) })),
    old: new Set(n.kids.map((x) => x.id)),
  });
};
async function saveCat(f) {
  const name = f.name.trim();
  if (!name) {
    toast('名前を入力してください');
    return false;
  }
  if ((f.type === 'earn' ? S.earns() : S.categories()).some((c) => c.id !== f.id && L.nameKey(c.name) === L.nameKey(name))) {
    toast(`「${name}」はすでにあります。1つにするときは「統合・削除」をお使いください`);
    return false;
  }
  const list = checkKids(f, '中カテゴリ');
  if (!list) return false;
  const { kind, old, ...o } = f;
  await S.save('category', { ...o, name, icon: o.icon.trim() || '🏷️', genres: list });
  return true;
}

Object.assign(views, {
  categories() {
    const earn = ui.catSide === 'earn',
      cats = earn ? S.earns() : S.categories();
    return h`${head('カテゴリ', 'settings')}${seg('catSide', ui.catSide || '', [
      ['', '支出'],
      ['earn', '収入'],
    ])}<p class="note">大カテゴリを押すと、名前・アイコン・色・並び順と、中カテゴリ・小カテゴリを編集できます。名前や色を変えると、これまでの記録の表示にも反映されます。</p><section class="card"><header><h2>${earn ? '収入' : '支出'}の大カテゴリ</h2><button class="btn sm" data-a="cat-new">追加</button></header><div class="rows">${cats.map((c) => h`<button class="row ${c.hidden ? 'dim' : ''}" data-a="cat-edit" data-id="${c.id}">${catIcon(c)}<span class="mid"><span class="t">${c.name}${c.hidden ? '（非表示）' : ''}</span><span class="s">${(c.genres || []).map((g) => g.name).join('・') || '中カテゴリなし'}</span></span></button>`)}</div></section>`;
  },
});

Object.assign(sheets, {
  cat(f) {
    return shell(
      f.id ? '大カテゴリを編集' : '大カテゴリを追加',
      h`${field('名前', h`<input data-f="name" value="${f.name}" ${f.id ? '' : raw('autofocus')}>`)}${field('アイコン', h`<input data-f="icon" value="${f.icon}" placeholder="絵文字を1つ">`)}
      <div class="emojis">${EMOJI.map((e) => h`<button data-a="emoji" data-v="${e}" aria-label="アイコン ${e}" aria-pressed="${String(f.icon === e)}">${e}</button>`)}</div>
      <div class="field"><span>色</span><div class="swatches">${[...(COLORS.includes(f.color) ? [] : [f.color]), ...COLORS].map((n) => h`<button data-a="color" data-v="${n}" style="--c:var(--c${n})" aria-label="色${n}" aria-pressed="${String(f.color === n)}"></button>`)}</div></div>
      ${field('表示', h`<span style="display:flex;align-items:center;gap:10px"><input type="checkbox" data-f="hidden" ${f.hidden && 'checked'}>入力画面に出さない</span>`)}
      ${kidRows(f, 2)}`,
      f.id
        ? h`<div class="sh-foot"><button class="btn" data-a="move" data-n="-1">上へ</button><button class="btn" data-a="move" data-n="1">下へ</button><button class="btn danger" data-a="del-cat">統合・削除</button></div>`
        : '',
    );
  },
  mid(f) {
    return shell(
      '中カテゴリを編集',
      h`${field('大カテゴリ', h`<span>${S.node(f.catId).icon} ${S.node(f.catId).name}</span>`)}${field('名前', h`<input data-f="name" value="${f.name}">`)}${kidRows(f, 3)}`,
      h`<div class="sh-foot"><button class="btn" data-a="mid-back">大カテゴリへ戻る</button><button class="btn danger" data-a="mid-shift">移動・削除</button></div>`,
    );
  },
});

Object.assign(submits, {
  async mid(f) {
    if (!(await saveMid(f))) return;
    render(true);
    openCat(f.catId);
  },
  async cat(f) {
    return (await saveCat(f)) && (f.id ? true : 'top');
  },
});

Object.assign(actions, {
  'cat-new': () => {
    const earn = ui.catSide === 'earn',
      cs = earn ? S.earns() : S.categories(),
      n = Math.max(-1, ...cs.map((c) => c.order ?? 0)) + 1;
    openSheet({ kind: 'cat', type: earn ? 'earn' : 'payment', name: '', icon: '', color: freeColor(cs), order: n, genres: [] });
  },
  'cat-edit': (d) => openCat(d.id),
  emoji: (d) => {
    form.icon = d.v;
    drawSheet();
  },
  color: (d) => {
    form.color = Number(d.v);
    drawSheet();
  },
  'g-add': () => {
    form.genres.push({ id: `g-${S.uid()}`, name: '' });
    drawSheet();
    [...sheet.querySelectorAll('[data-g]')].at(-1).focus();
  },
  'g-move': (d) => {
    const i = Number(d.i),
      j = i + Number(d.n),
      g = form.genres;
    [g[i], g[j]] = [g[j], g[i]];
    drawSheet();
  },
  // 編集中の内容を保存してから、下の階層の画面を開く
  'g-open': async (d) => {
    const f = form,
      g = f.genres[d.i];
    if (!f.old?.has(g.id) && (f.kind === 'mid' || !g.name.trim())) {
      f.genres.splice(d.i, 1);
      drawSheet();
      return;
    }
    f.id ||= S.uid();
    if (!(await (f.kind === 'mid' ? saveMid(f) : saveCat(f)))) return;
    render(true);
    if (f.kind === 'mid') openShift(g.id, uses(g.id));
    else openMid(g.id);
  },
  'mid-back': async () => {
    const f = form;
    if (await saveMid(f)) {
      render(true);
      openCat(f.catId);
    }
  },
  'mid-shift': async () => {
    const f = form;
    if (await saveMid(f)) {
      render(true);
      openShift(f.id, uses(f.id));
    }
  },
  'del-cat': () => {
    const id = form.id,
      count = uses(id);
    if (count && catsOf(id).length < 2) return toast('移し先の大カテゴリがありません。先に別の大カテゴリを追加してください');
    openShift(id, count);
  },
  move: async (d) => {
    const list = [...catsOf(form.id)],
      i = list.findIndex((x) => x.id === form.id),
      j = i + Number(d.n);
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    await S.put(
      list
        .map((x, k) => ({ x, k }))
        .filter(({ x, k }) => x.order !== k)
        .map(({ x: { id, ...data }, k }) => ({ id, kind: 'category', data: { ...data, order: k } })),
    );
    form.order = j;
    render();
    toast(`${j + 1}番目に移動しました`);
  },
});
