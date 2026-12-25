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
  /** 原文件，存草稿用。拼出来的图没有 */
  file?: Blob;
}

const isHeic = (f: File) => /image\/hei[cf]/.test(f.type) || /\.hei[cf]$/i.test(f.name);

type Decoded = { image: CanvasImageSource; w: number; h: number; done?: () => void };

async function decode(file: Blob & { name?: string }, heic: boolean): Promise<Decoded> {
  const url = URL.createObjectURL(file);
  try {
    // 用 <img> 而不是 createImageBitmap，因为它在各浏览器里都会按 EXIF 方向转正
    const image = new Image();
    image.src = url;
    await image.decode();
    // 没有固有尺寸的 SVG 会得到 0
    return { image, w: image.naturalWidth || 1024, h: image.naturalHeight || 1024 };
  } catch {
    if (!heic) throw new UserError('msg.decode');
  } finally {
    URL.revokeObjectURL(url);
  }
  // Safari 自己能打开 HEIC，走不到这里；其他浏览器这时才下载解码器（约 520 KB）
  try {
    const { heicToBitmap } = await import('./heic');
    const image = await heicToBitmap(file);
    return { image, w: image.width, h: image.height, done: () => image.close() };
  } catch (e) {
    console.error(e);
    throw new UserError('msg.heic');
  }
}

export async function loadImage(file: File, maxPixels = MAX_PIXELS): Promise<Source> {
  const heic = isHeic(file);
  if (file.type && !file.type.startsWith('image/')) throw new UserError('msg.notimage');
  const { image, w, h, done } = await decode(file, heic);
  const fit = fitWithin(w, h, maxPixels, MAX_SIDE);
  const canvas = makeCanvas(fit.w, fit.h);
  ctx2d(canvas).drawImage(image, 0, 0, fit.w, fit.h);
  done?.();
  return { canvas, w: fit.w, h: fit.h, name: file.name || 'image.png', type: heic ? 'image/jpeg' : file.type, scaled: fit.k < 1, file };
}
