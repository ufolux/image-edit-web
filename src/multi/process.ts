import { markCenter, planStitch, targetSize, type MarkPos, type SizeMode, type StitchDir } from '../core/batch';
import type { Format } from '../core/format';
import { ctx2d, freeCanvas, makeCanvas, scaled } from '../io/canvas';
import { encode } from '../io/export';
import { MAX_PIXELS, MAX_SIDE } from '../io/limits';
import { loadImage } from '../io/load';

export interface BatchOptions {
  size: SizeMode;
  value: number;
  format: Format | 'keep';
  quality: number;
  mark: string;
  pos: MarkPos;
  opacity: number;
}

const FONT = 'system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif';

export function drawMark(ctx: CanvasRenderingContext2D, w: number, h: number, text: string, pos: MarkPos, opacity: number): void {
  if (!text) return;
  const size = Math.max(10, Math.max(w, h) / 32);
  ctx.save();
  ctx.font = `600 ${size}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.globalAlpha = opacity / 100;
  ctx.fillStyle = '#fff';
  ctx.strokeStyle = 'rgb(0 0 0 / .55)';
  ctx.lineWidth = size / 9;
  ctx.lineJoin = 'round';
  // 白字加深色描边，深浅背景上都看得见
  const put = (x: number, y: number) => { ctx.strokeText(text, x, y); ctx.fillText(text, x, y); };
  const tw = ctx.measureText(text).width;
  if (pos === 'tile') {
    ctx.translate(w / 2, h / 2);
    ctx.rotate(-Math.PI / 7);
    const r = Math.hypot(w, h) / 2;
    const dx = tw + size * 3;
    const dy = size * 5;
    for (let row = -Math.ceil(r / dy); row * dy <= r; row++) {
      for (let col = -Math.ceil(r / dx) - 1; col * dx <= r + dx; col++) put(col * dx + (row % 2 ? dx / 2 : 0), row * dy);
    }
  } else {
    const p = markCenter(pos, w, h, tw + ctx.lineWidth, size);
    put(p.x, p.y);
  }
  ctx.restore();
}

export const formatOf = (file: File, choice: Format | 'keep'): Format => {
  if (choice !== 'keep') return choice;
  if (/^image\/(jpeg|hei[cf])$/.test(file.type) || /\.(jpe?g|hei[cf])$/i.test(file.name)) return 'jpeg';
  return file.type === 'image/webp' ? 'webp' : 'png';
};

export async function processOne(file: File, o: BatchOptions): Promise<{ blob: Blob; w: number; h: number }> {
  const src = await loadImage(file);
  const size = targetSize(src.w, src.h, o.size, o.value, MAX_PIXELS, MAX_SIDE);
  const out = size.w === src.w && size.h === src.h ? src.canvas : scaled(src.canvas, size.w, size.h);
  if (out !== src.canvas) freeCanvas(src.canvas);
  try {
    drawMark(ctx2d(out), out.width, out.height, o.mark, o.pos, o.opacity);
    return { blob: await encode(out, formatOf(file, o.format), o.quality), w: out.width, h: out.height };
  } finally {
    freeCanvas(out);
  }
}

export async function stitch(files: File[], sizes: { w: number; h: number }[], dir: StitchDir, gap: number, color: string) {
  const plan = planStitch(sizes, dir, gap, MAX_PIXELS, MAX_SIDE);
  const canvas = makeCanvas(plan.w, plan.h);
  const ctx = ctx2d(canvas);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, plan.w, plan.h);
  for (const [i, file] of files.entries()) {
    const src = await loadImage(file);
    const r = plan.rects[i];
    const fit = scaled(src.canvas, r.w, r.h);
    ctx.drawImage(fit, r.x, r.y);
    freeCanvas(fit);
    freeCanvas(src.canvas);
  }
  return { canvas, scaled: plan.scaled };
}
