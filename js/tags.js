// カテゴリと集計タグ。用意した構成と、記録に付いたタグの読み方
import { nameKey, sameData } from './lib.js';
import { plain } from './tidytext.js';

// ---------- タグ ----------
// 大・中・小カテゴリはどれも同じ「タグ」。記録は付いているタグのIDの一覧（tags）だけを持つ。
//   大カテゴリ: { name, type, icon, color, order, hidden, parent: null }
//   中カテゴリ: { name, order, parent: 大カテゴリのID }
//   小カテゴリ: { name, order, parent: 中カテゴリのID }
//   集計タグ: { name, group: true, order, parent: null }。分類とは別に、横断して集計するためのタグ
//     parent を別の集計タグにすると、その下の個別のタグになる（例: 「車」の下の1台ずつ）。個別のタグが付いた記録は、親のタグにも数える
// 集計タグは、カテゴリのタグの marks に付けるとその下の記録すべてに、記録の tags に入れるとその記録だけに付く。
// カテゴリから付いた集計タグを1つの記録だけ外すときは、記録の off に入れる。
// 統合・削除したタグには into（代わりのタグのIDの一覧。空なら親だけを残す）を付ける。
// 記録は書き換えずに読むときに置き換えるので、別の端末からあとで届いた記録も同じ扱いになる。

