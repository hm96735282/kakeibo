// 繰り返しと、毎月の入力のリマインド
import * as L from './lib.js';
import * as S from './store.js';
import { amountBox, baseOf, catMarks, common, markPicker, memoInput, padKeys } from './fields.js';
import { h, raw } from './html.js';
import { today, yen } from './lib.js';
import { actions, sheets, submits, views } from './registry.js';
import { render } from './screen.js';
import { confirmSheet, form, openSheet, shell } from './sheet.js';
import { blankTx, toForm } from './spend.js';
import { catIcon, curPeriod, field, head, mlabel, option, toast } from './ui.js';

// 曜日の選択肢「月曜〜金曜」。記録には weekday: 1 と weekdays: true で残す（前の版で読んでも、月曜の繰り返しとして動く）
const WEEKDAYS = 'mon-fri';
export const freqLabel = (r) =>
  r.freq === 'weekly'
    ? r.weekdays
      ? '毎週月曜〜金曜'
      : `毎週${'日月火水木金土'[r.weekday]}曜日`
    : `${r.freq === 'yearly' ? `毎年${r.month}月` : '毎月'}${Number(r.day) === 31 ? '末日' : `${r.day}日`}`;

Object.assign(views, {
  recurring() {
    const rs = S.recurring(),
      ms = S.reminders(),
      due = new Set(S.pending().map((r) => r.id)),
      place = (r) => {
        const n = S.node(r.subId || r.genreId || r.categoryId);
        return n ? n.path.map((x) => S.node(x).name).join(' › ') : '未分類';
      };
    return h`${head('繰り返し', 'settings')}
      <section class="card"><header><h2>自動で記録する</h2><button class="btn sm" data-a="rec-new">追加</button></header><p class="sub">家賃や定額サービスなど、金額が決まっているもの。その日が来ると、自動で記録します。</p>${
        rs.length
          ? h`<div class="rows">${rs.map((r) => {
              const c = S.catMap().get(r.categoryId);
              return h`<button class="row ${r.active ? '' : 'dim'}" data-a="rec-edit" data-id="${r.id}">${catIcon(c)}<span class="mid"><span class="t">${r.item || r.place || c?.name || '未分類'}</span><span class="s wrap">${place(r)}</span></span><span class="amt num">${yen(r.amount)}<small>${freqLabel(r)}</small>${r.active ? '' : h`<small>停止中</small>`}</span></button>`;
            })}</div>`
          : ''
      }</section>
      <section class="card"><header><h2>入力を知らせる</h2><button class="btn sm" data-a="rem-new">追加</button></header><p class="sub">電気料金や携帯電話料金など、金額が毎月変わるもの。その日が来ると、入力するまでホームに表示します。自動では記録しません。家計簿を閉じている間の通知はできません。</p>${ms.length ? h`<div class="rows">${ms.map((r) => h`<button class="row ${r.active ? '' : 'dim'}" data-a="rem-edit" data-id="${r.id}">${catIcon(S.catMap().get(r.categoryId))}<span class="mid"><span class="t">${r.name}</span><span class="s">${place(r)}</span></span><span class="amt"><small>毎月${Number(r.day) === 31 ? '末日' : `${r.day}日`}</small>${!r.active ? h`<small>停止中</small>` : due.has(r.id) ? h`<small class="refund">未入力あり</small>` : ''}</span></button>`)}</div>` : ''}</section>`;
  },
});

Object.assign(sheets, {
  rec(f) {
    return shell(
      f.id ? '繰り返しを編集' : '繰り返しを追加',
      h`${amountBox(f)}
      ${field(
        '頻度',
        h`<select data-f="freq" data-redraw>${[
          ['monthly', '毎月'],
          ['weekly', '毎週'],
          ['yearly', '毎年'],
        ].map(([v, l]) => h`<option value="${v}" ${v === f.freq && 'selected'}>${l}</option>`)}</select>`,
      )}
      ${f.freq === 'yearly' ? field('月', h`<select data-f="month">${Array.from({ length: 12 }, (_, i) => h`<option value="${i + 1}" ${Number(f.month) === i + 1 && 'selected'}>${i + 1}月</option>`)}</select>`) : ''}
      ${f.freq === 'weekly' ? field('曜日', h`<select data-f="weekday"><option value="${WEEKDAYS}" ${f.weekday === WEEKDAYS && 'selected'}>月曜〜金曜</option>${[...'日月火水木金土'].map((w, i) => h`<option value="${i}" ${Number(f.weekday) === i && 'selected'}>${w}曜日</option>`)}</select>`) : field('日', h`<select data-f="day">${Array.from({ length: 31 }, (_, i) => h`<option value="${i + 1}" ${Number(f.day) === i + 1 && 'selected'}>${i === 30 ? '末日' : `${i + 1}日`}</option>`)}</select>`)}
      ${field('開始日', h`<input type="date" data-f="start" value="${f.start}">`)}${field('終了日', h`<input type="date" data-f="end" value="${f.end || ''}">`)}${common(f)}${field('メモ', memoInput(f.memo))}${markPicker(f)}
      ${field('自動記録', h`<span style="display:flex;align-items:center;gap:10px"><input type="checkbox" data-f="active" ${f.active && 'checked'}>有効にする</span>`)}<p class="sub" style="margin-top:10px">開始日が過去のときは、今日までの分もまとめて記録します。変更はこれから記録する分に反映されます。</p>`,
      f.pad ? padKeys() : f.id && h`<div class="sh-foot"><button class="btn danger" data-a="del-rec">削除</button></div>`,
    );
  },
  // 毎月の入力のリマインド
  rem(f) {
    const cur = curPeriod(),
      next = L.addMonths(cur, 1),
      starts = [...new Set([f.start0, cur, next].filter(Boolean))].sort();
    return shell(
      f.id ? 'リマインドを編集' : 'リマインドを追加',
      h`${field('名前', h`<input data-f="name" value="${f.name}" placeholder="例: 電気料金" autocomplete="off" ${f.id ? '' : raw('autofocus')}>`)}
      ${field('毎月の日', h`<select data-f="day">${Array.from({ length: 31 }, (_, i) => option(String(i + 1), i === 30 ? '末日' : `${i + 1}日`, String(f.day)))}</select>`)}
      ${field('いつから', h`<select data-f="start">${starts.map((ym) => option(ym, `${mlabel(ym)}分から${ym === cur ? '（今月）' : ym === next ? '（来月）' : ''}`, f.start))}</select>`)}${common(f)}${markPicker(f)}
      ${field('知らせる', h`<span style="display:flex;align-items:center;gap:10px"><input type="checkbox" data-f="active" ${f.active && 'checked'}>有効にする</span>`)}
      <p class="sub" style="margin-top:10px">その日が来ると、金額を入力するまでホームに表示します。ここで選んだカテゴリやお店は、入力画面にはじめから入ります。</p>`,
      f.id &&
        h`<div class="sh-foot"><button class="btn danger" data-a="del-rem">削除</button><button class="btn pri" data-a="submit">保存</button></div>`,
    );
  },
});

