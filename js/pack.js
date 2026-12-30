// 保存と受け渡しのファイルの形と、未保存の変更の調べ方
import { upgrade } from './legacy.js';
import { sameData } from './lib.js';

// ---------- 未保存の変更 ----------
// 数え方や見せ方を切り替えるだけの設定（立替払い、仕送り、証券会社との取引、年の区切り、ホームの表示）。記録は変わらないので、未保存の変更に数えない。ファイルにはこれまでどおり入れる
const VIEW_ONLY = new Set(['setting-lentCash', 'setting-giftOut', 'setting-brokerOut', 'setting-yearType', 'setting-home']);
export const isUnsaved = (r) => !!r.dirty && !VIEW_ONLY.has(r.id);
// add: 追加, edit: 変更, del: 削除, same: 変えたあとで元に戻したもの。
// base は最後に保存したときの内容。この仕組みより前の変更には base がないので、作った日時から追加か変更かを決める
export function changeKind({ kind, data, deleted, base }, savedAt) {
  const gone = (d, del) => !!del || !!d.into;
  if (base === undefined)
    return gone(data, deleted) ? (data.twin ? 'join' : 'del') : kind === 'tx' && (!savedAt || data.createdAt > savedAt) ? 'add' : 'edit';
  const had = !!base && !gone(base.data, base.deleted),
    has = !gone(data, deleted);
  return has ? (!had ? 'add' : sameData(base.data, data) ? 'same' : 'edit') : had ? (data.twin && !deleted ? 'join' : 'del') : 'same';
}

// ---------- MacとiPhoneの受け渡しファイル ----------
const KINDS = ['tx', 'tag', 'account', 'category', 'budget', 'recurring', 'reminder', 'setting', 'income', 'source', 'asset', 'move'];
// 版2からタグの形、版3から3階層、版4から集計タグ、版5から個別の集計タグ、版6から払い戻しの印（refund: wait=払い戻しあり。今の画面では「立替払い」。以前の done=済みも、同じ印として読む）。版7から毎月の入力のリマインド。版8から収入（income）と、資産・借金（asset）とその動き（move）。版9から、立替の払い戻しを収入ではなく動き（move の refund）にし、自分で足した収入の種類（source）を持つ。版10から「出入りだけ」の印（flow）。版11から、まだ払っていない支出（due）と、その支払い（move の pay・waive）。版12から、借金の借り足し（move の more）。版13から、収入のカテゴリも大・中・小のタグ（type が earn）。版14から、NISAの枠（acct の nisaG・nisaT）と、株数だけが増えた記録（move の shares）。版15から、債券の買い足し（預けたお金に付く move の more）。更新前のアプリは新しい版を読み込まずに更新を案内するので、古い形に戻ることはない
export const packRecords = (records, from, createdAt = Date.now()) =>
  JSON.stringify({
    app: 'kakeibo',
    version: 15,
    from,
    createdAt,
    records: records.map(({ id, kind, data, updatedAt, deleted }) => ({ id, kind, data, updatedAt, deleted: !!deleted })),
  });
export function unpackRecords(text) {
  let j;
  try {
    j = JSON.parse(text);
  } catch {
    j = null;
  }
  if (j?.app !== 'kakeibo' || !Array.isArray(j.records)) throw new Error('家計簿の受け渡しファイルではありません');
  if (![1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15].includes(j.version))
    throw new Error('新しい版で作られたファイルです。アプリを更新してから読み込んでください');
  const ok = (r) =>
    r &&
    typeof r.id === 'string' &&
    r.id &&
    r.id.length <= 200 &&
    KINDS.includes(r.kind) &&
    r.data &&
    typeof r.data === 'object' &&
    !Array.isArray(r.data) &&
    Number.isSafeInteger(r.updatedAt) &&
    r.updatedAt >= 0;
  if (!j.records.every(ok)) throw new Error('ファイルの内容が壊れています。もう一度送ってください');
  return { ...j, records: upgrade(j.records) };
}
// 同じ記録は更新時刻が新しい方を残す。何度読み込んでも、どの順でも結果は同じ
export const newerRecords = (incoming, current) =>
  incoming.filter((r) => {
    const c = current.get(r.id);
    return !c || r.updatedAt > c.updatedAt;
  });

// ファイルには残っていて、今の端末では消したことになっている記録。消したほうが新しいので、読み込むだけでは戻らない
export const goneRecords = (incoming, current) =>
  incoming.filter((r) => {
    const c = current.get(r.id);
    return !r.deleted && !!c?.deleted && r.updatedAt <= c.updatedAt;
  });
// 収支や資産の記録か。カテゴリや設定は数えない
export const isEntry = (r) => !r.deleted && ['tx', 'income', 'asset', 'move'].includes(r.kind);

// 今の内容(current)を、ファイルの内容(then)に戻すのに必要な変更
export function rollbackChanges(then, current) {
  const ids = new Set(then.map((r) => r.id)),
    item = (r, deleted) => ({ id: r.id, kind: r.kind, data: r.data, deleted });
  const same = (a, b) =>
    !!a.deleted === !!b.deleted &&
    (a.deleted || JSON.stringify(Object.entries(a.data).sort()) === JSON.stringify(Object.entries(b.data).sort()));
  return [
    ...then.filter((r) => !current.has(r.id) || !same(current.get(r.id), r)).map((r) => item(r, !!r.deleted)),
    ...[...current.values()].filter((r) => !ids.has(r.id) && !r.deleted).map((r) => item(r, true)),
  ];
}
