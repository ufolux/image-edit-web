import type { Format } from './format';
import { EXT } from './format';
import { fitWithin, type Rect } from './geometry';

export type SizeMode = 'keep' | 'long' | 'percent';

/** 批量缩放后的尺寸。“长边不超过”只缩小不放大。 */
export function targetSize(w: number, h: number, mode: SizeMode, value: number, maxPixels = Infinity, maxSide = Infinity): { w: number; h: number } {
  let k = 1;
  if (mode === 'long') k = Math.min(1, value / Math.max(w, h));
  if (mode === 'percent') k = value / 100;
  const nw = Math.max(1, Math.round(w * k));
  const nh = Math.max(1, Math.round(h * k));
  const fit = fitWithin(nw, nh, maxPixels, maxSide);
  return { w: fit.w, h: fit.h };
}

/** 换成新格式的扩展名；重名时加 (2)、(3)，不会在 ZIP 里互相覆盖。 */
export function outputNames(items: { name: string; format: Format }[]): string[] {
  const used = new Set<string>();
  return items.map(({ name, format }) => {
    const stem = name.replace(/\.[^.]*$/, '').replace(/[\\/:*?"<>|]+/g, '_').trim() || 'image';
    let out = `${stem}.${EXT[format]}`;
    for (let n = 2; used.has(out.toLowerCase()); n++) out = `${stem} (${n}).${EXT[format]}`;
    used.add(out.toLowerCase());
    return out;
  });
}

export type StitchDir = 'v' | 'h';
export interface StitchPlan { w: number; h: number; rects: Rect[]; scaled: boolean }

/**
 * 拼长图：竖着拼时统一宽度，横着拼时统一高度，按最大的那张对齐。
 * @param gap 间距，占统一边长的千分比
 */
export function planStitch(sizes: { w: number; h: number }[], dir: StitchDir, gap: number, maxPixels = Infinity, maxSide = Infinity): StitchPlan {
  // 横着拼就是把宽高对调后竖着拼
  const flip = <T extends { w: number; h: number }>(s: T) => (dir === 'v' ? s : { ...s, w: s.h, h: s.w });
  const items = sizes.map(flip);
  const cross = Math.max(...items.map((s) => s.w));
  const g = (cross * gap) / 1000;
  const lengths = items.map((s) => (s.h * cross) / s.w);
  const total = lengths.reduce((a, b) => a + b, 0) + g * (items.length - 1);
  const k = Math.min(1, Math.sqrt(maxPixels / (cross * total)), maxSide / Math.max(cross, total));
  const width = Math.max(1, Math.floor(cross * k));
  let at = 0;
  // 按累计位置取整，相邻图片之间不会漏出细缝
  const rects = lengths.map((len, i) => {
    const y = Math.round(at * k);
    const end = Math.round((at + len) * k);
    at += len + g;
    return { x: 0, y, w: width, h: Math.max(1, end - y), i };
  });
  const last = rects[rects.length - 1];
  const out = { w: width, h: last.y + last.h };
  return {
    w: dir === 'v' ? out.w : out.h,
    h: dir === 'v' ? out.h : out.w,
    rects: rects.map((r) => (dir === 'v' ? { x: 0, y: r.y, w: r.w, h: r.h } : { x: r.y, y: 0, w: r.h, h: r.w })),
    scaled: k < 1,
  };
}

export type MarkPos = 'br' | 'bl' | 'tr' | 'tl' | 'c' | 'tile';

/** 单个水印的中心点。tw、th 是文字的宽高，边距取短边的 3%。 */
export function markCenter(pos: Exclude<MarkPos, 'tile'>, w: number, h: number, tw: number, th: number): { x: number; y: number } {
  const pad = Math.min(w, h) * 0.03;
  if (pos === 'c') return { x: w / 2, y: h / 2 };
  return {
    x: pos.endsWith('l') ? pad + tw / 2 : w - pad - tw / 2,
    y: pos.startsWith('t') ? pad + th / 2 : h - pad - th / 2,
  };
}