// ---------- 収入のカテゴリ ----------
// 支出と同じ大・中・小のタグで、大カテゴリの type を earn にする（以前の、使わなくなった収入のカテゴリは income）
// 奨学金の貸与型。選ぶと収入ではなく借金として記録し、借金のほうに loan の印を付ける
export const LOAN_ID = 'n05-2';
// 仕送り。設定で、収入の合計に含めるかを選べる
export const GIFT_ID = 'n06';
const top = (id, order, name, icon, color, genres = []) => ({
  id,
  kind: 'category',
  data: { type: 'earn', name, icon, color, order, hidden: false, genres },
});
export const EARNS = [
  top('n01', 0, '勤労収入', '💼', 23, [
    { id: 'n01-1', name: '給与' },
    { id: 'n01-2', name: '賞与' },
    { id: 'n01-3', name: '手当' },
  ]),
  top('n02', 1, '金融収入', '🏦', 30, [
    { id: 'n02-1', name: '利息' },
    { id: 'n02-2', name: '配当・分配金' },
  ]),
  top('n03', 2, '公的給付', '🏛️', 21, [{ id: 'n03-1', name: '特別給付金' }]),
  top('n04', 3, '保険金', '🛡️', 29, [
    {
      id: 'n04-1',
      name: '海外旅行保険',
      subs: [
        { id: 'n04-1-1', name: '治療費用' },
        { id: 'n04-1-2', name: '遅延見舞金' },
      ],
    },
  ]),
  top('n05', 4, '奨学金', '🎓', 26, [
    { id: 'n05-1', name: '給付型' },
    { id: LOAN_ID, name: '貸与型' },
  ]),
  top(GIFT_ID, 5, '仕送り', '📮', 27),
];
export const INTEREST = 'n02-1';
// 入力の説明などを変える収入の種類と、そのカテゴリ
export const EARN_KINDS = { salary: 'n01-1', bonus: 'n01-2', interest: INTEREST, dividend: 'n02-2', benefit: 'n03' };
export const earnKind = (ids) => Object.keys(EARN_KINDS).find((k) => ids.includes(EARN_KINDS[k])) || '';
// tags: タグのID → 中身。画面で使う形（大カテゴリの一覧と、記録ごとの大・中・小カテゴリ）を作る
export function tagView(tags) {
  // 下の階層のタグほど詳しいので、いちばん下のタグだけで分類が決まる
  const depth = (id) => {
    let n = 0;
    for (let t = tags.get(id); t && n < 5; t = tags.get(t.parent)) n++;
    return n;
  };
  const isGroup = (id) => !!tags.get(id)?.group;
  const deepest = (ids) => ids.filter((x) => tags.has(x) && !isGroup(x)).reduce((a, x) => (a && depth(a) >= depth(x) ? a : x), null);
  // タグの今の位置を、大カテゴリからのIDの並びで返す
  const place = (id, seen = new Set(), via = 0) => {
    const t = tags.get(id);
    if (!t || via > 20) return [];
    if (t.into && !seen.has(id)) return place(deepest(t.into) ?? t.parent, seen.add(id), via + 1);
    if (!t.parent) return t.type ? [id] : [];
    const up = place(t.parent, seen, via + 1);
    return up.length && up.length < 3 ? [...up, id] : up;
  };
  const paths = new Map([...tags.keys()].map((id) => [id, place(id)])),
    nodes = new Map();
  for (const [id, path] of paths) if (path.at(-1) === id) nodes.set(id, { ...tags.get(id), id, path, kids: [] });
  for (const n of nodes.values()) if (n.path.length > 1) nodes.get(n.path.at(-2))?.kids.push(n);
  // 1つにまとめた同じ名前のタグ（twin あり）は、残したほうのタグに読み替える
  const twinOf = (id) => {
    for (let n = 0; n < 20 && tags.get(id)?.twin; n++) [id] = tags.get(id).into;
    return id;
  };
  for (const n of nodes.values()) if (n.marks) n.marks = [...new Set(n.marks.map(twinOf))];
  const byOrder = (a, b) => (a.order ?? 0) - (b.order ?? 0);
  for (const n of nodes.values()) n.kids.sort(byOrder);
  const brief = ({ id, name, marks }) => ({ id, name, ...(marks && { marks }) });
  const cats = [...nodes.values()]
    .filter((n) => n.path.length === 1)
    .sort(byOrder)
    .map(({ kids, path, into, ...c }) => ({ ...c, genres: kids.map((g) => ({ ...brief(g), subs: g.kids.map(brief) })) }));
  // いちばん下のタグの今の親をたどって決める。カテゴリを移したあと、記録に前の親のタグが残っていても食い違わない。
  // 分類は1つの記録に1通りだけなので、集計で同じ金額を二重に数えることもない
  const classify = (list = []) => {
    const [categoryId = null, genreId = null, subId = null] = paths.get(deepest(list)) || [];
    return { categoryId, genreId, subId };
  };
  // 消した個別のタグ（into あり）は親のタグとして数える
  const groupOf = (id) => {
    for (let n = 0; n < 20; n++) {
      const t = tags.get(id);
      if (!t?.group) return null;
      if (!t.into) return id;
      [id] = t.into;
    }
    return null;
  };
  const over = (id) => groupOf(tags.get(id)?.parent);
  const tops = [],
    under = new Map();
  for (const [id, t] of tags)
    if (t.group && !t.into) {
      const g = { ...t, id, parent: over(id) };
      if (g.parent) under.set(g.parent, [...(under.get(g.parent) || []), g]);
      else tops.push(g);
    }
  const groups = tops.sort(byOrder).flatMap((g) => [g, ...(under.get(g.id) || []).sort(byOrder)]);
  const uniq = (ids) => [...new Set(ids.map(groupOf).filter(Boolean))],
    withOver = (ids) => uniq(ids.flatMap((id) => [over(id), id]));
  // カテゴリの並びから付く集計タグ。rawMarks はカテゴリに直接付けた分だけ、marksOn は親のタグも含む
  const rawMarks = (path) => uniq(path.flatMap((id) => nodes.get(id)?.marks || [])),
    marksOn = (path) => withOver(rawMarks(path));
  const effective = (path, own, off) =>
    withOver([...rawMarks(path), ...own].filter((x) => !off.includes(x))).filter((x) => !off.includes(x));
  // 統合・削除したカテゴリに付いていた集計タグ。記録に古いタグが残っている間も失わない
  const left = new Map(),
    leftOf = (id) => {
      if (!left.has(id)) {
        const out = [],
          seen = new Set();
        for (let x = id, t = tags.get(x); t && !seen.has(x); t = tags.get(x)) {
          seen.add(x);
          if (t.into && !nodes.has(x)) {
            out.push(...(t.marks || []));
            x = deepest(t.into) ?? t.parent;
          } else x = t.parent;
        }
        left.set(id, out);
      }
      return left.get(id);
    };
  // 記録に付いている集計タグ。own は記録に直接付いた分、marks はカテゴリから付いた分も合わせたもの
  const marksOf = (list = [], skip = []) => {
    const off = [...new Set(skip.map(twinOf))];
    const own = uniq([...list, ...leftOf(deepest(list))]);
    return { own, off, marks: effective(Object.values(classify(list)).filter(Boolean), own, off) };
  };
  return { cats, nodes, classify, groups, rawMarks, marksOn, effective, marksOf, twinOf };
}
// 同じ親の下にある同じ名前のタグ（MacとiPhoneで別々に作ったものなど）を1つにまとめるための変更を返す。
// 残すほうはIDだけで決めるので、どの端末でまとめても同じ結果になる。記録に付いたタグは書き換えず、into で読み替える
export function joinTwins(recs) {
  const live = [...recs.values()].filter((r) => r.kind === 'tag' && !r.deleted),
    tags = new Map(live.map((r) => [r.id, r.data])),
    changed = new Set(),
    set = (id, data) => {
      tags.set(id, data);
      changed.add(id);
    };
  const rank = (id) => `${/^[kmn]\d/.test(id) ? 0 : 1}${id}`,
    first = tagView(new Map(tags)); // 用意した構成のタグを優先して残す
  let view = tagView(tags);
  // まとめたことを知らない端末で、残すはずのタグだけが消されていたら、まとめたほうを元のタグに戻す
  for (const [id, t] of tags) {
    const to = t.twin && recs.get(t.into[0]),
      gone = to && (to.deleted || (to.data.into && !to.data.twin));
    if (gone && !to.data.took?.includes(id)) {
      const { into, twin, ...data } = t;
      set(id, data);
    }
  }
  if (changed.size) view = tagView(tags);
  // 親をまとめると、その下にも同じ名前が並ぶことがあるので、なくなるまで繰り返す
  for (let more = true; more;) {
    more = false;
    const same = new Map(),
      add = (type, parent, { id, name }) => {
        const k = JSON.stringify([type, parent || null, nameKey(name)]);
        same.set(k, [...(same.get(k) || []), id]);
      };
    view.groups.forEach((g) => add('group', g.parent, g));
    for (const n of view.nodes.values())
      if (/^[kn]\d|^src-|^(g-)?[\da-f]{8}-/.test(n.id)) add(tags.get(n.path[0])?.type === 'earn' ? 'earn' : 'cat', n.path.at(-2), n); // 以前の構成のカテゴリは対象にしない
    for (const ids of same.values()) {
      if (ids.length < 2) continue;
      more = true;
      const [keep, ...rest] = ids.sort((a, b) => (rank(a) < rank(b) ? -1 : 1)),
        all = ids.map((id) => tags.get(id)),
        marks = [...new Set(all.flatMap((t) => t.marks || []))];
      const data = { ...tags.get(keep), ...(marks.length && { marks }) };
      if (data.hidden && !all.every((t) => t.hidden)) data.hidden = false;
      if (!sameData(data, tags.get(keep))) set(keep, data);
      rest.forEach((id) => set(id, { ...tags.get(id), into: [keep], twin: true }));
    }
    if (more) view = tagView(tags);
  }
  if (!changed.size) return [];
  // 1件だけ外してあった集計タグ（off）は、まとめる前に数えていた分が外れないように直す
  const offs = [...recs.values()]
    .filter((r) => !r.deleted && r.data.off?.some((x) => changed.has(x) || view.twinOf(x) !== x))
    .flatMap((r) => {
      const had = new Set(first.marksOf(r.data.tags, r.data.off).marks.map(view.twinOf)),
        off = [...new Set(r.data.off.map(view.twinOf))].filter((x) => !had.has(x));
      return sameData({ off }, { off: r.data.off }) ? [] : [{ id: r.id, kind: r.kind, data: { ...r.data, off } }];
    });
  return [...[...changed].map((id) => ({ id, kind: 'tag', data: tags.get(id) })), ...offs];
}

