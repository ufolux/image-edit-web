/**
 * 几何运算（纯函数）。
 *
 * 裁剪、旋转、翻转、拉直和缩放都不直接改像素，而是记成一个“原图 → 当前画面”的仿射矩阵。
 * 任何时候都从原图一次性重绘，所以反复旋转、撤销不会越改越糊，历史记录也几乎不占内存。
 */

/** x' = a·x + c·y + e，y' = b·x + d·y + f */
export type Mat = readonly [number, number, number, number, number, number];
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

export const IDENTITY: Mat = [1, 0, 0, 1, 0, 0];

/** 先做 q，再做 p。 */
export const mul = (p: Mat, q: Mat): Mat => [
  p[0] * q[0] + p[2] * q[1],
  p[1] * q[0] + p[3] * q[1],
  p[0] * q[2] + p[2] * q[3],
  p[1] * q[2] + p[3] * q[3],
  p[0] * q[4] + p[2] * q[5] + p[4],
  p[1] * q[4] + p[3] * q[5] + p[5],
];

export const apply = (m: Mat, p: Pt): Pt => ({ x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] });

export const startGeo = (w: number, h: number): Geo => ({ m: IDENTITY, w, h });
export const applyOp = (g: Geo, op: Op): Geo => ({ m: mul(op.m, g.m), w: op.w, h: op.h });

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

/** 矩阵的平均缩放倍数。 */
export const scaleOf = (m: Mat): number => Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));

export type Handle = 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se' | 'move';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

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
