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

/** 缩放成指定大小的新画布。大幅缩小时先逐级减半，避免锯齿。 */
export function scaled(src: HTMLCanvasElement, w: number, h: number): HTMLCanvasElement {
  let img = src;
  while (img.width > w * 2 && img.height > h * 2) {
    const half = makeCanvas(img.width / 2, img.height / 2);
    ctx2d(half).drawImage(img, 0, 0, half.width, half.height);
    if (img !== src) freeCanvas(img);
    img = half;
  }
  const out = makeCanvas(w, h);
  ctx2d(out).drawImage(img, 0, 0, out.width, out.height);
  if (img !== src) freeCanvas(img);
  return out;
}
