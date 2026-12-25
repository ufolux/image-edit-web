export function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

export function ctx2d(c: HTMLCanvasElement, readBack = false): CanvasRenderingContext2D {
  const ctx = c.getContext('2d', readBack ? { willReadFrequently: true } : undefined);
  if (!ctx) throw new Error('canvas unavailable');
  ctx.imageSmoothingQuality = 'high';
  return ctx;
}

/** 立刻释放画布占的内存（Safari 不会马上回收）。 */
export function freeCanvas(c: HTMLCanvasElement | null | undefined): void {
  if (c) { c.width = 0; c.height = 0; }
}
