/**
 * 打码（纯函数）。把画面切成 block×block 的格子，每格只留一个平均色。
 * 预览和导出画的都是这张小图，被遮住的细节不会进入导出的文件。
 */
export interface Cells { data: Uint8ClampedArray<ArrayBuffer>; cols: number; rows: number }

/**
 * @param scale data 相对画面的缩放（预览图可能比画面小）
 * @param block 格子边长，单位是画面像素
 */
export function averageCells(data: Uint8ClampedArray, w: number, h: number, scale: number, block: number): Cells {
  const step = Math.max(1, block * scale);
  const cols = Math.max(1, Math.ceil(w / step - 1e-6));
  const rows = Math.max(1, Math.ceil(h / step - 1e-6));
  const colOf = new Uint32Array(w);
  for (let x = 0; x < w; x++) colOf[x] = Math.min(cols - 1, Math.floor(x / step));
  const sum = new Float64Array(cols * rows * 5);
  for (let y = 0; y < h; y++) {
    const row = Math.min(rows - 1, Math.floor(y / step)) * cols;
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      const s = (row + colOf[x]) * 5;
      const a = data[p + 3];
      sum[s] += data[p] * a;
      sum[s + 1] += data[p + 1] * a;
      sum[s + 2] += data[p + 2] * a;
      sum[s + 3] += a;
      sum[s + 4]++;
    }
  }
  const out = new Uint8ClampedArray(cols * rows * 4);
  for (let i = 0; i < cols * rows; i++) {
    const a = sum[i * 5 + 3];
    if (a > 0) {
      out[i * 4] = sum[i * 5] / a;
      out[i * 4 + 1] = sum[i * 5 + 1] / a;
      out[i * 4 + 2] = sum[i * 5 + 2] / a;
    }
    out[i * 4 + 3] = a / (sum[i * 5 + 4] || 1);
  }
  return { data: out, cols, rows };
}

/** 强度 1 到 5 对应的格子边长。按图片大小换算，大图小图看起来一样糊。 */
export function blockFor(strength: number, w: number, h: number): number {
  const k = [0.5, 0.75, 1, 1.5, 2.5][Math.min(5, Math.max(1, Math.round(strength))) - 1];
  return Math.max(6, Math.round((Math.max(w, h) / 45) * k));
}
export function strengthOf(block: number, w: number, h: number): number {
  let best = 1;
  for (let s = 2; s <= 5; s++) if (Math.abs(blockFor(s, w, h) - block) < Math.abs(blockFor(best, w, h) - block)) best = s;
  return best;
}