// ---------- 大カテゴリの色 ----------
// 色の番号は style.css の --c○。11〜31 は用意した大カテゴリ k01〜k21 の色で、1〜8 は以前の色
export const COLORS = Array.from({ length: 21 }, (_, i) => i + 11);
// 新しい大カテゴリには、まだ使っていない色を付ける
export const freeColor = (cats) => COLORS.find((n) => !cats.some((c) => c.color === n)) ?? COLORS[cats.length % COLORS.length];

// 会社から後で払い戻される、出張の交通費（k10-1）・宿泊費（k10-2）・参加費（k10-3）
export const refundByDefault = (t) => ['k10-1', 'k10-2', 'k10-3'].includes(t.genreId);

// 集計タグの表示名。個別のタグが付いていれば「車 › 1号車」のように親とまとめ、親だけの分は省く
export const markLabels = (groups, sep = ' › ') => {
  const by = new Map(groups.map((g) => [g.id, g]));
  return (marks) =>
    marks
      .map((x) => by.get(x))
      .filter((g) => g && !marks.some((x) => by.get(x)?.parent === g.id))
      .map((g) => (by.has(g.parent) ? `${by.get(g.parent).name}${sep}${g.name}` : g.name));
};
// 用意した構成にあとから足したカテゴリと集計タグのうち、この端末にまだないもの。
// 本人が消したものは記録（deleted）が残っているので戻さない。同じ場所に同じ名前のものを自分で作ってあれば足さない
export function templateAdditions(template, recs) {
  const tags = [...recs.values()].filter((r) => r.kind === 'tag' && !r.deleted);
  const old = !tags.some((r) => /^k\d+$/.test(r.id)); // まだ以前の構成。収入のカテゴリだけを足す
  const spot = (r) => JSON.stringify([!!r.data.group, r.data.parent || null, r.data.name, r.data.type === 'earn']),
    taken = new Map(tags.map((r) => [spot(r), r.id])),
    to = new Map();
  // 自分で作った同じ名前のカテゴリがあれば、その下に中カテゴリを足す
  return template
    .filter((r) => !old || /^n\d/.test(r.id))
    .flatMap((r) => {
      if (to.has(r.data.parent)) r = { ...r, data: { ...r.data, parent: to.get(r.data.parent) } };
      const id = recs.has(r.id) ? null : taken.get(spot(r));
      if (id) to.set(r.id, id);
      return id || recs.has(r.id) ? [] : [r];
    });
}
// 名前の並びから今あるカテゴリをたどる。ない分は missing に名前が残る
export function findPath(cats, path) {
  const found = [];
  let kids = cats;
  for (const name of path) {
    const n = kids.find((x) => plain(x.name) === plain(name));
    if (!n) break;
    found.push(n);
    kids = n.genres || n.subs || [];
  }
  return { ids: found.map((n) => n.id), names: found.map((n) => n.name), missing: path.slice(found.length) };
}
