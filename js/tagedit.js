// カテゴリと集計タグの移動・統合・削除と、まとめての付け替え。変更は1回で書き込み、元に戻す関数を返す
import { all, categories, earns, groups, live, marksOn, node, pathOf, put, recs, txs, uid, view } from './store.js';
import { findPath, freeColor, joinTwins } from './tags.js';
import { tidyKey } from './tidytext.js';

// ---------- カテゴリの統合・削除 ----------
const tagRec = (id, data) => ({ id, kind: 'tag', data: { ...recs.get(id).data, ...data } });
// 変更を保存し、元に戻すための関数を返す
export async function change(raw) {
  // タグを消すときは、そこにまとめてあったタグも一緒に消えることを書いておく（joinTwins を参照）
  const twins = raw.some((r) => r.kind === 'tag') ? all('tag').filter((t) => t.twin) : [];
  const some = raw.map((r) => {
    const took = r.deleted || (r.data?.into && !r.data.twin) ? twins.filter((t) => view().twinOf(t.id) === r.id).map((t) => t.id) : [];
    return took.length ? { ...r, data: { ...r.data, took } } : r;
  });
  // 名前が重なってまとまるタグも、元に戻せるように含める
  const after = new Map(recs);
  some.forEach((r) => after.set(r.id, r));
  const list = [...new Map([...some, ...joinTwins(after)].map((r) => [r.id, r])).values()];
  const old = list.map(({ id, kind, data }) => {
    const r = recs.get(id);
    return r ? { id, kind, data: r.data, deleted: r.deleted } : { id, kind, data, deleted: true };
  });
  await put(list);
  // 変更したあとに直した記録は、元に戻すときに巻き込まない
  const at = new Map(list.map(({ id }) => [id, recs.get(id)?.updatedAt]));
  return () => put(old.filter(({ id }) => recs.get(id)?.updatedAt === at.get(id)));
}
// 記録に直接付けた集計タグは残し、カテゴリから付く分は新しいカテゴリに従う。
// 記録ごとに移し先を選んだものだけは、記録のタグを付け替える。picks: 記録のID → [大, 中, 小カテゴリ]
export const retag = (picks = new Map()) =>
  [...picks]
    .filter(([id]) => live(id))
    .map(([id, path]) => {
      const { data } = recs.get(id);
      return { id, kind: recs.get(id).kind, data: { ...data, tags: [...path.filter(Boolean), ...view().marksOf(data.tags).own] } };
    });
