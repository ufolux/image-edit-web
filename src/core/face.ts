/**
 * 找人脸：YuNet（Shiqi Yu，MIT，opencv_zoo 里的 2023mar 版）。
 *
 * 模型只有 5.3 万个参数，用到的运算就几种，所以直接在这里算，不带推理框架。
 * 参数按网络里卷积的先后顺序排成一个半精度浮点文件（yunet.bin，约 106 KB）。
 * 全部在本机计算。这里只找位置，不认是谁，也不改图片。
 */
import type { Pt } from './geometry';

export interface Face {
  score: number;
  x: number; y: number; w: number; h: number;
  /** 画面左边的眼睛、右边的眼睛、鼻尖、左嘴角、右嘴角 */
  pts: [Pt, Pt, Pt, Pt, Pt];
}

interface Map3 { c: number; w: number; h: number; d: Float32Array }

/** 半精度转单精度。Float16Array 还不是每个浏览器都有。 */
export function fromHalf(bytes: ArrayBuffer): Float32Array {
  const view = new DataView(bytes);
  const out = new Float32Array(bytes.byteLength / 2);
  for (let i = 0; i < out.length; i++) {
    const v = view.getUint16(i * 2, true);
    const e = (v >> 10) & 31;
    const m = v & 1023;
    out[i] = (v & 0x8000 ? -1 : 1) * (e ? 2 ** (e - 15) * (1 + m / 1024) : 2 ** -14 * (m / 1024));
  }
  return out;
}

/** 网络里数据走过的尺寸每级减半，共五级，所以输入边长要是 32 的倍数。 */
export const STEP = 32;

export class YuNet {
  private at = 0;
  constructor(private weights: Float32Array) {}

  private take(n: number): Float32Array {
    const part = this.weights.subarray(this.at, this.at + n);
    this.at += n;
    return part;
  }

  /** 普通的 3×3 卷积，步长 2。只有第一层用。 */
  private first(src: Map3, c: number): Map3 {
    const k = this.take(c * src.c * 9);
    const b = this.take(c);
    const w = src.w >> 1;
    const h = src.h >> 1;
    const d = new Float32Array(c * w * h);
    for (let o = 0; o < c; o++) {
      const out = d.subarray(o * w * h, (o + 1) * w * h).fill(b[o]);
      for (let i = 0; i < src.c; i++) {
        const from = src.d.subarray(i * src.w * src.h, (i + 1) * src.w * src.h);
        for (let ky = 0; ky < 3; ky++) {
          for (let kx = 0; kx < 3; kx++) {
            const v = k[(o * src.c + i) * 9 + ky * 3 + kx];
            for (let y = 0; y < h; y++) {
              const sy = y * 2 + ky - 1;
              if (sy < 0 || sy >= src.h) continue;
              for (let x = 0; x < w; x++) {
                const sx = x * 2 + kx - 1;
                if (sx >= 0 && sx < src.w) out[y * w + x] += v * from[sy * src.w + sx];
              }
            }
          }
        }
      }
    }
    return { c, w, h, d };
  }

  /** 1×1 卷积，再逐通道 3×3 卷积。 */
  private pair(src: Map3, c: number): Map3 {
    const { w, h } = src;
    const n = w * h;
    const k1 = this.take(c * src.c);
    const b1 = this.take(c);
    const k2 = this.take(c * 9);
    const b2 = this.take(c);
    const d = new Float32Array(c * n);
    const mid = new Float32Array(n);
    for (let o = 0; o < c; o++) {
      mid.fill(b1[o]);
      for (let i = 0; i < src.c; i++) {
        const v = k1[o * src.c + i];
        const base = i * n;
        for (let p = 0; p < n; p++) mid[p] += v * src.d[base + p];
      }
      const out = d.subarray(o * n, (o + 1) * n).fill(b2[o]);
      for (let ky = -1; ky <= 1; ky++) {
        for (let kx = -1; kx <= 1; kx++) {
          const v = k2[o * 9 + (ky + 1) * 3 + kx + 1];
          for (let y = Math.max(0, -ky); y < h - Math.max(0, ky); y++) {
            const row = y * w;
            const shift = ky * w + kx;
            for (let x = Math.max(0, -kx); x < w - Math.max(0, kx); x++) out[row + x] += v * mid[row + x + shift];
          }
        }
      }
    }
    return { c, w, h, d };
  }

