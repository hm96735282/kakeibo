// 繰り返し、毎月の入力のリマインド、自動の書き出しの日付
import { addDays, addMonths, daysBetween, isDate, lastDay, pad, utc, weekday } from './lib.js';

// ---------- 繰り返し ----------
export function dueDates(rule, until) {
  const out = [],
    end = rule.end && rule.end < until ? rule.end : until;
  if (!rule.active || !isDate(rule.start)) return out;
  const push = (d) => {
    if (d >= rule.start && d <= end) out.push(d);
  };
  if (rule.freq === 'weekly' && rule.weekdays) {
    // 月曜〜金曜。祝日も含める
    for (let d = rule.start; d <= end; d = addDays(d, 1)) if (weekday(d) % 6) push(d);
  } else if (rule.freq === 'weekly') {
    let d = addDays(rule.start, (Number(rule.weekday) - weekday(rule.start) + 7) % 7);
    for (; d <= end; d = addDays(d, 7)) push(d);
  } else {
    let ym = rule.start.slice(0, 7);
    for (; `${ym}-01` <= end; ym = addMonths(ym, 1)) {
      const [y, m] = ym.split('-').map(Number);
      if (rule.freq === 'yearly' && m !== Number(rule.month)) continue;
      push(`${ym}-${pad(Math.min(Number(rule.day), lastDay(y, m)))}`);
    }
  }
  return out;
}
// 端末ごとに作っても重複しないよう、IDはルールと日付から決める。
// 更新時刻を対象日にして、後からの編集・削除が必ず優先されるようにする。
export function generateRecurring(rules, exists, until) {
  const out = [];
  for (const r of rules) {
    for (const date of dueDates(r, until)) {
      const id = `rec-${r.id}-${date}`;
      if (exists(id)) continue;
      const { type, amount, categoryId, genreId, subId, own, off, place, item, memo } = r;
      out.push({
        id,
        kind: 'tx',
        updatedAt: utc(date).getTime(),
        data: {
          type,
          amount,
          categoryId,
          genreId,
          subId,
          own,
          off,
          place,
          item,
          memo,
          date,
          recurringId: r.id,
          createdAt: utc(date).getTime(),
        },
      });
    }
  }
  return out;
}

// ---------- 毎月の入力のリマインド ----------
// 金額が毎月変わるものを、日にちが来たら入力するように知らせる。{ name, day, start: 'YYYY-MM', active, 分類やお店 }
// 入力した記録と「なし」にした印のIDは、項目と月から決める。どちらの端末で入力しても、受け渡したあとは1つになる
export const entryId = (id, ym) => `rem-${id}-${ym}`;
export const skipId = (id, ym) => `skip-${id}-${ym}`;
// まだ入力していない分。done は、記録か「なし」の印があるかを調べる関数
export function pendingReminders(list, done, now) {
  const out = [];
  for (const r of list) {
    if (!r.active) continue;
    for (let ym = r.start; `${ym}-01` <= now; ym = addMonths(ym, 1)) {
      const [y, m] = ym.split('-').map(Number),
        date = `${ym}-${pad(Math.min(Number(r.day), lastDay(y, m)))}`;
      if (date <= now && !done(entryId(r.id, ym)) && !done(skipId(r.id, ym))) out.push({ ...r, ym, date });
    }
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

// 自動の書き出しの期限。since（いちばん古い未保存の変更の日）から間隔がたった日になったら書き出す
export function exportDue(freq, since, now) {
  if (freq === 'weekly') return daysBetween(since, now) >= 7;
  if (freq === 'monthly') {
    const ym = addMonths(since.slice(0, 7), 1);
    return now >= [ym, since.slice(8)].join('-');
  }
  return now > since;
}
