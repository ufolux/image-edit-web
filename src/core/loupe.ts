import type { Pt } from './geometry';

/** 放大镜的直径 */
export const LOUPE = 128;
/** 放大镜边缘离手指的距离，要大过手指遮住的范围 */
const GAP = 40;

/** 放大镜中心放在哪里。平时在手指上方；上面放不下就放到旁边，靠画面中间的那一侧。 */
export function loupeAt(p: Pt, w: number, h: number): Pt {
  const r = LOUPE / 2;
  const far = r + GAP;
  const keep = (v: number, size: number) => Math.min(Math.max(v, r + 4), Math.max(r + 4, size - r - 4));
  if (p.y - far >= r + 4) return { x: keep(p.x, w), y: p.y - far };
  return { x: keep(p.x + (p.x < w / 2 ? far : -far), w), y: keep(p.y, h) };
}

/** 放大到屏幕上的多少倍：比画面大三倍；小图已经很大时少放一点，不然只剩几个色块。 */
export const loupeScale = (zoom: number): number => Math.max(zoom * 1.5, Math.min(zoom * 3, 8));
