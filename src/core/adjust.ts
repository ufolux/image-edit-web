/** 调色（纯函数）。调整合成 3×4 颜色矩阵，有的滤镜再加一条曲线。 */

export const PRESETS = [
  'none', 'vivid', 'fresh', 'soft', 'warm', 'sunset', 'cool', 'teal', 'film', 'fade', 'vintage', 'sepia', 'mono', 'noir',
] as const;
export type Preset = (typeof PRESETS)[number];

export interface Adjust {
  /** 以下都是 -100 到 100，0 为不变 */
  brightness: number;
  contrast: number;
  saturation: number;
  warmth: number;
  preset: Preset;
  /** 滤镜强度，0 到 100 */
  amount: number;
  /** 暗角，0 到 100 */
  vignette: number;
}

export const NO_ADJUST: Adjust = { brightness: 0, contrast: 0, saturation: 0, warmth: 0, preset: 'none', amount: 100, vignette: 0 };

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

/** 曲线的控制点 [输入, 输出]，两头是 0 和 255，中间用直线相连 */
type Points = readonly (readonly [number, number])[];
interface Recipe { mat: ColorMat; /** r、g、b 各一条曲线，只给一条就三个通道共用 */ curves?: readonly Points[] }

const RECIPES: Record<Preset, Recipe> = {
  none: { mat: ID },
  vivid: { mat: mul(contrast(1.1), saturate(1.4)) },
  fresh: { mat: mul(warm(-0.15), saturate(1.18)), curves: [[[0, 6], [64, 78], [128, 148], [192, 208], [255, 255]]] },
  soft: { mat: saturate(0.92), curves: [[[0, 24], [64, 84], [128, 142], [192, 198], [255, 248]]] },
  warm: { mat: mul(warm(0.6), saturate(1.05)) },
  sunset: { mat: mul(warm(0.5), saturate(1.1)), curves: [[[0, 14], [128, 146], [255, 255]], [[0, 2], [128, 124], [255, 240]], [[0, 34], [128, 112], [255, 205]]] },
  cool: { mat: mul(warm(-0.6), saturate(0.95)) },
  teal: { mat: saturate(1.12), curves: [[[0, 0], [64, 48], [128, 130], [192, 212], [255, 255]], [[0, 8], [128, 128], [255, 246]], [[0, 36], [64, 84], [128, 128], [192, 172], [255, 224]]] },
  film: { mat: saturate(0.85), curves: [[[0, 18], [64, 62], [128, 134], [192, 204], [255, 246]], [[0, 20], [64, 62], [128, 131], [192, 199], [255, 244]], [[0, 34], [64, 72], [128, 126], [192, 184], [255, 228]]] },
  fade: { mat: saturate(0.75), curves: [[[0, 44], [128, 138], [255, 236]]] },
  vintage: { mat: mul(brighten(10), mul(contrast(0.88), mul(warm(0.5), saturate(0.55)))) },
  sepia: { mat: [0.393, 0.769, 0.189, -14, 0.349, 0.686, 0.168, -14, 0.272, 0.534, 0.131, -14] },
  mono: { mat: saturate(0) },
  noir: { mat: saturate(0), curves: [[[0, 0], [64, 30], [128, 126], [192, 224], [255, 255]]] },
};

/** 用户拉的四个滑块合成的矩阵，作用在 m 之后。 */
function sliders(a: Adjust, m: ColorMat): ColorMat {
  if (a.saturation) m = mul(saturate(1 + a.saturation / 100), m);
  if (a.warmth) m = mul(warm(a.warmth / 100), m);
  if (a.contrast) m = mul(contrast(1 + a.contrast / (a.contrast > 0 ? 100 : 140)), m);
  if (a.brightness) m = mul(brighten(a.brightness * 0.9), m);
  return m;
}

/** 一次调色要做的全部事情：矩阵 → 曲线 → 矩阵。没有曲线时两个矩阵合成一个。 */
export interface Effect { mat: ColorMat; curve: Uint8ClampedArray | null; after: ColorMat }

export function effectOf(a: Adjust): Effect {
  const { mat, curves } = RECIPES[a.preset];
  const k = a.amount / 100;
  const m = k === 1 ? mat : mat.map((v, i) => ID[i] + (v - ID[i]) * k);
  if (!curves || !k) return { mat: sliders(a, m), curve: null, after: ID };
  const curve = new Uint8ClampedArray(768);
  for (let ch = 0; ch < 3; ch++) {
    const pts = curves[ch % curves.length];
    for (let v = 0, j = 0; v < 256; v++) {
      if (v > pts[j + 1][0]) j++;
      const [[x0, y0], [x1, y1]] = [pts[j], pts[j + 1]];
      curve[ch * 256 + v] = v + (y0 + ((y1 - y0) * (v - x0)) / (x1 - x0) - v) * k;
    }
  }
  return { mat: m, curve, after: sliders(a, ID) };
}

/** 把一次调色作用到 RGBA 数据。src 和 dst 可以是同一个数组。 */
export function applyEffect(src: Uint8ClampedArray, dst: Uint8ClampedArray, { mat, curve, after }: Effect): void {
  applyMatrix(src, dst, mat);
  if (!curve) return;
  for (let p = 0; p < dst.length; p += 4) {
    dst[p] = curve[dst[p]];
    dst[p + 1] = curve[256 + dst[p + 1]];
    dst[p + 2] = curve[512 + dst[p + 2]];
  }
  if (!isIdentity(after)) applyMatrix(dst, dst, after);
}

/**
 * 暗角：离中心越远越暗。data 是整张 w×h 图里第 y0 行起的若干行。
 * @param stride 每行像素数。打码的格子会比图片多出一点，所以和 w 分开给
 */
export function applyVignette(data: Uint8ClampedArray, stride: number, w: number, h: number, y0: number, amount: number): void {
  if (!amount) return;
  const deep = (amount / 100) * 0.85;
  const rows = data.length / 4 / stride;
  for (let r = 0, p = 0; r < rows; r++) {
    const dy = ((y0 + r + 0.5) / h) * 2 - 1;
    for (let x = 0; x < stride; x++, p += 4) {
      const dx = ((x + 0.5) / w) * 2 - 1;
      // 角上是 2，边的中点是 1。中间三成完全不变
      const t = Math.min(1, Math.max(0, ((dx * dx + dy * dy) / 2 - 0.15) / 0.85));
      const k = 1 - deep * t * t * (3 - 2 * t);
      data[p] *= k;
      data[p + 1] *= k;
      data[p + 2] *= k;
    }
  }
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