  /** @param bgr 三个通道依次排开，顺序是蓝、绿、红，数值 0 到 255 */
  run(bgr: Float32Array, w: number, h: number, min = 0.6): Face[] {
    this.at = 0;
    const relu = (m: Map3) => { for (let i = 0; i < m.d.length; i++) if (m.d[i] < 0) m.d[i] = 0; return m; };
    const unit = (m: Map3, c: number) => relu(this.pair(m, c));
    let m = relu(this.first({ c: 3, w, h, d: bgr }, 16));
    m = halve(unit(m, 16));
    m = unit(unit(m, 16), 32);
    m = halve(unit(unit(m, 32), 64));
    const s8 = unit(unit(m, 64), 64);
    const s16 = unit(unit(halve(s8), 64), 64);
    const s32 = unit(unit(halve(s16), 64), 64);
    const p32 = unit(s32, 64);
    const p16 = unit(plusDouble(s16, p32), 64);
    const p8 = unit(plusDouble(s8, p16), 64);
    const levels = [p8, p16, p32];
    const cls = levels.map((l) => this.pair(l, 1));
    const box = levels.map((l) => this.pair(l, 4));
    const obj = levels.map((l) => this.pair(l, 1));
    const kps = levels.map((l) => this.pair(l, 10));

    const found: Face[] = [];
    levels.forEach(({ w: gw, h: gh }, l) => {
      const s = 8 << l;
      const n = gw * gh;
      for (let i = 0; i < n; i++) {
        const score = Math.sqrt(sigmoid(cls[l].d[i]) * sigmoid(obj[l].d[i]));
        if (score < min) continue;
        const gx = i % gw;
        const gy = (i - gx) / gw;
        const b = (k: number) => box[l].d[k * n + i];
        const bw = Math.exp(b(2)) * s;
        const bh = Math.exp(b(3)) * s;
        const pt = (k: number): Pt => ({ x: (kps[l].d[k * 2 * n + i] + gx) * s, y: (kps[l].d[(k * 2 + 1) * n + i] + gy) * s });
        found.push({ score, x: (b(0) + gx) * s - bw / 2, y: (b(1) + gy) * s - bh / 2, w: bw, h: bh, pts: [pt(0), pt(1), pt(2), pt(3), pt(4)] });
      }
    });
    return dedupe(found);
  }
}

const sigmoid = (v: number) => 1 / (1 + Math.exp(-v));

function halve(src: Map3): Map3 {
  const w = src.w >> 1;
  const h = src.h >> 1;
  const d = new Float32Array(src.c * w * h);
  for (let c = 0, o = 0; c < src.c; c++) {
    for (let y = 0; y < h; y++) {
      let p = (c * src.h + y * 2) * src.w;
      for (let x = 0; x < w; x++, p += 2) d[o++] = Math.max(src.d[p], src.d[p + 1], src.d[p + src.w], src.d[p + src.w + 1]);
    }
  }
  return { c: src.c, w, h, d };
}

/** big 加上放大一倍的 small。 */
function plusDouble(big: Map3, small: Map3): Map3 {
  const d = new Float32Array(big.d);
  for (let c = 0, o = 0; c < big.c; c++) {
    for (let y = 0; y < big.h; y++) {
      const p = (c * small.h + (y >> 1)) * small.w;
      for (let x = 0; x < big.w; x++) d[o++] += small.d[p + (x >> 1)];
    }
  }
  return { ...big, d };
}

/** 同一张脸会被找到很多次，只留分数最高的。 */
function dedupe(list: Face[]): Face[] {
  const kept: Face[] = [];
  for (const f of list.sort((a, b) => b.score - a.score)) {
    const same = kept.some((k) => {
      const iw = Math.min(f.x + f.w, k.x + k.w) - Math.max(f.x, k.x);
      const ih = Math.min(f.y + f.h, k.y + k.h) - Math.max(f.y, k.y);
      return iw > 0 && ih > 0 && (iw * ih) / (f.w * f.h + k.w * k.h - iw * ih) > 0.3;
    });
    if (!same) kept.push(f);
  }
  return kept;
}

/** 在一张图里找脸。图要先缩到长边 320 左右，坐标按这张图算。 */
export function findFaces(net: YuNet, rgba: Uint8ClampedArray, w: number, h: number): Face[] {
  const W = Math.ceil(w / STEP) * STEP;
  const H = Math.ceil(h / STEP) * STEP;
  const bgr = new Float32Array(3 * W * H);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      for (let c = 0; c < 3; c++) bgr[((2 - c) * H + y) * W + x] = rgba[(y * w + x) * 4 + c];
    }
  }
  return net.run(bgr, W, H);
}
