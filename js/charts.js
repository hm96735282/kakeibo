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
    // 似た色が並んでも見分けられるように、区切りの外側にアイコンを添える
    const [ix, iy] = pt(R + 11, (a + b) / 2).split(' ');
    const mark = p.icon && w > 0.15 ? h`<text x="${ix}" y="${iy}" class="d-icon">${p.icon}</text>` : '';
    a = b;
    return h`<path d="${d}" fill="${p.color}" data-tip="${p.tip}"/>${mark}`;
  });
  return h`<svg class="donut" viewBox="-2 -2 204 204" role="img" aria-label="${label} ${value}">${seg}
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

// 月ごと・年ごとの縦棒。part のある年は、1年分そろっていないので薄く描く
export function columns(data, fill = 'var(--c1)') {
  const W = width(), H = 240, L = 52, B = 26, T = 12;
  const max = niceMax(Math.max(...data.map((d) => d.payment), 0));
  const { y, ticks } = frame(W, H, L, B, T, max);
  const bw = (W - L) / data.length, w = Math.min(28, bw - (narrow() ? 8 : 16));
  const bar = (x, v, part) => {
    if (v <= 0) return '';
    const top = y(v), rr = Math.min(4, y(0) - top);
    return h`<path fill="${fill}" ${part && raw('opacity=".4"')} d="M${x} ${y(0)}V${top + rr}q0 ${-rr} ${rr} ${-rr}h${w - 2 * rr}q${rr} 0 ${rr} ${rr}V${y(0)}Z"/>`;
  };
  return h`<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="支出の推移">${ticks}${data.map((d, i) => {
    const x = L + i * bw, c = x + bw / 2;
    return h`<g class="hit" data-tip="${d.tip}"><rect x="${x}" y="${T}" width="${bw}" height="${H - T - B}" class="hitbox"/>
      ${bar(c - w / 2, d.payment, d.part)}
      <text x="${c}" y="${H - 8}" class="tick" text-anchor="middle">${showLabel(i, data.length) && d.label}</text></g>`;
  })}</svg>`;
}
