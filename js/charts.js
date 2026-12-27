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

function frame(W, H, L, B, T, max, min = 0, n = 4) {
  const y = (v) => T + (1 - (v - min) / (max - min)) * (H - T - B);
  const ticks = [];
  for (let i = 0; i <= n; i++) {
    const v = min + ((max - min) * i) / n;
    ticks.push(h`<line x1="${L}" x2="${W}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${L - 6}" y="${y(v) + 4}" class="tick" text-anchor="end">${compact(Math.round(v))}</text>`);
  }
  return { y, ticks };
}

// 月ごと・年ごとの縦棒。part のある年は、1年分そろっていないので薄く描く。
// stack（[{ color, value }]）があれば内訳を積み上げ、値引きなどでマイナスになった内訳は0より下に描く
export function columns(data, fill = 'var(--c1)') {
  const W = width(), H = 240, L = 52, B = 26, T = 12;
  const side = (sign) => Math.max(0, ...data.map((d) => (d.stack ? d.stack.reduce((s, p) => s + Math.max(0, sign * p.value), 0) : Math.max(0, sign * d.payment))));
  const up = side(1), down = data.some((d) => d.stack) ? side(-1) : 0, step = down ? niceMax((up + down) / 4) : niceMax(up) / 4;
  const max = down ? Math.ceil(up / step) * step : step * 4, min = -Math.ceil(down / step) * step;
  const { y, ticks } = frame(W, H, L, B, T, max, min, Math.round((max - min) / step));
  const bw = (W - L) / data.length, w = Math.min(28, bw - (narrow() ? 8 : 16));
  const bar = (x, v, part) => {
    if (v <= 0) return '';
    const top = y(v), rr = Math.min(4, y(0) - top);
    return h`<path fill="${fill}" ${part && raw('opacity=".4"')} d="M${x} ${y(0)}V${top + rr}q0 ${-rr} ${rr} ${-rr}h${w - 2 * rr}q${rr} 0 ${rr} ${rr}V${y(0)}Z"/>`;
  };
  // 内訳の間は1.5だけ空け、似た色が隣り合っても区切りが分かるようにする
  const pile = (x, d) => {
    let hi = 0, lo = 0;
    return d.stack.filter((p) => p.value).map((p) => {
      const from = p.value > 0 ? hi : lo, to = from + p.value; if (p.value > 0) hi = to; else lo = to;
      const a = Math.min(y(from), y(to)), tall = Math.abs(y(from) - y(to)), gap = tall > 3 ? 1.5 : 0;
      return h`<rect x="${x}" y="${a + (p.value < 0 ? gap : 0)}" width="${w}" height="${tall - gap}" rx="${Math.min(2, tall / 4)}" fill="${p.color}" ${d.part && raw('opacity=".4"')}/>`;
    });
  };
  return h`<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="支出の推移">${ticks}${down ? h`<line x1="${L}" x2="${W}" y1="${y(0)}" y2="${y(0)}" class="zero"/>` : ''}${data.map((d, i) => {
    const x = L + i * bw, c = x + bw / 2;
    return h`<g class="hit" data-tip="${d.tip}"><rect x="${x}" y="${T}" width="${bw}" height="${H - T - B}" class="hitbox"/>
      ${d.stack ? pile(c - w / 2, d) : bar(c - w / 2, d.payment, d.part)}
      <text x="${c}" y="${H - 8}" class="tick" text-anchor="middle">${showLabel(i, data.length) && d.label}</text></g>`;
  })}</svg>`;
}
