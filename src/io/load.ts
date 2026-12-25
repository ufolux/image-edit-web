import { fitWithin } from '../core/geometry';
import type { Key } from '../i18n';
import { ctx2d, makeCanvas } from './canvas';
import { MAX_PIXELS, MAX_SIDE } from './limits';

export class UserError extends Error {
  constructor(public key: Key) { super(key); }
}

export interface Source {
  canvas: HTMLCanvasElement;
  w: number;
  h: number;
  name: string;
  type: string;
  /** 原图超过上限，已经缩小 */
  scaled: boolean;
}

const isHeic = (f: File) => /image\/hei[cf]/.test(f.type) || /\.hei[cf]$/i.test(f.name);

/** 解码图片。用 <img> 而不是 createImageBitmap，因为它在各浏览器里都会按 EXIF 方向转正。 */
export async function loadImage(file: File): Promise<Source> {
  if (file.type && !file.type.startsWith('image/')) throw new UserError('msg.notimage');
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    try {
      await img.decode();
    } catch {
      throw new UserError(isHeic(file) ? 'msg.heic' : 'msg.decode');
    }
    // 没有固有尺寸的 SVG 会得到 0
    const w = img.naturalWidth || 1024;
    const h = img.naturalHeight || 1024;
    const fit = fitWithin(w, h, MAX_PIXELS, MAX_SIDE);
    const canvas = makeCanvas(fit.w, fit.h);
    ctx2d(canvas).drawImage(img, 0, 0, fit.w, fit.h);
    return { canvas, w: fit.w, h: fit.h, name: file.name || 'image.png', type: file.type, scaled: fit.k < 1 };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function firstImage(list: Iterable<File> | null | undefined): File | undefined {
  const files = [...(list ?? [])];
  return files.find((f) => f.type.startsWith('image/') || isHeic(f)) ?? files[0];
}
