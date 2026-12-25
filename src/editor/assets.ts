import { ctx2d, freeCanvas, makeCanvas, scaled } from '../io/canvas';
import { loadImage } from '../io/load';

/** 贴纸用到的图片。画布对象里只存编号，图片放在这里，历史记录才不会越来越大。 */
interface Asset { w: number; h: number; levels: HTMLCanvasElement[]; file?: File }
const assets = new Map<string, Asset>();
const EMOJI_SIZE = 1024;

function register(id: string, canvas: HTMLCanvasElement, file?: File): Asset {
  // 预先逐级减半，贴纸缩得很小时也不会有锯齿
  const levels = [canvas];
  for (let c = canvas; Math.max(c.width, c.height) > 96;) { c = scaled(c, c.width / 2, c.height / 2); levels.push(c); }
  const asset = { w: canvas.width, h: canvas.height, levels, file };
  assets.set(id, asset);
  return asset;
}

export const assetOf = (id: string): Asset | undefined => assets.get(id);

/** 选一张不小于显示大小的图。 */
export function assetImage(id: string, width: number): HTMLCanvasElement | null {
  const a = assets.get(id);
  if (!a) return null;
  return [...a.levels].reverse().find((c) => c.width >= width) ?? a.levels[0];
}

/** 确保贴纸的图片已经在内存里。用户插入的图片只能从草稿恢复，找不到时返回 false。 */
export async function ensureAsset(id: string): Promise<boolean> {
  if (id.startsWith('num:') || assets.has(id)) return true;
  if (!id.startsWith('emoji:')) return false;
  const { stickerSvg } = await import('./stickers');
  const svg = stickerSvg(id.slice(6));
  if (!svg) return false;
  // 先按大尺寸栅格化：有的浏览器直接放大 SVG 图片会糊
  const big = svg.replace(/width="\d+" height="\d+"/, `width="${EMOJI_SIZE}" height="${EMOJI_SIZE}"`);
  const url = URL.createObjectURL(new Blob([big], { type: 'image/svg+xml' }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = makeCanvas(EMOJI_SIZE, EMOJI_SIZE);
    ctx2d(canvas).drawImage(image, 0, 0, EMOJI_SIZE, EMOJI_SIZE);
    if (!assets.has(id)) register(id, canvas);
    return true;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** 插入用户自己的图片，返回编号。超过 400 万像素的先缩小。 */
export async function addUserImage(file: File, id = `user:${crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`}`): Promise<string> {
  const src = await loadImage(file, 4_000_000);
  register(id, src.canvas, file);
  return id;
}

export interface SavedAsset { id: string; bytes: ArrayBuffer; name: string; type: string }

/** 草稿要一起保存的用户图片。 */
export async function saveAssets(ids: string[]): Promise<SavedAsset[]> {
  const files = ids.map((id) => ({ id, file: assets.get(id)?.file })).filter((a): a is { id: string; file: File } => !!a.file);
  return Promise.all(files.map(async ({ id, file }) => ({ id, bytes: await file.arrayBuffer(), name: file.name, type: file.type })));
}
export async function loadAssets(saved: SavedAsset[]): Promise<void> {
  for (const a of saved) await addUserImage(new File([a.bytes], a.name, { type: a.type }), a.id);
}

/** 换图片时丢掉上一张用过的用户图片。 */
export function dropUserAssets(): void {
  for (const [id, a] of assets) {
    if (id.startsWith('user:')) { a.levels.forEach(freeCanvas); assets.delete(id); }
  }
}
