/**
 * 在照片里找出文件的四条边（纯函数）。
 *
 * 缩小图上算梯度，按梯度方向投票找直线（霍夫变换），再把直线两两组合成四边形，
 * 按“每条边上有多少真的边缘”打分。最后在大一点的图上把四条边对准。
 * 文字也会产生很多边缘，但断断续续、明暗方向交替，得分低。
 */
import { isConvex, type Pt, type Quad } from './geometry';
import type { Bitmap } from './warp';

interface Grad { w: number; h: number; mag: Float32Array; nx: Float32Array; ny: Float32Array }
/** 法线 (nx, ny) 指向亮的一侧，直线上的点满足 x·nx + y·ny = rho */
interface Line { nx: number; ny: number; rho: number; votes: number; hits: Float32Array }

/** 3 个颜色通道分别模糊两遍再求梯度，每个像素取最强的通道。只差颜色、不差亮度的边也能看见。 */
function gradients({ data, width: w, height: h }: Bitmap): Grad {
  const n = w * h;
  const mag = new Float32Array(n);
  const nx = new Float32Array(n);
  const ny = new Float32Array(n);
  let a = new Float32Array(n);
  let b = new Float32Array(n);
  for (let ch = 0; ch < 3; ch++) {
    for (let i = 0; i < n; i++) a[i] = data[i * 4 + ch];
    for (let pass = 0; pass < 2; pass++) {
      for (let y = 0; y < h; y++) {
        const o = y * w;
        for (let x = 0; x < w; x++) b[o + x] = (a[o + Math.max(0, x - 1)] + 2 * a[o + x] + a[o + Math.min(w - 1, x + 1)]) / 4;
      }
      for (let y = 0; y < h; y++) {
        const up = Math.max(0, y - 1) * w;
        const o = y * w;
        const dn = Math.min(h - 1, y + 1) * w;
        for (let x = 0; x < w; x++) a[o + x] = (b[up + x] + 2 * b[o + x] + b[dn + x]) / 4;
      }
    }
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        const gx = (a[i + 1] - a[i - 1]) / 2 + (a[i + 1 - w] - a[i - 1 - w] + a[i + 1 + w] - a[i - 1 + w]) / 4;
        const gy = (a[i + w] - a[i - w]) / 2 + (a[i + w - 1] - a[i - w - 1] + a[i + w + 1] - a[i - w + 1]) / 4;
        const m = Math.hypot(gx, gy);
        if (m > mag[i]) { mag[i] = m; nx[i] = gx / m; ny[i] = gy / m; }
      }
    }
  }
  return { w, h, mag, nx, ny };
}

/** 只留梯度方向上的最大值，边缘变成一像素宽。返回边缘点的下标和强度下限。 */
function thin({ w, h, mag, nx, ny }: Grad): { points: number[]; floor: number } {
  const all: number[] = [];
  for (let y = 2; y < h - 2; y++) {
    for (let x = 2; x < w - 2; x++) {
      const i = y * w + x;
      const m = mag[i];
      if (m < 1.5) continue;
      const step = Math.round(nx[i]) + Math.round(ny[i]) * w;
      if (m >= mag[i + step] && m > mag[i - step]) all.push(i);
    }
  }
  // 木纹、布纹和噪点到处都是，按它们的强度定下限；上限保证浅色桌面上的白纸也留得住
  const sorted = Float32Array.from(all, (i) => mag[i]).sort();
  const mid = sorted[Math.floor(sorted.length * 0.5)] ?? 0;
  const floor = Math.min(3.5, Math.max(2, mid * 1.2));
  return { points: all.filter((i) => mag[i] >= floor), floor };
}

const BINS = 180;
const STEP = (Math.PI * 2) / BINS;

