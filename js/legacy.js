// 以前の形の記録の読み替え。端末に残っている記録、これまでに保存したファイル、もう一方の端末からのファイルを読むために使う。
// ここにあるものは消さない。新しい記録を、ここの形で書くことはない
import { EARN_KINDS } from './tags.js';

// 前の版で「そのほか」を選んだ記録。新しくは選べないが、記録はそのまま残して見られるようにする
export const OLD_FORM = {
  form: 'そのほか',
  name: '前の「そのほか」',
  icon: '🏦',
  color: 0,
  out: 'oldlend',
  outName: '前の「そのほか」',
  back: 'oldback',
  backName: '前の「そのほか」から戻った分',
  old: true,
};
// 以前の形（大カテゴリの中に genres を入れ、記録が categoryId・genreId を持つ）を、タグの形にする。
// 更新時刻はそのまま引き継ぐので、どの端末で変換しても同じ結果になる
const isOldForm = (r) =>
  r.kind === 'category' ||
  ((r.kind === 'tx' || r.kind === 'recurring' || r.kind === 'reminder') && ('categoryId' in r.data || 'genreId' in r.data));
// 印がなかったころの借金は、どれも貸与型の奨学金だった（本人に確認済み）。印のない版が使われなくなる日より前のものだけを移す
const LOAN_BEFORE = Date.parse('2027-01-01T00:00:00+09:00');
const loanForm = (r) =>
  r.kind === 'asset' && !r.deleted && r.data.type === 'debt' && r.data.loan === undefined && (r.data.createdAt || 0) < LOAN_BEFORE
    ? { ...r, data: { ...r.data, loan: 'auto' } }
    : r;
// 1段だけだったころの収入の種類（salary など）を、今のタグのIDの並びにする。自分で足した種類は、それ自体が大カテゴリ
const earnTags = (type) => {
  const id = EARN_KINDS[type] || type;
  return !id ? [] : id === EARN_KINDS[type] && id.includes('-') ? [id.split('-')[0], id] : [id];
};
// 1段だけだったころの記録を、タグの形にする。更新時刻はそのままなので、どの端末で変換しても同じ結果になる
function earnForm(r) {
  if (r.kind === 'source')
    return {
      ...r,
      kind: 'tag',
      data: { type: 'earn', name: r.data.name, icon: r.data.icon, color: 17, order: 50, hidden: false, parent: null },
    };
  if (r.kind !== 'income' || r.data.tags) return r;
  const { type, ...data } = r.data;
  return { ...r, data: { ...data, tags: earnTags(type) } };
}
// 以前の形の収入（type が income の tx）・口座・予算と、月の開始日の設定は使わないので、入っていても読み飛ばす。今の収入は、種類が income の別の記録
export function upgrade(records) {
  const isIncome = (r) => (r.kind === 'category' || r.kind === 'tag') && r.data.type === 'income';
  const income = new Set(records.filter(isIncome).map((r) => r.id));
  const unused = (r) =>
    r.id === 'setting-startDay' ||
    r.kind === 'account' ||
    r.kind === 'budget' ||
    isIncome(r) ||
    (r.kind === 'tag' && income.has(r.data.parent)) ||
    ((r.kind === 'tx' || r.kind === 'recurring') && r.data.type && r.data.type !== 'payment');
  const parent = new Map(records.filter((r) => r.kind === 'category').flatMap((r) => (r.data.genres || []).map((g) => [g.id, r.id])));
  return records.flatMap((r) => {
    if (unused(r)) return [];
    if (r.kind === 'income' && r.data.type === 'refund') return [{ ...r, kind: 'move' }];
    if (r.kind === 'income' || r.kind === 'source') return [earnForm(r)];
    if (r.kind === 'asset') return [loanForm(r)];
    if ('fromAccountId' in r.data || 'toAccountId' in r.data) {
      const { fromAccountId, toAccountId, ...data } = r.data;
      r = { ...r, data };
    }
    if (!isOldForm(r)) return [r];
    if (r.kind === 'category') {
      const { genres = [], ...data } = r.data,
        tag = (id, { marks, ...d }) => ({ ...r, id, kind: 'tag', data: { ...d, ...(marks?.length && { marks }) } });
      return [
        tag(r.id, { ...data, parent: null }),
        ...genres.flatMap((g, order) => [
          tag(g.id, { name: g.name, parent: r.id, order, marks: g.marks }),
          ...(g.subs || []).map((x, k) => tag(x.id, { name: x.name, parent: g.id, order: k, marks: x.marks })),
        ]),
      ];
    }
    const { categoryId, genreId, subId, own = [], off = [], ...data } = r.data;
    return [
      {
        ...r,
        data: {
          ...data,
          tags: [categoryId, (parent.get(genreId) ?? categoryId) === categoryId && genreId, subId, ...own].filter(Boolean),
          ...(off.length && { off }),
        },
      },
    ];
  });
}
const FIRST = [2, 3, 1, 4, 5, 6, 7, 8, 1, 3, 7, 4, 5, 6, 8, 2, 5, 3, 4, 1, 6];
// seed.json の色は変えず、端末ごとに中身が食い違わないようにして、表示だけを読み替える。
// 最初に付いていた色のままなら、新しい色で表示する。記録は書き換えないので、自分で選んだ色は変わらず、未保存の変更も増えない
export const colorOf = (id, color) => {
  const n = /^k\d+$/.test(id) ? Number(id.slice(1)) : 0;
  return n && FIRST[n - 1] === color ? n + 10 : color;
};