// カテゴリを移動・統合・削除する。
//   under: 名前のまま、このカテゴリの下に移す（同じ名前があればまとめる）
//   into: このカテゴリにまとめて消す。keepKids なら、下のカテゴリは into の下に残す
//   どちらもなければ、下のカテゴリごと削除だけ行う
// まとめて移すときは、これまで付いていた集計タグが外れないように、移動元から受け継いでいた分をそのカテゴリに付ける
export function relocate(id, { under, into, keepKids }, picks) {
  const keepMarks = (n, dest, own) => {
    const has = marksOn(dest.path),
      all = [
        ...new Set([
          ...view()
            .rawMarks(n.path.slice(0, -1))
            .filter((x) => !has.includes(x)),
          ...(n.marks || []).filter((x) => own || !has.includes(x)),
        ]),
      ];
    return all.length || n.marks ? { marks: all } : {};
  };
  const list = new Map(),
    next = new Map(),
    set = (n, data) => list.set(n.id, tagRec(n.id, data));
  const order = (p) => {
    const o = next.get(p.id) ?? (p.kids.at(-1)?.order ?? -1) + 1;
    next.set(p.id, o + 1);
    return o;
  };
  const merge = (n, to, keep) => {
    set(n, { into: [to.id], ...keepMarks(n, to, false) });
    n.kids.forEach((k) => (keep ? put1(k, to) : merge(k, to, false)));
  };
  const put1 = (n, p) => {
    const dup = p.kids.find((x) => x.id !== n.id && x.name === n.name);
    if (dup) merge(n, dup, true);
    else set(n, { parent: p.id, order: order(p), ...keepMarks(n, p, true) });
  };
  const n = node(id);
  if (under) put1(n, node(under));
  else if (into) merge(n, node(into), keepKids);
  else {
    const drop = (x) => {
      list.set(x.id, { ...tagRec(x.id), deleted: true });
      x.kids.forEach(drop);
    };
    drop(n);
  }
  return change([...list.values(), ...retag(picks)]);
}
// ---------- 集計タグ ----------
// 名前と、付けるカテゴリ（cats: カテゴリのIDの集まり）をまとめて保存する
// parent: 親の集計タグ。hidden: 入力画面に出さない（手放した車など）
export function saveGroup({ id = `t-${uid()}`, name, parent = null, hidden = false, cats }) {
  const old = recs.get(id)?.data,
    data = { ...(old || { group: true, order: Math.max(-1, ...groups().map((g) => g.order ?? 0)) + 1 }), name, parent };
  if (hidden) data.hidden = true;
  else delete data.hidden;
  const list = [{ id, kind: 'tag', data }];
  for (const n of view().nodes.values()) {
    const had = (n.marks || []).includes(id),
      has = cats.has(n.id);
    if (had !== has) list.push(tagRec(n.id, { marks: has ? [...(n.marks || []), id] : n.marks.filter((x) => x !== id) }));
  }
  return change(list);
}
// 個別のタグを消したときは、記録もカテゴリも親のタグに数え続ける。親を消したときは、個別のタグを単独のタグとして残す
export function removeGroup(id) {
  const all = groups(),
    { parent } = all.find((g) => g.id === id);
  return change(
    parent
      ? [tagRec(id, { into: [parent] })]
      : [{ ...tagRec(id), deleted: true }, ...all.filter((g) => g.parent === id).map((g) => tagRec(g.id, { parent: null }))],
  );
}
// 一覧の行に当たる今の記録。一覧を作ったあとにカテゴリを移していても、今の場所に読み替えて探す
export function tidyMatches() {
  const m = new Map();
  for (const t of txs()) {
    const k = tidyKey(t);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(t.id);
  }
  return (r) => m.get(tidyKey({ place: r.place, item: r.item, categoryId: pathOf(r.leaf).at(-1) })) || [];
}
// 名前の並び [大, 中, 小] からカテゴリをたどり、なければ作る。list: 今のカテゴリ、type・icon: 大カテゴリを作るときの種類と絵文字、order: 並び順
function maker(list, type, icon, order) {
  const made = [],
    cats = list.map((c) => ({ ...c, genres: c.genres.map((g) => ({ ...g, subs: [...g.subs] })) }));
  const find = (path) => {
    const { ids, missing } = findPath(cats, path);
    for (const name of missing) {
      const id = `g-${uid()}`,
        cat = cats.find((c) => c.id === ids[0]),
        up = ids.length > 1 ? cat.genres.find((g) => g.id === ids[1]) : cat,
        kids = up ? up.genres || up.subs : cats,
        color = up ? undefined : freeColor(cats),
        at = order(kids, made);
      made.push({
        id,
        kind: 'tag',
        data: up ? { name, parent: up.id, order: at } : { type, name, icon, color, hidden: false, order: at, parent: null },
      });
      kids.push({ id, name, ...(!up ? { color, genres: [] } : up === cat && { subs: [] }) });
      ids.push(id);
    }
    return ids;
  };
  return { made, find };
}
// 並びの最後に足すときの順番
const last = (kids, made) => Math.max(-1, ...kids.map((x) => (recs.get(x.id) || made.find((m) => m.id === x.id))?.data.order ?? 0)) + 1;
// changes: [{ ids: 記録のID, path: [大, 中, 小の名前] }]。ないカテゴリは作り、記録のタグと合わせて1回で書き込む
export function applyTidy(changes) {
  const { made, find } = maker(categories(), 'payment', '🏷️', last),
    picks = new Map();
  for (const { ids, path } of changes) {
    const to = find(path);
    ids.forEach((id) => picks.set(id, to));
  }
  return change([...made, ...retag(picks)]);
}
// 取り込んだ支出のカテゴリのうち、まだないものを作る記録と、名前の並びごとのIDを返す。paths: [[大, 中, 小の名前]]
export function spendMaker(paths) {
  const { made, find } = maker(categories(), 'payment', '🏷️', last);
  return { ids: paths.map(find), made };
}
// 取り込んだ収入のカテゴリのうち、まだないものを作る記録と、名前の並びごとのIDを返す。paths: [[大, 中, 小の名前]]
export function earnMaker(paths) {
  const { made, find } = maker(earns(), 'earn', '💰', (kids) => 100 + kids.length);
  return { ids: paths.map(find), made };
}
