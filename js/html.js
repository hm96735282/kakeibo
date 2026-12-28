// 値を必ずエスケープするテンプレート。h`...` の入れ子と配列はそのまま使える。
class Html {
  constructor(s) {
    this.s = s;
  }
  toString() {
    return this.s;
  }
}
export const raw = (s) => new Html(String(s));
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const val = (v) =>
  v === null || v === undefined || v === false ? '' : Array.isArray(v) ? v.map(val).join('') : v instanceof Html ? v.s : esc(v);
export const h = (s, ...v) => new Html(s.reduce((a, x, i) => a + x + (i < v.length ? val(v[i]) : ''), ''));