/** 按带明暗方向的法线投票，取票数最多的若干条直线。 */
function findLines(g: Grad, points: number[], floor: number, max: number): Line[] {
  const { w, h, mag, nx, ny } = g;
  const half = Math.ceil(Math.hypot(w, h) / 2) + 2;
  const [cx, cy] = [w / 2, h / 2];
  const R = half * 2 + 1;
  const acc = new Float32Array(BINS * R);
  const cos = Float32Array.from({ length: BINS }, (_, i) => Math.cos(i * STEP));
  const sin = Float32Array.from({ length: BINS }, (_, i) => Math.sin(i * STEP));
  for (const i of points) {
    const x = (i % w) - cx;
    const y = Math.floor(i / w) - cy;
    const at = Math.round(Math.atan2(ny[i], nx[i]) / STEP);
    // 强弱只差一点权重，否则黑字会盖过浅色的纸边
    const vote = mag[i] / (mag[i] + floor * 2);
    for (let d = -3; d <= 3; d++) {
      const t = (at + d + BINS * 2) % BINS;
      const r = x * cos[t] + y * sin[t] + half;
      const r0 = Math.floor(r);
      const k = vote * (1 - Math.abs(d) / 5);
      acc[t * R + r0] += k * (1 - r + r0);
      acc[t * R + r0 + 1] += k * (r - r0);
    }
  }
  const lines: Line[] = [];
  const least = Math.min(w, h) * 0.06;
  while (lines.length < max) {
    let best = 0;
    for (let i = 1; i < acc.length; i++) if (acc[i] > acc[best]) best = i;
    if (acc[best] < least) break;
    const t = Math.floor(best / R);
    const r = best % R;
    lines.push({ nx: cos[t], ny: sin[t], rho: r - half + cx * cos[t] + cy * sin[t], votes: acc[best], hits: new Float32Array(0) });
    // 抹掉附近的，免得同一条边选出好几条
    for (let d = -4; d <= 4; d++) {
      const row = ((t + d + BINS) % BINS) * R;
      acc.fill(0, row + Math.max(0, r - 4), row + Math.min(R, r + 5));
    }
  }
  return lines;
}

/** 投票只精确到 2 度和 1 像素。用附近同方向的边缘点重新拟合，长边两头才对得准。 */
function polish(l: Line, g: Grad, points: number[]): void {
  const { w, nx, ny } = g;
  for (const tol of [3, 2, 1.5]) {
    let [n, sx, sy, sxx, sxy, syy] = [0, 0, 0, 0, 0, 0];
    for (const i of points) {
      if (nx[i] * l.nx + ny[i] * l.ny < 0.94) continue;
      const x = i % w;
      const y = Math.floor(i / w);
      if (Math.abs(x * l.nx + y * l.ny - l.rho) > tol) continue;
      n++; sx += x; sy += y; sxx += x * x; sxy += x * y; syy += y * y;
    }
    if (n < 12) return;
    const [mx, my] = [sx / n, sy / n];
    // 点云最窄的方向就是法线
    const a = 0.5 * Math.atan2(2 * (sxy / n - mx * my), sxx / n - mx * mx - (syy / n - my * my)) + Math.PI / 2;
    let [ax, ay] = [Math.cos(a), Math.sin(a)];
    const c = ax * l.nx + ay * l.ny;
    if (Math.abs(c) < 0.97) return;
    if (c < 0) { ax = -ax; ay = -ay; }
    l.nx = ax; l.ny = ay; l.rho = mx * ax + my * ay;
  }
}

const cross = (a: Line, b: Line): Pt | null => {
  const d = a.nx * b.ny - a.ny * b.nx;
  if (Math.abs(d) < 0.2) return null;
  return { x: (a.rho * b.ny - b.rho * a.ny) / d, y: (b.rho * a.nx - a.rho * b.nx) / d };
};
const along = (l: Line, p: Pt): number => -l.ny * p.x + l.nx * p.y;

/** 沿直线每个像素看一下附近有没有同方向的边缘，存成前缀和，之后任何一段都能立刻算出覆盖率。 */
function measure(l: Line, g: Grad, edge: Uint8Array): void {
  const { w, h, nx, ny } = g;
  const reach = Math.ceil(Math.hypot(w, h));
  const hits = new Float32Array(reach * 2 + 1);
  for (let k = 1; k < hits.length; k++) {
    const s = k - reach;
    const x = l.nx * l.rho - l.ny * s;
    const y = l.ny * l.rho + l.nx * s;
    let hit = 0;
    if (x >= 0 && y >= 0 && x < w && y < h) {
      for (let d = -2; d <= 2 && !hit; d++) {
        const px = Math.round(x + l.nx * d);
        const py = Math.round(y + l.ny * d);
        if (px < 0 || py < 0 || px >= w || py >= h) continue;
        const i = py * w + px;
        if (edge[i] && nx[i] * l.nx + ny[i] * l.ny > 0.9) hit = 1;
      }
    }
    hits[k] = hits[k - 1] + hit;
  }
  l.hits = hits;
}
function support(l: Line, a: Pt, b: Pt): number {
  const mid = (l.hits.length - 1) / 2;
  const [s, e] = [along(l, a), along(l, b)].sort((p, q) => p - q);
  const clamp = (v: number) => Math.min(l.hits.length - 1, Math.max(0, Math.round(v + mid)));
  // 角上常被圆角、手指挡住，两头各让一点
  const inset = (e - s) * 0.03;
  const [i, j] = [clamp(s + inset), clamp(e - inset)];
  return j > i ? (l.hits[j] - l.hits[i]) / (j - i) : 0;
}

