import { GRADIENTS } from '../core/frame';
import { placeImage, planLook, type Look, type Tree, type View } from '../core/collage';
import type { Rect } from '../core/geometry';
import { ctx2d, freeCanvas, makeCanvas, scaled } from '../io/canvas';

export function paintBackground(ctx: CanvasRenderingContext2D, w: number, h: number, bg: string): void {
  const g = GRADIENTS[bg];
  if (g) {
    const fill = ctx.createLinearGradient(0, 0, w, h);
    fill.addColorStop(0, g[0]);
    fill.addColorStop(1, g[1]);
    ctx.fillStyle = fill;
  } else ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
}

/** 格子的四边各自取整，相邻的格子之间不会漏出细缝。 */
export const snap = (r: Rect): Rect => {
  const x = Math.round(r.x);
  const y = Math.round(r.y);
  return { x, y, w: Math.max(1, Math.round(r.x + r.w) - x), h: Math.max(1, Math.round(r.y + r.h) - y) };
};

/** 把一张图画进格子。w、h 是原图大小，img 可以是它的缩小版。fine 时逐级缩小，导出用。 */
export function paintCell(ctx: CanvasRenderingContext2D, cell: Rect, radius: number, img: HTMLCanvasElement, w: number, h: number, view: View, fine = false): void {
  const p = placeImage(cell, w, h, view);
  const r = Math.min(radius, cell.w / 2, cell.h / 2);
  // 只取露出来的那部分，放大时不会产生巨大的临时画布
  const x0 = Math.max(cell.x, p.x);
  const y0 = Math.max(cell.y, p.y);
  const x1 = Math.min(cell.x + cell.w, p.x + p.w);
  const y1 = Math.min(cell.y + cell.h, p.y + p.h);
  const k = img.width / p.w;
  const ky = img.height / p.h;
  const src = { x: (x0 - p.x) * k, y: (y0 - p.y) * ky, w: (x1 - x0) * k, h: (y1 - y0) * ky };
  ctx.save();
  if (r > 0) {
    // 圆角跟着看得见的图片走：图片没填满格子时，角也是圆的
    ctx.beginPath();
    ctx.moveTo(x0 + r, y0);
    ctx.arcTo(x1, y0, x1, y1, r);
    ctx.arcTo(x1, y1, x0, y1, r);
    ctx.arcTo(x0, y1, x0, y0, r);
    ctx.arcTo(x0, y0, x1, y0, r);
    ctx.closePath();
    ctx.clip();
  }
  if (fine && src.w > (x1 - x0) * 2 && src.h > (y1 - y0) * 2) {
    const part = makeCanvas(src.w, src.h);
    ctx2d(part).drawImage(img, src.x, src.y, src.w, src.h, 0, 0, part.width, part.height);
    const small = scaled(part, x1 - x0, y1 - y0);
    freeCanvas(part);
    ctx.drawImage(small, x0, y0, x1 - x0, y1 - y0);
    freeCanvas(small);
  } else ctx.drawImage(img, src.x, src.y, src.w, src.h, x0, y0, x1 - x0, y1 - y0);
  ctx.restore();
}

export interface Shot { w: number; h: number; view: View }

/** 按原图画出成品。一次只解码一张，免得占满内存。 */
export async function renderCollage(tree: Tree, look: Look, long: number, shots: Shot[], load: (i: number) => Promise<HTMLCanvasElement>): Promise<HTMLCanvasElement> {
  const plan = planLook(tree, look, long);
  const canvas = makeCanvas(plan.w, plan.h);
  const ctx = ctx2d(canvas);
  paintBackground(ctx, plan.w, plan.h, look.bg);
  for (const [i, s] of shots.entries()) {
    const img = await load(i);
    paintCell(ctx, snap(plan.cells[i]), plan.radius, img, s.w, s.h, s.view, true);
    freeCanvas(img);
  }
  return canvas;
}
