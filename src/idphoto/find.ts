import { YuNet, findFaces, fromHalf, type Face } from '../core/face';
import { measureHead, type Head } from '../core/head';
import { ctx2d, freeCanvas, scaled } from '../io/canvas';
import url from './yunet.bin?url';

let net: Promise<YuNet> | undefined;
const load = () => (net ??= fetch(url).then(async (r) => {
  if (!r.ok) throw new Error(`model ${r.status}`);
  return new YuNet(fromHalf(await r.arrayBuffer()));
}).catch((e) => { net = undefined; throw e; }));

/** 提前下载，选好照片就能用。 */
export const warm = (): void => void load().catch(() => {});

/** 在本机找脸，照片不会离开浏览器。坐标换算回原图。 */
export async function look(photo: HTMLCanvasElement): Promise<{ faces: Face[]; head?: Head }> {
  const yunet = await load();
  const k = Math.min(1, 320 / Math.max(photo.width, photo.height));
  const small = scaled(photo, photo.width * k, photo.height * k);
  const img = ctx2d(small, true).getImageData(0, 0, small.width, small.height);
  freeCanvas(small);
  const found = findFaces(yunet, img.data, img.width, img.height);
  // 背景里的路人和海报很小，不算
  const faces = found.sort((a, b) => b.w * b.h - a.w * a.h).filter((f) => f.w > found[0].w * 0.35);
  if (!faces.length) return { faces };
  const h = measureHead(faces[0], img);
  const [sx, sy] = [photo.width / img.width, photo.height / img.height];
  const up = ({ x, y }: { x: number; y: number }) => ({ x: x * sx, y: y * sy });
  return {
    faces: faces.map((f) => ({ ...f, x: f.x * sx, y: f.y * sy, w: f.w * sx, h: f.h * sy, pts: f.pts.map(up) as Face['pts'] })),
    head: { ...h, crown: up(h.crown), hair: up(h.hair), chin: up(h.chin), eyes: up(h.eyes) },
  };
}
