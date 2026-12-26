/**
 * 扫描效果（纯函数）：估出每一处的纸有多亮，再除掉它。
 * 光线不匀、阴影和发黄的纸都会变成均匀的白色，字保持原来的深浅。
 */
import type { Bitmap } from './warp';

export const SCAN_MODES = ['none', 'color', 'gray', 'bw'] as const;
export type ScanMode = (typeof SCAN_MODES)[number];
export interface Scan { mode: ScanMode; /** 0 到 100 */ strength: number }
export const NO_SCAN: Scan = { mode: 'none', strength: 50 };

/** 纸面亮度的小图，每格一组 r、g、b */
export interface Paper { cols: number; rows: number; rgb: Float32Array }

const LONG = 64;

/** 估计纸面亮度。img 用长边 600 到 1000 的小图就够，预览和导出用同一份，结果才会一样。 */
export function paperOf({ data, width, height }: Bitmap): Paper {
  const size = Math.max(4, Math.max(width, height) / LONG);
  const cols = Math.max(1, Math.round(width / size));
  const rows = Math.max(1, Math.round(height / size));
  let rgb: Float32Array<ArrayBuffer> = new Float32Array(cols * rows * 3);
  const lum = new Float32Array(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const [x0, x1] = [Math.floor((c * width) / cols), Math.max(1, Math.floor(((c + 1) * width) / cols))];
      const [y0, y1] = [Math.floor((r * height) / rows), Math.max(1, Math.floor(((r + 1) * height) / rows))];
      // 一格里最亮的那两成像素当作纸，字再密也不影响
      const hist = new Uint32Array(256);
      let n = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++, n++) {
          const p = (y * width + x) * 4;
          hist[(data[p] * 77 + data[p + 1] * 150 + data[p + 2] * 29) >> 8]++;
        }
      }
      let cut = 255;
      for (let left = n * 0.2; cut > 0 && (left -= hist[cut]) > 0; cut--);
      let [sr, sg, sb, m] = [0, 0, 0, 0];
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const p = (y * width + x) * 4;
          if ((data[p] * 77 + data[p + 1] * 150 + data[p + 2] * 29) >> 8 < cut) continue;
          sr += data[p]; sg += data[p + 1]; sb += data[p + 2]; m++;
        }
      }
      const i = r * cols + c;
      rgb.set([sr / m, sg / m, sb / m], i * 3);
      lum[i] = cut;
    }
  }
  const top = Float32Array.from(lum).sort()[Math.floor(lum.length * 0.9)];
  const trust = trusted(rgb, lum);
  // 彩色的卡片、海报没有白纸可参考：只按最亮处整体拉开，不逐处校正，颜色才不会变
  if (!trust) return { cols: 1, rows: 1, rgb: new Float32Array(3).fill(Math.min(255, top * 1.25)) };
  borrow(rgb, lum, trust, cols, rows);

  // 整格都是黑字时，从旁边借纸的颜色：取周围最亮的，再收回来（形态学闭运算）
  const pick = (from: Float32Array, key: Float32Array, reach: number, brighter: boolean): [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] => {
    const out = new Float32Array(from.length);
    const k = new Float32Array(key.length);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        let best = r * cols + c;
        for (let y = Math.max(0, r - reach); y <= Math.min(rows - 1, r + reach); y++) {
          for (let x = Math.max(0, c - reach); x <= Math.min(cols - 1, c + reach); x++) {
            const j = y * cols + x;
            if (brighter ? key[j] > key[best] : key[j] < key[best]) best = j;
          }
        }
        const i = r * cols + c;
        out.set(from.subarray(best * 3, best * 3 + 3), i * 3);
        k[i] = key[best];
      }
    }
    return [out, k];
  };
  let key: Float32Array<ArrayBuffer> = lum;
  [rgb, key] = pick(rgb, key, 1, true);
  [rgb, key] = pick(rgb, key, 1, false);
  // 大块的深灰是图片，不是阴影：不把它提得比 3.2 倍还亮
  for (let i = 0; i < key.length; i++) {
    const least = top / 3.2;
    if (key[i] < least) for (let ch = 0; ch < 3; ch++) rgb[i * 3 + ch] = Math.max(rgb[i * 3 + ch], least);
  }
  // 抹平格子之间的台阶
  for (let pass = 0; pass < 1; pass++) {
    const out = new Float32Array(rgb.length);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        let n = 0;
        const s = [0, 0, 0];
        for (let y = Math.max(0, r - 1); y <= Math.min(rows - 1, r + 1); y++) {
          for (let x = Math.max(0, c - 1); x <= Math.min(cols - 1, c + 1); x++, n++) for (let ch = 0; ch < 3; ch++) s[ch] += rgb[(y * cols + x) * 3 + ch];
        }
        for (let ch = 0; ch < 3; ch++) out[(r * cols + c) * 3 + ch] = s[ch] / n;
      }
    }
    rgb = out;
  }
  return { cols, rows, rgb };
}

