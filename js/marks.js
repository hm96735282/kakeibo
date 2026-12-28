// 集計タグの編集
import * as L from './lib.js';
import * as S from './store.js';
import { h, raw } from './html.js';
import { actions, sheets, submits, views } from './registry.js';
import { render, toastUndo } from './screen.js';
import { closeSheet, drawSheet, form, openSheet, shell } from './sheet.js';
import { removeGroup, saveGroup } from './tagedit.js';
import { field, groupName, head, option, toast } from './ui.js';

async function saveGroupForm(f) {
  const name = f.name.replace(/[;#＃>＞]/g, '').trim();
  if (!name) {
    toast('名前を入力してください');
    return false;
  }
  if (S.groups().some((g) => g.id !== f.id && L.nameKey(g.name) === L.nameKey(name))) {
    toast(`「${name}」はすでにあります`);
    return false;
  }
  await saveGroup({ id: f.id, name, parent: f.parent || null, hidden: f.hidden, cats: f.cats });
  return true;
}

Object.assign(views, {
  marks() {
    const n = new Map();
    for (const t of S.txs()) for (const m of t.marks) n.set(m, (n.get(m) || 0) + 1);
    const at = (id) =>
      [...S.categories().flatMap((c) => [c, ...c.genres, ...c.genres.flatMap((g) => g.subs)])]
        .filter((x) => x.marks?.includes(id))
        .map((x) => x.name)
        .join('・');
    return h`${head('集計タグ', 'settings')}<p class="note">カテゴリの分け方はそのままで、「税金」「旅行」のように横断して集計できます。カテゴリに付けると、その下のこれまでとこれからの記録すべてに付きます。記録1件ずつの付け外しは、記録の編集画面でできます。</p>
      <section class="card"><header><h2>集計タグ</h2><button class="btn sm" data-a="mk-new">追加</button></header>${S.groups().length ? h`<div class="rows">${S.groups().map((g) => h`<button class="row ${g.hidden ? 'dim' : ''} ${g.parent ? 'kid' : ''}" data-a="mk-edit" data-id="${g.id}"><span class="mid"><span class="t">#${g.name}${g.hidden ? '（入力に出さない）' : ''}</span>${g.parent && !at(g.id) ? '' : h`<span class="s">${at(g.id) || 'カテゴリには付いていません'}</span>`}</span><span class="amt num"><small>${n.get(g.id) || 0}件</small></span></button>`)}</div>` : h`<p class="sub">まだありません。</p>`}</section>`;
  },
});

Object.assign(sheets, {
  // 集計タグの名前と、付けるカテゴリ
  group(f) {
    const tops = S.groups().filter((g) => !g.parent && g.id !== f.id),
      kids = S.groups().filter((g) => f.id && g.parent === f.id);
    const row = (n, level, up) => {
      const on = f.cats.has(n.id),
        kids = n.kids.length > 0,
        open = f.open.has(n.id);
      return h`<div class="mk-row" style="--lv:${level}"><button class="row pick" data-a="mk-cat" data-id="${n.id}" role="checkbox" aria-checked="${String(on || up)}" ${up && 'disabled'}><span class="ck" aria-hidden="true"></span><span class="mid"><span class="t">${level ? '' : `${n.icon} `}${n.name}</span></span></button>${kids ? h`<button class="btn sm" data-a="mk-open" data-id="${n.id}" aria-expanded="${String(open)}">${open ? '閉じる' : '中を見る'}</button>` : ''}</div>${open ? n.kids.map((k) => row(k, level + 1, up || on)) : ''}`;
    };
    return shell(
      `${f.parent ? '個別のタグ' : '集計タグ'}を${f.id ? '編集' : '追加'}`,
      h`${field('名前', h`<input data-f="name" value="${f.name}" placeholder="${f.parent ? '例: 1号車、京都旅行' : '例: 税金'}" ${f.id ? '' : raw('autofocus')}>`)}${tops.length && !kids.length ? field('親のタグ', h`<select data-f="parent" data-redraw>${option('', 'なし', f.parent)}${tops.map((g) => option(g.id, `#${g.name}`, f.parent))}</select>`) : ''}${field('表示', h`<span style="display:flex;align-items:center;gap:10px"><input type="checkbox" data-f="hidden" ${f.hidden && 'checked'}>入力画面に出さない</span>`)}${f.parent ? h`<p class="sub" style="margin-top:10px">この個別のタグを付けた記録は、「#${groupName(f.parent)}」にも自動で数えます。削除すると、「#${groupName(f.parent)}」だけが付いた記録になります。</p>` : ''}${f.id && !f.parent ? h`<h2 style="margin:18px 0 4px">個別のタグ</h2><p class="sub">車1台ずつ、旅行1回ずつのように、「#${f.name}」の中を分けて集計できます。${kids.length ? `今は${kids.map((k) => k.name).join('・')}があります。` : ''}</p><button class="btn sm" style="margin-top:10px" data-a="mk-new" data-id="${f.id}">個別のタグを追加</button>` : ''}<h2 style="margin:18px 0 4px">付けるカテゴリ</h2><p class="sub">選んだカテゴリの下にある、これまでとこれからの記録すべてに付きます。選ばずに、記録1件ずつに付けることもできます。</p><div class="rows">${S.categories().map((c) => row(S.node(c.id), 0, false))}</div>`,
      f.id &&
        h`<div class="sh-foot"><button class="btn danger" data-a="mk-del">削除</button><button class="btn pri" data-a="submit">保存</button></div>`,
    );
  },
});

Object.assign(submits, {
  async group(f) {
    if (!(await saveGroupForm(f))) return;
    if (f.back) {
      render(true);
      return actions['mk-edit']({ id: f.back });
    }
    return f.id ? true : 'top';
  },
});

Object.assign(actions, {
  // 個別のタグを足すときは、開いている親のタグの変更を先に保存し、足したあとに親の画面へ戻る
  'mk-new': async (d) => {
    if (d.id && !(await saveGroupForm(form))) return;
    openSheet({ kind: 'group', name: '', back: d.id, parent: d.id || '', hidden: false, cats: new Set(), open: new Set() });
  },
  'mk-edit': (d) => {
    const has = (n) => !!n.marks?.includes(d.id),
      cats = new Set(),
      open = new Set();
    const walk = (n) => {
      if (has(n)) {
        cats.add(n.id);
        n.path.slice(0, -1).forEach((x) => open.add(x));
      }
      n.kids.forEach(walk);
    };
    S.categories().forEach((c) => walk(S.node(c.id)));
    const g = S.groups().find((x) => x.id === d.id);
    openSheet({ kind: 'group', id: d.id, name: g.name, parent: g.parent || '', hidden: !!g.hidden, cats, open });
  },
  'mk-cat': (d) => {
    form.cats.has(d.id) ? form.cats.delete(d.id) : form.cats.add(d.id);
    drawSheet();
  },
  'mk-open': (d) => {
    form.open.has(d.id) ? form.open.delete(d.id) : form.open.add(d.id);
    drawSheet();
  },
  'mk-del': async () => {
    const { id } = form,
      name = groupName(id),
      undo = await removeGroup(id);
    closeSheet();
    render(true);
    toastUndo(`集計タグ「${name}」を削除しました。記録は残っています`, undo);
  },
});
