/** 调色（纯函数）。所有调整合成一个 3×4 颜色矩阵，对每个像素只算一次。 */

export type Preset = 'none' | 'vivid' | 'mono' | 'warm' | 'cool' | 'vintage';
export const PRESETS: readonly Preset[] = ['none', 'vivid', 'mono', 'warm', 'cool', 'vintage'];

export interface Adjust {
  /** 以下都是 -100 到 100，0 为不变 */
  brightness: number;
  contrast: number;
  saturation: number;
  warmth: number;
  preset: Preset;
}

export const NO_ADJUST: Adjust = { brightness: 0, contrast: 0, saturation: 0, warmth: 0, preset: 'none' };

/** 每行 [r, g, b, 偏移]，通道范围 0 到 255 */
export type ColorMat = readonly number[];
const ID: ColorMat = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];

/** 先 q 后 p。 */
function mul(p: ColorMat, q: ColorMat): ColorMat {
  const out: number[] = [];
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 4; c++) {
      let v = c === 3 ? p[r * 4 + 3] : 0;
      for (let k = 0; k < 3; k++) v += p[r * 4 + k] * q[k * 4 + c];
      out.push(v);
    }
  }
  return out;
}

const saturate = (s: number): ColorMat => {
  const [r, g, b] = [0.2126 * (1 - s), 0.7152 * (1 - s), 0.0722 * (1 - s)];
  return [r + s, g, b, 0, r, g + s, b, 0, r, g, b + s, 0];
};
const contrast = (k: number): ColorMat => {
  const o = 128 * (1 - k);
  return [k, 0, 0, o, 0, k, 0, o, 0, 0, k, o];
};
const brighten = (o: number): ColorMat => [1, 0, 0, o, 0, 1, 0, o, 0, 0, 1, o];
const warm = (t: number): ColorMat => [1 + 0.2 * t, 0, 0, 0, 0, 1 + 0.03 * t, 0, 0, 0, 0, 1 - 0.2 * t, 0];

const PRESET_MATS: Record<Preset, ColorMat> = {
  none: ID,
  vivid: mul(contrast(1.1), saturate(1.4)),
  mono: saturate(0),
  warm: mul(warm(0.6), saturate(1.05)),
  cool: mul(warm(-0.6), saturate(0.95)),
  vintage: mul(brighten(10), mul(contrast(0.88), mul(warm(0.5), saturate(0.55)))),
};

export function colorMatrix(a: Adjust): ColorMat {
  let m = PRESET_MATS[a.preset];
  if (a.saturation) m = mul(saturate(1 + a.saturation / 100), m);
  if (a.warmth) m = mul(warm(a.warmth / 100), m);
  if (a.contrast) m = mul(contrast(1 + a.contrast / (a.contrast > 0 ? 100 : 140)), m);
  if (a.brightness) m = mul(brighten(a.brightness * 0.9), m);
  return m;
}

export const isIdentity = (m: ColorMat): boolean => m.every((v, i) => v === ID[i]);

/** 把颜色矩阵作用到 RGBA 数据。src 和 dst 可以是同一个数组。透明度不变。 */
export function applyMatrix(src: Uint8ClampedArray, dst: Uint8ClampedArray, m: ColorMat): void {
  if (isIdentity(m)) {
    if (src !== dst) dst.set(src);
    return;
  }
  const [a, b, c, d, e, f, g, h, i, j, k, l] = m;
  for (let p = 0; p < src.length; p += 4) {
    const r = src[p];
    const gr = src[p + 1];
    const bl = src[p + 2];
    dst[p] = a * r + b * gr + c * bl + d;
    dst[p + 1] = e * r + f * gr + g * bl + h;
    dst[p + 2] = i * r + j * gr + k * bl + l;
    dst[p + 3] = src[p + 3];
  }
}
