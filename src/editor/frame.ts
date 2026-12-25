import { GRADIENTS, frameBox, frameRadius, type Frame } from '../core/frame';

/** 图片的圆角外形。 */
export function imagePath(ctx: CanvasRenderingContext2D, w: number, h: number, f: Frame): void {
  const r = frameRadius(w, h, f);
  ctx.moveTo(r, 0);
  ctx.arcTo(w, 0, w, h, r);
  ctx.arcTo(w, h, 0, h, r);
  ctx.arcTo(0, h, 0, 0, r);
  ctx.arcTo(0, 0, w, 0, r);
  ctx.closePath();
}

/** 画背景和阴影。ctx 已经在图片坐标里。 */
export function paintFrame(ctx: CanvasRenderingContext2D, w: number, h: number, f: Frame): void {
  const box = frameBox(w, h, f);
  const long = Math.max(w, h);
  ctx.save();
  if (f.bg !== 'none') {
    const g = GRADIENTS[f.bg];
    if (g) {
      const fill = ctx.createLinearGradient(box.x, box.y, box.x + box.w, box.y + box.h);
      fill.addColorStop(0, g[0]);
      fill.addColorStop(1, g[1]);
      ctx.fillStyle = fill;
    } else ctx.fillStyle = f.bg;
    ctx.fillRect(box.x, box.y, box.w, box.h);
  }
  if (f.shadow) {
    // 只画在图片外面，透明图片底下不会透出一块黑
    ctx.beginPath();
    ctx.rect(box.x, box.y, box.w, box.h);
    imagePath(ctx, w, h, f);
    ctx.clip('evenodd');
    // 阴影的大小不受画布缩放影响，要自己换算成实际像素
    const px = ctx.getTransform().a;
    const s = f.shadow / 100;
    ctx.shadowColor = `rgb(0 0 0 / ${0.15 + 0.4 * s})`;
    ctx.shadowBlur = long * 0.07 * s * px;
    ctx.shadowOffsetY = long * 0.02 * s * px;
    ctx.fillStyle = '#000';
    ctx.beginPath();
    imagePath(ctx, w, h, f);
    ctx.fill();
  }
  ctx.restore();
}
