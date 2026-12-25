import type { Format } from '../core/format';
import { ctx2d, makeCanvas } from './canvas';

const toBlob = (c: HTMLCanvasElement, type: string, q?: number) =>
  new Promise<Blob | null>((ok) => c.toBlob(ok, type, q));

/** JPG 没有透明度，先垫白底，不然透明处会变黑。 */
function onWhite(c: HTMLCanvasElement): HTMLCanvasElement {
  const out = makeCanvas(c.width, c.height);
  const ctx = ctx2d(out);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(c, 0, 0);
  return out;
}

/** 重新编码，原文件里的拍摄地点、相机等信息都不会带过来。quality 为 1 到 100。 */
export async function encode(canvas: HTMLCanvasElement, format: Format, quality: number): Promise<Blob> {
  const type = `image/${format}`;
  const src = format === 'jpeg' ? onWhite(canvas) : canvas;
  const blob = await toBlob(src, type, format === 'png' ? undefined : quality / 100);
  if (blob?.type === type) return blob;
  if (format !== 'webp') throw new Error(`cannot encode ${type}`);
  // Safari 不会编码 WebP，这时才下载编码器
  const { default: encodeWebp } = await import('@jsquash/webp/encode');
  const data = ctx2d(canvas).getImageData(0, 0, canvas.width, canvas.height);
  return new Blob([await encodeWebp(data, { quality })], { type });
}

export function download(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function canShare(blob: Blob, name: string): boolean {
  const file = new File([blob], name, { type: blob.type });
  return !!navigator.canShare?.({ files: [file] });
}
export const share = (blob: Blob, name: string): Promise<void> =>
  navigator.share({ files: [new File([blob], name, { type: blob.type })] });
