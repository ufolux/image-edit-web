import type { Rect } from './geometry';

/** 截图美化：在图片外面加一圈背景。长度单位都是图片长边的千分之一。 */
export interface Frame {
  /** 'none' 透明、'#rrggbb' 纯色，或 GRADIENTS 里的名字 */
  bg: string;
  pad: number;
  radius: number;
  /** 0 到 100 */
  shadow: number;
  /** 成品宽高比，null 为四边留白一样宽 */
  ratio: number | null;
}

export const GRADIENTS: Record<string, readonly [string, string]> = {
  teal: ['#5eead4', '#0f766e'],
  sky: ['#7dd3fc', '#4f46e5'],
  dusk: ['#f9a8d4', '#7c3aed'],
  sunset: ['#fde68a', '#ef4444'],
  forest: ['#bef264', '#15803d'],
  slate: ['#94a3b8', '#1e293b'],
};

export const START_FRAME: Frame = { bg: 'sky', pad: 80, radius: 16, shadow: 50, ratio: null };

/** 成品在图片坐标里的范围，都是整数，图片像素不会被重新取样。 */
export function frameBox(w: number, h: number, f: Frame | null): Rect {
  if (!f) return { x: 0, y: 0, w, h };
  const pad = Math.round((Math.max(w, h) * f.pad) / 1000);
  let W = w + pad * 2;
  let H = h + pad * 2;
  if (f.ratio) {
    if (W / H < f.ratio) W = Math.round(H * f.ratio); else H = Math.round(W / f.ratio);
  }
  // 取整后左右可能差 1 像素，减 0 是为了不出现 -0
  return { x: 0 - Math.floor((W - w) / 2), y: 0 - Math.floor((H - h) / 2), w: W, h: H };
}

/** 圆角半径，不超过短边的一半。 */
export const frameRadius = (w: number, h: number, f: Frame): number => Math.min((Math.max(w, h) * f.radius) / 1000, w / 2, h / 2);
