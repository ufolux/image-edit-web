/**
 * 几何运算（纯函数）。
 *
 * 裁剪、旋转、翻转、拉直和缩放都不直接改像素，而是记成一个“原图 → 当前画面”的仿射矩阵。
 * 任何时候都从原图一次性重绘，所以反复旋转、撤销不会越改越糊，历史记录也几乎不占内存。
 */

/** x' = a·x + c·y + e，y' = b·x + d·y + f */
export type Affine = readonly [number, number, number, number, number, number];
/** 透视：在上面的基础上再除以 g·x + h·y + i */
export type Hom = readonly [number, number, number, number, number, number, number, number, number];
export type Mat = Affine | Hom;
export interface Geo { m: Mat; w: number; h: number }
export interface Rect { x: number; y: number; w: number; h: number }
export interface Pt { x: number; y: number }

/** 一步几何操作：把当前画面变成新画面，同时说明标注该怎么跟着变。 */
export interface Op {
  m: Mat;
  w: number;
  h: number;
  /** 顺时针角度 */
  rot: number;
  flip: boolean;
  sx: number;
  sy: number;
}

export const IDENTITY: Affine = [1, 0, 0, 1, 0, 0];
export const isHom = (m: Mat): m is Hom => m.length === 9;
const full = (m: Mat): Hom => (isHom(m) ? m : [...m, 0, 0, 1]);

/** 先做 q，再做 p。 */
export function mul(p: Affine, q: Affine): Affine;
export function mul(p: Mat, q: Mat): Mat;
export function mul(p: Mat, q: Mat): Mat {
  if (!isHom(p) && !isHom(q)) {
    return [
      p[0] * q[0] + p[2] * q[1],
      p[1] * q[0] + p[3] * q[1],
      p[0] * q[2] + p[2] * q[3],
      p[1] * q[2] + p[3] * q[3],
      p[0] * q[4] + p[2] * q[5] + p[4],
      p[1] * q[4] + p[3] * q[5] + p[5],
    ];
  }
  const [a, b, c, d, e, f, g, h, i] = full(p);
  const [A, B, C, D, E, F, G, H, I] = full(q);
  return [
    a * A + c * B + e * G, b * A + d * B + f * G,
    a * C + c * D + e * H, b * C + d * D + f * H,
    a * E + c * F + e * I, b * E + d * F + f * I,
    g * A + h * B + i * G, g * C + h * D + i * H, g * E + h * F + i * I,
  ];
}

/** 透视分母。小于等于 0 说明这一点在“地平线”之外，画面里看不到。 */
export const depth = (m: Mat, p: Pt): number => (isHom(m) ? m[6] * p.x + m[7] * p.y + m[8] : 1);

export function apply(m: Mat, p: Pt): Pt {
  const w = depth(m, p);
  return { x: (m[0] * p.x + m[2] * p.y + m[4]) / w, y: (m[1] * p.x + m[3] * p.y + m[5]) / w };
}

export function invert(m: Mat): Hom {
  const [a, b, c, d, e, f, g, h, i] = full(m);
  const det = a * (d * i - f * h) - c * (b * i - f * g) + e * (b * h - d * g);
  return [
    (d * i - f * h) / det, (f * g - b * i) / det,
    (e * h - c * i) / det, (a * i - e * g) / det,
    (c * f - e * d) / det, (e * b - a * f) / det,
    (b * h - d * g) / det, (c * g - a * h) / det, (a * d - b * c) / det,
  ];
}

/** 透视在 p 点附近近似成的仿射变换。标注是规则形状，只能这样跟着变。 */
export function localAffine(m: Mat, p: Pt): Affine {
  if (!isHom(m)) return m;
  const w = depth(m, p);
  const q = apply(m, p);
  const a = (m[0] - q.x * m[6]) / w;
  const b = (m[1] - q.y * m[6]) / w;
  const c = (m[2] - q.x * m[7]) / w;
  const d = (m[3] - q.y * m[7]) / w;
  return [a, b, c, d, q.x - a * p.x - c * p.y, q.y - b * p.x - d * p.y];
}

export const startGeo = (w: number, h: number): Geo => ({ m: IDENTITY, w, h });
export const applyOp = (g: Geo, op: Op): Geo => ({ m: mul(op.m, g.m), w: op.w, h: op.h });

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const base = { rot: 0, flip: false, sx: 1, sy: 1 };

export function rotate90(w: number, h: number, dir: 1 | -1): Op {
  return { ...base, m: dir === 1 ? [0, 1, -1, 0, h, 0] : [0, -1, 1, 0, 0, w], w: h, h: w, rot: 90 * dir };
}

export function flip(w: number, h: number, axis: 'x' | 'y'): Op {
  return { ...base, m: axis === 'x' ? [-1, 0, 0, 1, w, 0] : [1, 0, 0, -1, 0, h], w, h, flip: true };
}

export function crop(r: Rect): Op {
  return { ...base, m: [1, 0, 0, 1, -r.x, -r.y], w: r.w, h: r.h };
}