/** 哪些格子像纸：颜色和页面上多数亮处差不多。插图、彩色色块不算。整页都找不到纸时返回 null。 */
function trusted(rgb: Float32Array, lum: Float32Array): Uint8Array | null {
  const mid = (list: number[]) => list.sort((a, b) => a - b)[list.length >> 1];
  const bright = Float32Array.from(lum).sort()[Math.floor(lum.length * 0.6)];
  const ref: number[] = [];
  for (let i = 0; i < lum.length; i++) if (lum[i] >= bright) ref.push(i);
  const tint = (i: number, ch: number) => rgb[i * 3 + ch] / (lum[i] + 1);
  const [r0, b0] = [mid(ref.map((i) => tint(i, 0))), mid(ref.map((i) => tint(i, 2)))];
  // 灯光下的白纸会发黄，但不会像彩纸那么浓
  if (Math.max(r0, b0, 1) - Math.min(r0, b0, 1) > 0.55) return null;
  const ok = Uint8Array.from(lum, (_, i) => (Math.abs(tint(i, 0) - r0) + Math.abs(tint(i, 2) - b0) < 0.25 ? 1 : 0));
  return ok.reduce((s, v) => s + v, 0) >= ok.length * 0.2 ? ok : null;
}

/** 不像纸的格子，用周围纸的颜色一圈一圈填进来。 */
function borrow(rgb: Float32Array, lum: Float32Array, ok: Uint8Array, cols: number, rows: number): void {
  for (let left = ok.length; left > 0; left--) {
    const ring: { i: number; v: number[] }[] = [];
    for (let i = 0; i < ok.length; i++) {
      if (ok[i]) continue;
      const v = [0, 0, 0, 0];
      let n = 0;
      for (let y = Math.max(0, Math.floor(i / cols) - 1); y <= Math.min(rows - 1, Math.floor(i / cols) + 1); y++) {
        for (let x = Math.max(0, (i % cols) - 1); x <= Math.min(cols - 1, (i % cols) + 1); x++) {
          const j = y * cols + x;
          if (!ok[j]) continue;
          for (let ch = 0; ch < 3; ch++) v[ch] += rgb[j * 3 + ch];
          v[3] += lum[j];
          n++;
        }
      }
      if (n) ring.push({ i, v: v.map((k) => k / n) });
    }
    if (!ring.length) return;
    for (const { i, v } of ring) { rgb.set(v.slice(0, 3), i * 3); lum[i] = v[3]; ok[i] = 1; }
  }
}

/** 对整张 width×height 图里第 y0 行起的若干行做扫描效果，直接改 data。 */
export function applyScan(data: Uint8ClampedArray, width: number, height: number, y0: number, paper: Paper, { mode, strength }: Scan): void {
  if (mode === 'none') return;
  const s = strength / 100;
  // 除以纸面后，纸是 1，字接近 0。white 以上变纯白，black 以下变纯黑
  const white = 1 - 0.2 * s;
  const black = 0.36 * s;
  // 中间调压暗一点，铅笔字和细笔画不会淡掉。查表比逐个像素算乘方快得多
  const tone = new Uint8ClampedArray(1025);
  for (let i = 0; i <= 1024; i++) tone[i] = 255 * Math.max(0, Math.min(1, (i / 1024 - black) / (white - black))) ** (1 + 0.8 * s);
  const curve = (v: number) => tone[Math.min(1024, (v * 1024) | 0)];
  // 黑白：低于 cut 的算字，中间留一小段灰，边缘不会有锯齿
  const cut = 0.5 + 0.4 * s;
  const soft = 0.07;
  const { cols, rows, rgb } = paper;
  const line = new Float32Array(cols * 3);
  const count = data.length / 4 / width;
  for (let r = 0, p = 0; r < count; r++) {
    const gy = Math.min(rows - 1, Math.max(0, ((y0 + r + 0.5) / height) * rows - 0.5));
    const iy = Math.floor(gy);
    const fy = gy - iy;
    const below = Math.min(rows - 1, iy + 1);
    for (let i = 0; i < cols * 3; i++) line[i] = rgb[iy * cols * 3 + i] * (1 - fy) + rgb[below * cols * 3 + i] * fy;
    for (let x = 0; x < width; x++, p += 4) {
      const gx = Math.min(cols - 1, Math.max(0, ((x + 0.5) / width) * cols - 0.5));
      const ix = Math.floor(gx);
      const fx = gx - ix;
      const a = ix * 3;
      const b = Math.min(cols - 1, ix + 1) * 3;
      const vr = data[p] / (line[a] * (1 - fx) + line[b] * fx + 1);
      const vg = data[p + 1] / (line[a + 1] * (1 - fx) + line[b + 1] * fx + 1);
      const vb = data[p + 2] / (line[a + 2] * (1 - fx) + line[b + 2] * fx + 1);
      if (mode === 'color') {
        data[p] = curve(vr);
        data[p + 1] = curve(vg);
        data[p + 2] = curve(vb);
        continue;
      }
      const v = vr * 0.299 + vg * 0.587 + vb * 0.114;
      data[p] = data[p + 1] = data[p + 2] = mode === 'gray' ? curve(v) : (255 * (v - cut + soft)) / (soft * 2);
    }
  }
}
