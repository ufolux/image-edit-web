import type { Hom } from './geometry';

export interface Bitmap { data: Uint8ClampedArray; width: number; height: number }

/**
 * 透视取样：算出输出图第 y0 行起 rows 行的像素。画布自己只会仿射变换，透视要逐个像素算。
 * @param inv 输出坐标 → 源图坐标
 */
export function warpRows(src: Bitmap, inv: Hom, width: number, y0: number, rows: number, out: Uint8ClampedArray): void {
  const { data, width: sw, height: sh } = src;
  const [a, b, c, d, e, f, g, h, i] = inv;
  const maxX = sw - 1;
  const maxY = sh - 1;
  let o = 0;
  for (let y = y0 + 0.5; y < y0 + rows; y++) {
    for (let x = 0.5; x < width; x++, o += 4) {
      const w = g * x + h * y + i;
      // 像素中心在 .5 处
      const sx = Math.min(maxX, Math.max(0, (a * x + c * y + e) / w - 0.5));
      const sy = Math.min(maxY, Math.max(0, (b * x + d * y + f) / w - 0.5));
      const ix = sx | 0;
      const iy = sy | 0;
      const fx = sx - ix;
      const fy = sy - iy;
      const p0 = (iy * sw + ix) * 4;
      const p1 = ix < maxX ? p0 + 4 : p0;
      const down = iy < maxY ? sw * 4 : 0;
      const p2 = p0 + down;
      const p3 = p1 + down;
      let w0 = (1 - fx) * (1 - fy);
      let w1 = fx * (1 - fy);
      let w2 = (1 - fx) * fy;
      let w3 = fx * fy;
      const alpha = data[p0 + 3] * w0 + data[p1 + 3] * w1 + data[p2 + 3] * w2 + data[p3 + 3] * w3;
      if (alpha < 254.9) {
        // 半透明时按透明度加权，边缘不会混进黑色
        if (!alpha) { out[o] = out[o + 1] = out[o + 2] = out[o + 3] = 0; continue; }
        w0 *= data[p0 + 3] / alpha;
        w1 *= data[p1 + 3] / alpha;
        w2 *= data[p2 + 3] / alpha;
        w3 *= data[p3 + 3] / alpha;
      }
      out[o] = data[p0] * w0 + data[p1] * w1 + data[p2] * w2 + data[p3] * w3;
      out[o + 1] = data[p0 + 1] * w0 + data[p1 + 1] * w1 + data[p2 + 1] * w2 + data[p3 + 1] * w3;
      out[o + 2] = data[p0 + 2] * w0 + data[p1 + 2] * w1 + data[p2 + 2] * w2 + data[p3 + 2] * w3;
      out[o + 3] = alpha;
    }
  }
}