export function resize(w: number, h: number, nw: number, nh: number): Op {
  return { ...base, m: [nw / w, 0, 0, nh / h, 0, 0], w: nw, h: nh, sx: nw / w, sy: nh / h };
}

/** 转一个小角度，并裁成同比例的最大内接矩形，四角不会露出空白。 */
export function straighten(w: number, h: number, deg: number): Op {
  const t = (deg * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  const k = Math.min(w / (w * Math.abs(c) + h * Math.abs(s)), h / (w * Math.abs(s) + h * Math.abs(c)));
  const nw = Math.max(1, Math.floor(w * k + 1e-6));
  const nh = Math.max(1, Math.floor(h * k + 1e-6));
  return {
    ...base,
    m: [c, s, -s, c, nw / 2 - (c * w) / 2 + (s * h) / 2, nh / 2 - (s * w) / 2 - (c * h) / 2],
    w: nw,
    h: nh,
    rot: deg,
  };
}

/** 矩阵的平均缩放倍数。透视各处不同，取 p 点附近的。 */
export function scaleOf(m: Mat, p: Pt = { x: 0, y: 0 }): number {
  const [a, b, c, d] = localAffine(m, p);
  return Math.sqrt(Math.abs(a * d - b * c));
}

/** 左上、右上、右下、左下 */
export type Quad = readonly [Pt, Pt, Pt, Pt];

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

/** 四个角按顺序围成凸四边形，而且每个角都不太扁，才能拉正。 */
export function isConvex(q: Quad, min = 0.02): boolean {
  return q.every((p, i) => {
    const a = q[(i + 3) % 4];
    const b = q[(i + 1) % 4];
    const cross = (b.x - p.x) * (a.y - p.y) - (b.y - p.y) * (a.x - p.x);
    return cross > min * dist(a, p) * dist(b, p) && dist(p, b) >= 4;
  });
}

/** 单位正方形 → 四边形（Heckbert 的公式）。 */
function squareTo([p0, p1, p2, p3]: Quad): Hom {
  const x1 = p1.x - p2.x, x2 = p3.x - p2.x, x3 = p0.x - p1.x + p2.x - p3.x;
  const y1 = p1.y - p2.y, y2 = p3.y - p2.y, y3 = p0.y - p1.y + p2.y - p3.y;
  const den = x1 * y2 - x2 * y1;
  const g = (x3 * y2 - x2 * y3) / den;
  const h = (x1 * y3 - x3 * y1) / den;
  return [
    p1.x - p0.x + g * p1.x, p1.y - p0.y + g * p1.y,
    p3.x - p0.x + h * p3.x, p3.y - p0.y + h * p3.y,
    p0.x, p0.y, g, h, 1,
  ];
}

const edges = (q: Quad) => ({ w: Math.max(dist(q[0], q[1]), dist(q[3], q[2])), h: Math.max(dist(q[0], q[3]), dist(q[1], q[2])) });

/**
 * 估计长方形原本的宽高比。斜着拍时近大远小，直接量边长会把文件拉宽或压扁；
 * 这里按相机成像反推（Zhang 和 He 的白板扫描算法）。
 * @param center 镜头中心，一般就是照片中心
 * @param long 照片长边，用来判断推出的焦距合不合理
 */
export function quadAspect(q: Quad, center: Pt, long: number): number {
  type V = [number, number, number];
  const [m1, m2, m4, m3] = q.map((p): V => [(p.x - center.x) / long, (p.y - center.y) / long, 1]);
  const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const k2 = dot(cross(m1, m4), m3) / dot(cross(m2, m4), m3);
  const k3 = dot(cross(m1, m4), m2) / dot(cross(m3, m4), m2);
  const n2 = m2.map((v, i) => k2 * v - m1[i]);
  const n3 = m3.map((v, i) => k3 * v - m1[i]);
  // 焦距和长边的比。对边几乎平行时推不出来，用手机主摄常见的值
  const f2 = -(n2[0] * n3[0] + n2[1] * n3[1]) / (n2[2] * n3[2]);
  const usable = Math.abs(n2[2]) > 0.02 && Math.abs(n3[2]) > 0.02 && f2 > 0;
  const f = usable ? clamp(Math.sqrt(f2), 0.5, 3) : 0.8;
  const len = (n: number[]) => Math.hypot(n[0] / f, n[1] / f, n[2]);
  const aspect = len(n2) / len(n3);
  const { w, h } = edges(q);
  // 和边长差得太离谱，多半不是照片，按边长算
  return Number.isFinite(aspect) && Math.abs(Math.log((aspect * h) / w)) < Math.log(2.5) ? aspect : w / h;
}

/** 拉正后的大小：面积和原来相当，细节不丢。aspect 是宽比高。 */
export function quadSize(q: Quad, aspect: number, maxPixels = Infinity, maxSide = Infinity): { w: number; h: number } {
  const e = edges(q);
  const w = Math.sqrt(e.w * e.h * aspect);
  const fit = fitWithin(Math.max(1, Math.round(w)), Math.max(1, Math.round(w / aspect)), maxPixels, maxSide);
  return { w: fit.w, h: fit.h };
}

/** 把四边形里的内容拉成 w×h 的长方形。 */
export function perspective(q: Quad, w: number, h: number): Op {
  return { ...base, m: mul([w, 0, 0, h, 0, 0], invert(squareTo(q))), w, h };
}

/**
 * 一个多边形经过变换后的外接矩形。看不到的部分（地平线外）先切掉，太远的截到画面外一圈。
 * 打码框靠它保证拉正后仍然盖住原来的内容。完全看不到时返回 null。
 */
export function boundsAfter(m: Mat, pts: readonly Pt[], w: number, h: number): Rect | null {
  const eps = 1e-3 * Math.max(...pts.map((p) => Math.abs(depth(m, p))));
  const kept: Pt[] = [];
  pts.forEach((p, i) => {
    const n = pts[(i + 1) % pts.length];
    const [a, b] = [depth(m, p) - eps, depth(m, n) - eps];
    if (a >= 0) kept.push(p);
    if (a >= 0 !== b >= 0) { const t = a / (a - b); kept.push({ x: p.x + (n.x - p.x) * t, y: p.y + (n.y - p.y) * t }); }
  });
  if (!kept.length) return null;
  const out = kept.map((p) => apply(m, p));
  const xs = out.map((p) => clamp(p.x, -w, 2 * w));
  const ys = out.map((p) => clamp(p.y, -h, 2 * h));
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

export type Handle = 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se' | 'move';

/** 拖动裁剪框的某个手柄。start 是按下时的框，dx、dy 是图片坐标里的位移，ratio 是宽高比（null 为自由）。 */
export function dragRect(start: Rect, handle: Handle, dx: number, dy: number, W: number, H: number, ratio: number | null, min = 8): Rect {
  const minW = Math.min(min, W);
  const minH = Math.min(min, H);
  if (handle === 'move') {
    return { ...start, x: clamp(start.x + dx, 0, W - start.w), y: clamp(start.y + dy, 0, H - start.h) };
  }
  const west = handle.includes('w');
  const north = handle.includes('n');
  const hasX = west || handle.includes('e');
  const hasY = north || handle.includes('s');
  const right = start.x + start.w;
  const bottom = start.y + start.h;

  if (!ratio) {
    let { x, y, w, h } = start;
    if (hasX) {
      if (west) { x = clamp(start.x + dx, 0, right - minW); w = right - x; } else w = clamp(start.w + dx, minW, W - x);
    }
    if (hasY) {
      if (north) { y = clamp(start.y + dy, 0, bottom - minH); h = bottom - y; } else h = clamp(start.h + dy, minH, H - y);
    }
    return { x, y, w, h };
  }

  // 固定比例：先按拖动方向算出想要的宽度，再限制在图片内
  const wantW = start.w + (west ? -dx : dx);
  const wantH = start.h + (north ? -dy : dy);
  let w = hasX && hasY ? Math.max(wantW, wantH * ratio) : hasX ? wantW : wantH * ratio;
  // 没被拖动的那个方向从中线向两边长
  const cx = start.x + start.w / 2;
  const cy = start.y + start.h / 2;
  const maxW = hasX ? (west ? right : W - start.x) : 2 * Math.min(cx, W - cx);
  const maxH = hasY ? (north ? bottom : H - start.y) : 2 * Math.min(cy, H - cy);
  w = clamp(w, Math.max(minW, minH * ratio), Math.min(maxW, maxH * ratio));
  const h = w / ratio;
  return {
    x: hasX ? (west ? right - w : start.x) : cx - w / 2,
    y: hasY ? (north ? bottom - h : start.y) : cy - h / 2,
    w,
    h,
  };
}

/** 给定比例的最大居中框。 */
export function centeredRect(W: number, H: number, ratio: number | null): Rect {
  if (!ratio) return { x: 0, y: 0, w: W, h: H };
  const w = Math.min(W, H * ratio);
  const h = w / ratio;
  return { x: (W - w) / 2, y: (H - h) / 2, w, h };
}

/** 取整到像素，并保证不越界。 */
export function roundRect(r: Rect, W: number, H: number): Rect {
  const w = clamp(Math.round(r.w), 1, W);
  const h = clamp(Math.round(r.h), 1, H);
  return { x: clamp(Math.round(r.x), 0, W - w), y: clamp(Math.round(r.y), 0, H - h), w, h };
}

/** 把 w×h 等比缩小到不超过 maxPixels 和 maxSide。 */
export function fitWithin(w: number, h: number, maxPixels: number, maxSide = Infinity): { w: number; h: number; k: number } {
  const k = Math.min(1, Math.sqrt(maxPixels / (w * h)), maxSide / Math.max(w, h));
  return k === 1 ? { w, h, k } : { w: Math.max(1, Math.floor(w * k)), h: Math.max(1, Math.floor(h * k)), k };
}