const area = (q: Quad): number => Math.abs(q.reduce((s, p, i) => { const n = q[(i + 1) % 4]; return s + p.x * n.y - n.x * p.y; }, 0)) / 2;
const inside = (q: Quad, p: Pt, slack: number): boolean => q.every((a, i) => {
  const b = q[(i + 1) % 4];
  return ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / Math.hypot(b.x - a.x, b.y - a.y) >= -slack;
});

/** 四个点排成左上、右上、右下、左下。 */
export function orderQuad(pts: readonly Pt[]): Quad {
  const c = { x: pts.reduce((s, p) => s + p.x, 0) / 4, y: pts.reduce((s, p) => s + p.y, 0) / 4 };
  const ring = [...pts].sort((a, b) => Math.atan2(a.y - c.y, a.x - c.x) - Math.atan2(b.y - c.y, b.x - c.x));
  // 屏幕坐标里按角度递增就是顺时针。挑一个起点，让上边最像上边
  let best = 0;
  let score = -Infinity;
  for (let i = 0; i < 4; i++) {
    const [a, b, d, e] = [ring[i], ring[(i + 1) % 4], ring[(i + 2) % 4], ring[(i + 3) % 4]];
    const s = (b.x - a.x + d.x - e.x) + (e.y - a.y + d.y - b.y);
    if (s > score) { score = s; best = i; }
  }
  return [0, 1, 2, 3].map((k) => ring[(best + k) % 4]) as unknown as Quad;
}

/** 在长边 300 到 500 的小图上找文件，返回小图坐标里的四个角。没有把握时返回 null。 */
export function detectQuad(img: Bitmap): Quad | null {
  const { width: w, height: h } = img;
  if (Math.min(w, h) < 40) return null;
  const g = gradients(img);
  const { points, floor } = thin(g);
  const edge = new Uint8Array(w * h);
  for (const i of points) edge[i] = 1;
  const lines = findLines(g, points, floor, 56);
  lines.forEach((l) => { polish(l, g, points); measure(l, g, edge); });

  // 先配成大致平行的一对一对，再两对组成四边形
  const pairs: [Line, Line][] = [];
  const gap = Math.min(w, h) * 0.15;
  const mid = { x: w / 2, y: h / 2 };
  for (let i = 0; i < lines.length; i++) {
    for (let j = i + 1; j < lines.length; j++) {
      const [a, b] = [lines[i], lines[j]];
      const c = a.nx * b.nx + a.ny * b.ny;
      if (Math.abs(c) < 0.55) continue;
      const off = (l: Line, s: number) => s * (l.rho - l.nx * mid.x - l.ny * mid.y);
      if (Math.abs(off(a, 1) - off(b, Math.sign(c))) >= gap) pairs.push([a, b]);
    }
  }
  const [mx, my] = [w * 0.06, h * 0.06];
  const near = (p: Pt | null): p is Pt => !!p && p.x > -mx && p.y > -my && p.x < w + mx && p.y < h + my;
  const found: { q: Quad; s: number; score: number; area: number; lines: Line[] }[] = [];
  for (let i = 0; i < pairs.length; i++) {
    for (let j = i + 1; j < pairs.length; j++) {
      const [[a, b], [c, d]] = [pairs[i], pairs[j]];
      if (Math.abs(a.nx * c.nx + a.ny * c.ny) > 0.8 || a === c || a === d || b === c || b === d) continue;
      const pts = [cross(a, c), cross(a, d), cross(b, d), cross(b, c)];
      if (!pts.every(near)) continue;
      const [ac, ad, bd, bc] = pts as Pt[];
      const q = orderQuad([ac, ad, bd, bc]);
      if (!isConvex(q)) continue;
      const share = area(q) / (w * h);
      if (share < 0.05) continue;
      const sides = [support(a, ac, ad), support(b, bc, bd), support(c, ac, bc), support(d, ad, bd)];
      const low = Math.min(...sides);
      const mean = sides.reduce((s, v) => s + v, 0) / 4;
      if (low < 0.3 || mean < 0.55) continue;
      // 四条边通常同样是里面亮或同样是里面暗
      const center = { x: (ac.x + ad.x + bd.x + bc.x) / 4, y: (ac.y + ad.y + bd.y + bc.y) / 4 };
      const inward = [a, b, c, d].filter((l) => l.nx * center.x + l.ny * center.y > l.rho).length;
      const s = ((mean + low) / 2) * [1, 0.85, 0.7, 0.85, 1][inward];
      found.push({ q, s, score: s * (0.6 + 0.4 * Math.sqrt(share)), area: share, lines: [a, b, c, d] });
    }
  }
  if (!found.length) return null;
  let best = found.reduce((a, b) => (b.score > a.score ? b : a));
  if (best.s < 0.5) return null;
  // 纸上印的表格、边框往往比纸边还清楚。外面还有一圈也说得过去的，就取外面那圈
  for (const f of found) {
    // 有一条边是共用的，说明只是往外延长。纸边延长到桌面上会断，所以要求更严，免得延到木纹上去
    const same = f.lines.some((l) => best.lines.includes(l));
    if (f.area > best.area * 1.08 && f.s >= best.s * (same ? 0.97 : 0.92) && best.q.every((p) => inside(f.q, p, 3))) best = f;
  }
  return best.q;
}