Object.assign(submits, {
  async rec(f) {
    const amount = L.calc(f.expr);
    if (amount === null) return toast(f.expr ? '金額の式を読み取れません' : '金額を入力してください');
    if (!f.categoryId) return toast('カテゴリを選んでください');
    const base = baseOf(f, amount);
    if (!L.isDate(f.start)) return toast('開始日を入力してください');
    if (f.end && f.end < f.start) return toast('終了日は開始日より後にしてください');
    const old = f.id && S.recurring().find((r) => r.id === f.id);
    let start = f.start;
    // 日程を変えたり再開したりしたとき、過去の分をさかのぼって作らない
    if (
      old &&
      old.start === f.start &&
      start < today() &&
      (['freq', 'day', 'weekday', 'month'].some((k) => String(k === 'weekday' && old.weekdays ? WEEKDAYS : old[k]) !== String(f[k])) ||
        (!old.active && f.active))
    )
      start = today();
    await S.save('recurring', {
      ...base,
      id: f.id,
      freq: f.freq,
      day: Number(f.day),
      weekday: f.weekday === WEEKDAYS ? 1 : Number(f.weekday),
      ...(f.weekday === WEEKDAYS && { weekdays: true }),
      month: Number(f.month),
      start,
      end: f.end || null,
      active: !!f.active,
    });
    const n = await S.runRecurring();
    toast(n ? `保存し、${n}件を記録しました` : '保存しました');
    return f.id ? true : 'top';
  },
  async rem(f) {
    const name = f.name.trim(),
      old = f.id && S.reminders().find((x) => x.id === f.id);
    if (!name) return toast('名前を入力してください');
    if (!f.categoryId) return toast('カテゴリを選んでください');
    // 止めていた間の分は、再開してもさかのぼって知らせない
    const start = old && !old.active && f.active && f.start < curPeriod() ? curPeriod() : f.start;
    await S.save('reminder', {
      id: f.id,
      name,
      day: Number(f.day),
      start,
      active: !!f.active,
      categoryId: f.categoryId,
      genreId: f.genreId || null,
      subId: f.subId || null,
      own: f.own,
      off: f.off.filter((x) => catMarks(f).includes(x)),
      place: f.place.trim(),
      item: f.item.trim(),
    });
    toast('保存しました');
    return true;
  },
});

Object.assign(actions, {
  // 毎月の入力のリマインド
  'rem-new': () =>
    openSheet({ ...blankTx(), kind: 'rem', pad: false, name: '', day: String(Number(today().slice(8))), start: curPeriod(), active: true }),
  'rem-edit': (d) => {
    const r = S.reminders().find((x) => x.id === d.id);
    openSheet({ ...toForm('rem', r), start0: r.start });
  },
  'del-rem': () => {
    const { id, name } = form;
    confirmSheet(`「${name}」のリマインドを削除しますか？`, 'これまでに入力した記録は残ります。', '削除する', async () => {
      await S.remove([id]);
      render(true);
    });
  },
  // 繰り返し
  'rec-new': () =>
    openSheet({
      ...blankTx(),
      kind: 'rec',
      freq: 'monthly',
      day: Number(today().slice(8)),
      weekday: L.weekday(today()),
      month: Number(today().slice(5, 7)),
      start: today(),
      end: '',
      active: true,
    }),
  'rec-edit': (d) => {
    const r = S.recurring().find((x) => x.id === d.id);
    openSheet(toForm('rec', r.weekdays ? { ...r, weekday: WEEKDAYS } : r));
  },
  'del-rec': () => {
    const id = form.id;
    confirmSheet('繰り返しを削除しますか？', 'これまでに記録された分は残ります。', '削除する', async () => {
      await S.remove([id]);
      render();
    });
  },
});
