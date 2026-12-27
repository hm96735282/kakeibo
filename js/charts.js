// SVGのグラフ。data-tip を付けた要素は、触れると吹き出しに内訳が出る。
import { compact } from './lib.js';
import { h, raw } from './html.js';

// せまい画面では、文字が小さくならないように図の幅を実寸に近づける
const narrow = () => innerWidth < 820;
const width = () => (narrow() ? 340 : 640);
const showLabel = (i, n) => !narrow() || (n - 1 - i) % 2 === 0;
const niceMax = (v) => {
  if (v <= 0) return 1000;
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 1.5, 2, 3, 4, 5, 8, 10].map((x) => x * p).find((x) => x >= v);
};

export function donut(parts, total, label, value) {
  const R = 80, r = 54, C = 100;
  let a = -Math.PI / 2;
  const pt = (rad, ang) => `${(C + rad * Math.cos(ang)).toFixed(2)} ${(C + rad * Math.sin(ang)).toFixed(2)}`;
  const seg = parts.filter((p) => p.value > 0).map((p) => {
    const w = Math.min((p.value / total) * Math.PI * 2, Math.PI * 2 - 0.0001), b = a + w, big = w > Math.PI ? 1 : 0;
    const d = `M${pt(R, a)}A${R} ${R} 0 ${big} 1 ${pt(R, b)}L${pt(r, b)}A${r} ${r} 0 ${big} 0 ${pt(r, a)}Z`;
    a = b;
    return h`<path d="${d}" fill="${p.color}" data-tip="${p.tip}"/>`;
  });
  return h`<svg class="donut" viewBox="0 0 200 200" role="img" aria-label="${label} ${value}">${seg}
    <text x="100" y="92" class="d-label">${label}</text><text x="100" y="114" class="d-value">${value}</text></svg>`;
}

function frame(W, H, L, B, T, max, min = 0) {
  const y = (v) => T + (1 - (v - min) / (max - min)) * (H - T - B);
  const ticks = [];
  for (let i = 0; i <= 4; i++) {
    const v = min + ((max - min) * i) / 4;
    ticks.push(h`<line x1="${L}" x2="${W}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${L - 6}" y="${y(v) + 4}" class="tick" text-anchor="end">${compact(Math.round(v))}</text>`);
  }
  return { y, ticks };
}

// 収入・支出の月別の縦棒
export function columns(data) {
  const W = width(), H = 240, L = 52, B = 26, T = 12;
  const max = niceMax(Math.max(...data.flatMap((d) => [d.income, d.payment]), 0));
  const { y, ticks } = frame(W, H, L, B, T, max);
  const bw = (W - L) / data.length, w = Math.min(16, bw / 2 - (narrow() ? 3 : 5));
  const bar = (x, v, cls) => {
    if (v <= 0) return '';
    const top = y(v), rr = Math.min(4, y(0) - top);
    return h`<path class="${cls}" d="M${x} ${y(0)}V${top + rr}q0 ${-rr} ${rr} ${-rr}h${w - 2 * rr}q${rr} 0 ${rr} ${rr}V${y(0)}Z"/>`;
  };
  return h`<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="月別の収入と支出">${ticks}${data.map((d, i) => {
    const x = L + i * bw, c = x + bw / 2;
    return h`<g class="hit" data-tip="${d.tip}"><rect x="${x}" y="${T}" width="${bw}" height="${H - T - B}" class="hitbox"/>
      ${bar(c - w - 1, d.income, 'f-income')}${bar(c + 1, d.payment, 'f-payment')}
      <text x="${c}" y="${H - 8}" class="tick" text-anchor="middle">${showLabel(i, data.length) && d.label}</text></g>`;
  })}</svg>`;
}

// 資産残高の折れ線
export function line(data) {
  const W = width(), H = 240, L = 58, B = 26, T = 12;
  const vs = data.map((d) => d.value), hi = Math.max(...vs, 0), lo = Math.min(...vs, 0);
  const max = hi > 0 ? niceMax(hi) : 0, min = lo < 0 ? -niceMax(-lo) : 0;
  const { y, ticks } = frame(W, H, L, B, T, max === min ? 1000 : max, min);
  const bw = (W - L) / data.length, x = (i) => L + (i + 0.5) * bw;
  const pts = data.map((d, i) => `${x(i).toFixed(1)} ${y(d.value).toFixed(1)}`);
  return h`<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="資産残高の推移">${ticks}
    <path class="area" d="M${x(0)} ${y(0)}L${raw(pts.join('L'))}L${x(data.length - 1)} ${y(0)}Z"/><path class="line" d="M${raw(pts.join('L'))}"/>
    ${data.map((d, i) => h`<g class="hit" data-tip="${d.tip}"><rect x="${x(i) - bw / 2}" y="${T}" width="${bw}" height="${H - T - B}" class="hitbox"/>
      <circle cx="${x(i)}" cy="${y(d.value)}" r="4" class="dot ${i === data.length - 1 ? 'last' : ''}"/>
      <text x="${x(i)}" y="${H - 8}" class="tick" text-anchor="middle">${showLabel(i, data.length) && d.label}</text></g>`)}</svg>`;
}