/** 在大一点的图上，沿每条边两侧找变化最陡的位置，重新拟合直线。q 和返回值都是大图坐标。 */
export function refineQuad({ data, width: w, height: h }: Bitmap, q: Quad, reach: number): Quad {
  const at = (x: number, y: number) => (Math.min(h - 1, Math.max(0, Math.round(y))) * w + Math.min(w - 1, Math.max(0, Math.round(x)))) * 4;
  const fit = q.map((a, i): { nx: number; ny: number; rho: number } => {
    const b = q[(i + 1) % 4];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const [ux, uy] = [(b.x - a.x) / len, (b.y - a.y) / len];
    const [nx, ny] = [-uy, ux];
    const base = { nx, ny, rho: a.x * nx + a.y * ny };
    // 每个取样点记下偏移 d 和强度
    const pts: { s: number; d: number; k: number }[] = [];
    const n = Math.max(20, Math.min(240, Math.round(len / 3)));
    for (let j = 0; j <= n; j++) {
      const s = len * (0.04 + (0.92 * j) / n);
      const [x, y] = [a.x + ux * s, a.y + uy * s];
      if (x < 3 || y < 3 || x > w - 4 || y > h - 4) continue;
      let top = 0;
      let where = 0;
      for (let d = -reach; d <= reach; d += 1) {
        let diff = 0;
        for (let ch = 0; ch < 3; ch++) {
          let v = 0;
          // 沿边平均几个像素，压住噪点
          for (const e of [-2, 0, 2]) {
            const [px, py] = [x + nx * d + ux * e, y + ny * d + uy * e];
            v += data[at(px + nx * 1.5, py + ny * 1.5) + ch] - data[at(px - nx * 1.5, py - ny * 1.5) + ch];
          }
          diff = Math.max(diff, Math.abs(v) / 3);
        }
        diff *= 1 - (0.35 * Math.abs(d)) / reach;
        if (diff > top) { top = diff; where = d; }
      }
      if (top > 3) pts.push({ s: s - len / 2, d: where, k: Math.min(top, 40) });
    }
    if (pts.length < n * 0.3) return base;
    let use = pts;
    let [m, c] = [0, 0];
    for (let round = 0; round < 6; round++) {
      let [sw, sx, sy, sxx, sxy] = [0, 0, 0, 0, 0];
      for (const p of use) { sw += p.k; sx += p.k * p.s; sy += p.k * p.d; sxx += p.k * p.s * p.s; sxy += p.k * p.s * p.d; }
      const det = sw * sxx - sx * sx;
      if (Math.abs(det) < 1e-6) return base;
      m = (sw * sxy - sx * sy) / det;
      c = (sy - m * sx) / sw;
      const errs = pts.map((p) => Math.abs(p.d - m * p.s - c));
      const tol = Math.max(1.2, [...errs].sort((p, r) => p - r)[Math.floor(errs.length * 0.6)] * 1.3);
      use = pts.filter((_, k) => errs[k] <= tol);
    }
    const o = { x: a.x + (ux * len) / 2 + nx * c, y: a.y + (uy * len) / 2 + ny * c };
    const l = Math.hypot(1, m);
    const [ax, ay] = [(nx - m * ux) / l, (ny - m * uy) / l];
    return { nx: ax, ny: ay, rho: o.x * ax + o.y * ay };
  });
  const out = q.map((p, i): Pt => {
    const [a, b] = [fit[(i + 3) % 4], fit[i]];
    const d = a.nx * b.ny - a.ny * b.nx;
    if (Math.abs(d) < 0.2) return p;
    const r = { x: (a.rho * b.ny - b.rho * a.ny) / d, y: (b.rho * a.nx - a.rho * b.nx) / d };
    return Math.hypot(r.x - p.x, r.y - p.y) > reach * 3 ? p : r;
  });
  const clamped = out.map((p) => ({ x: Math.min(w, Math.max(0, p.x)), y: Math.min(h, Math.max(0, p.y)) })) as unknown as Quad;
  return isConvex(clamped) ? clamped : q;
}
