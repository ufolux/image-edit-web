import type { Pt } from './geometry';

/** 箭头轮廓，沿 x 轴从 -len/2 指到 len/2。t 是线的粗细。 */
export function arrowOutline(len: number, t: number): Pt[] {
  const head = Math.min(len, t * 4.5);
  const x0 = -len / 2;
  const x1 = len / 2;
  const neck = x1 - head;
  const half = head / 1.7;
  return [
    { x: x0, y: -t * 0.3 },
    { x: neck, y: -t / 2 },
    { x: neck - head * 0.12, y: -half },
    { x: x1, y: 0 },
    { x: neck - head * 0.12, y: half },
    { x: neck, y: t / 2 },
    { x: x0, y: t * 0.3 },
  ];
}
export const arrowHeight = (t: number): number => (t * 4.5 * 2) / 1.7;

const n = (v: number) => Math.round(v * 100) / 100;

/** 把手绘的点连成平滑曲线（每两点的中点之间用二次曲线）。 */
export function penPath(pts: Pt[]): string {
  if (!pts.length) return '';
  const [first] = pts;
  if (pts.length === 1) return `M ${n(first.x)} ${n(first.y)} L ${n(first.x + 0.01)} ${n(first.y)}`;
  let d = `M ${n(first.x)} ${n(first.y)}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i];
    const q = pts[i + 1];
    d += ` Q ${n(p.x)} ${n(p.y)} ${n((p.x + q.x) / 2)} ${n((p.y + q.y) / 2)}`;
  }
  const last = pts[pts.length - 1];
  return `${d} L ${n(last.x)} ${n(last.y)}`;
}

/** 给文字描边用的对比色。 */
export function contrastColor(hex: string): string {
  const v = parseInt(hex.replace('#', ''), 16);
  const lum = 0.2126 * ((v >> 16) & 255) + 0.7152 * ((v >> 8) & 255) + 0.0722 * (v & 255);
  return lum > 150 ? '#111111' : '#ffffff';
}
