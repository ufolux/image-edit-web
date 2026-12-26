import type { Rect } from './geometry';

/** 拼图布局是一棵树：每一层把一块地方横着或竖着分给几个孩子，叶子放图片。 */
export interface Tree {
  /** 在兄弟之间占的份量 */
  w: number;
  /** row 从左到右排，col 从上到下排 */
  dir?: 'row' | 'col';
  kids?: Tree[];
}

/**
 * 两块之间能拖动的分隔线。rect 只有长度没有宽度，画多宽由界面决定。
 * pair 是两块加起来的长度，share 是前一块占的比例。
 */
export interface Bar { path: readonly number[]; i: number; dir: 'row' | 'col'; rect: Rect; pair: number; share: number }
export interface CollagePlan { cells: Rect[]; bars: Bar[] }

const leaf = (w = 1): Tree => ({ w });
const split = (dir: 'row' | 'col', kids: Tree[], w = 1): Tree => ({ w, dir, kids });
const line = (dir: 'row' | 'col', n: number, w = 1): Tree => (n === 1 ? leaf(w) : split(dir, Array.from({ length: n }, () => leaf()), w));
/** 几行，每行几张。weights 是每行的高度份量 */
const rows = (counts: number[], weights: number[] = []): Tree => split('col', counts.map((n, i) => line('row', n, weights[i])));
/** 几列，每列几张 */
const cols = (counts: number[], weights: number[] = []): Tree => split('row', counts.map((n, i) => line('col', n, weights[i])));

const FEW: Record<number, () => Tree[]> = {
  2: () => [cols([1, 1]), rows([1, 1]), cols([1, 1], [2, 1]), cols([1, 1], [1, 2]), rows([1, 1], [2, 1]), rows([1, 1], [1, 2])],
  3: () => [cols([1, 2]), cols([2, 1]), rows([1, 2]), rows([2, 1]), cols([1, 1, 1]), rows([1, 1, 1])],
  4: () => [
    rows([2, 2]), cols([1, 3], [2, 1]), cols([3, 1], [1, 2]), rows([1, 3], [2, 1]), rows([3, 1], [1, 2]),
    split('col', [split('row', [leaf(2), leaf(1)]), split('row', [leaf(1), leaf(2)])]),
    rows([1, 2, 1]), cols([1, 2, 1]), cols([1, 1, 1, 1]), rows([1, 1, 1, 1]),
  ],
  5: () => [
    rows([2, 3]), rows([3, 2]), cols([2, 3]), cols([3, 2]),
    split('row', [leaf(1), split('col', [line('row', 2), line('row', 2)])]),
    split('col', [leaf(1), split('col', [line('row', 2), line('row', 2)])]),
    rows([1, 4], [2, 1]), cols([1, 4], [3, 1]), rows([2, 1, 2]), cols([2, 1, 2]),
  ],
  6: () => [
    rows([3, 3]), rows([2, 2, 2]),
    split('col', [split('row', [leaf(2), line('col', 2)], 2), line('row', 3)]),
    split('col', [line('row', 3), split('row', [line('col', 2), leaf(2)], 2)]),
    rows([1, 2, 3], [3, 2, 1.5]), cols([1, 2, 3], [3, 2, 1.5]), rows([1, 3, 2]), rows([2, 1, 3]), rows([1, 5], [3, 1]), cols([1, 5], [4, 1]),
  ],
};

/** 把 n 张尽量平均地分成 k 组，多出来的放在后面。 */
const even = (n: number, k: number): number[] => Array.from({ length: k }, (_, i) => Math.floor((n + i) / k));

/** n 张图可选的布局。7 张以上按接近方格的行列数生成。 */
export function layouts(n: number): Tree[] {
  if (n < 2) return n === 1 ? [split('row', [leaf()])] : [];
  if (FEW[n]) return FEW[n]();
  const mid = Math.max(2, Math.round(Math.sqrt(n)));
  const ks = [mid, mid + 1, mid - 1].filter((k) => k >= 2 && k <= n);
  const out: Tree[] = [];
  for (const k of ks) {
    const c = even(n, k);
    out.push(rows(c));
    if (n % k) out.push(rows([...c].reverse()), cols(c));
  }
  // 一张大图带其余的小图
  const rest = even(n - 1, Math.max(2, Math.round(Math.sqrt((n - 1) / 2))));
  out.push(split('col', [leaf(1), rows(rest)]), split('row', [leaf(1), cols(rest)]));
  return out;
}

/** 算出每一格和每条分隔线的位置。gap、pad 是间距和四周留白的像素。 */
export function planCollage(tree: Tree, w: number, h: number, gap: number, pad: number): CollagePlan {
  const plan: CollagePlan = { cells: [], bars: [] };
  const walk = (t: Tree, r: Rect, path: number[]) => {
    if (!t.kids) { plan.cells.push(r); return; }
    const row = t.dir === 'row';
    const total = t.kids.reduce((s, k) => s + k.w, 0);
    const span = Math.max(1, (row ? r.w : r.h) - gap * (t.kids.length - 1));
    let at = row ? r.x : r.y;
    t.kids.forEach((k, i) => {
      const len = (span * k.w) / total;
      walk(k, row ? { x: at, y: r.y, w: len, h: r.h } : { x: r.x, y: at, w: r.w, h: len }, [...path, i]);
      at += len;
      if (i < t.kids!.length - 1) {
        const mid = at + gap / 2;
        plan.bars.push({
          path, i, dir: t.dir!, pair: (span * (k.w + t.kids![i + 1].w)) / total,
          rect: row ? { x: mid, y: r.y, w: 0, h: r.h } : { x: r.x, y: mid, w: r.w, h: 0 },
          share: k.w / (k.w + t.kids![i + 1].w),
        });
      }
      at += gap;
    });
  };
  walk(tree, { x: pad, y: pad, w: Math.max(1, w - pad * 2), h: Math.max(1, h - pad * 2) }, []);
  return plan;
}

const MIN_SHARE = 0.12;
/** 拖动分隔线：前一块占两块之和的 share，只影响这两块。返回新树。 */
export function setShare(tree: Tree, path: readonly number[], i: number, share: number): Tree {
  const [head, ...rest] = path;
  if (head !== undefined) return { ...tree, kids: tree.kids!.map((k, j) => (j === head ? setShare(k, rest, i, share) : k)) };
  const [a, b] = [tree.kids![i], tree.kids![i + 1]];
  const sum = a.w + b.w;
  const s = Math.min(1 - MIN_SHARE, Math.max(MIN_SHARE, share));
  return { ...tree, kids: tree.kids!.map((k, j) => (j === i ? { ...k, w: sum * s } : j === i + 1 ? { ...k, w: sum * (1 - s) } : k)) };
}

/** 图片在格子里的样子：z 为 1 时刚好填满，x、y 是格子中心对着图片的哪一点（0 到 1）。 */
export interface View { z: number; x: number; y: number }
export const START_VIEW: View = { z: 1, x: 0.5, y: 0.5 };
export const MAX_ZOOM = 4;

/** 缩到这个倍数，整张图片刚好都看得见。 */
export const minZoom = (cell: { w: number; h: number }, w: number, h: number): number =>
  Math.min(cell.w / w, cell.h / h) / Math.max(cell.w / w, cell.h / h);

/** 限制倍数，并让图片盖住格子；比格子窄的方向居中。 */
export function clampView(cell: { w: number; h: number }, w: number, h: number, v: View): View {
  const z = Math.min(MAX_ZOOM, Math.max(minZoom(cell, w, h), v.z));
  const k = Math.max(cell.w / w, cell.h / h) * z;
  const axis = (c: number, size: number, at: number) => {
    const half = c / 2 / (size * k);
    return half >= 0.5 ? 0.5 : Math.min(1 - half, Math.max(half, at));
  };
  return { z, x: axis(cell.w, w, v.x), y: axis(cell.h, h, v.y) };
}

/** 整张图片画出来的位置，可能超出格子。 */
export function placeImage(cell: Rect, w: number, h: number, view: View): Rect {
  const v = clampView(cell, w, h, view);
  const k = Math.max(cell.w / w, cell.h / h) * v.z;
  return { x: cell.x + cell.w / 2 - v.x * w * k, y: cell.y + cell.h / 2 - v.y * h * k, w: w * k, h: h * k };
}

export interface Look { ratio: number; gap: number; pad: number; radius: number; bg: string }
export const START_LOOK: Look = { ratio: 1, gap: 12, pad: 12, radius: 0, bg: '#ffffff' };

/** 按宽高比和长边算成品大小。 */
export const collageSize = (ratio: number, long: number): { w: number; h: number } =>
  ratio >= 1 ? { w: Math.round(long), h: Math.max(1, Math.round(long / ratio)) } : { w: Math.max(1, Math.round(long * ratio)), h: Math.round(long) };

/** 间距、留白和圆角都按长边的千分比算，预览和成品看起来一样。 */
export function planLook(tree: Tree, look: Look, long: number): CollagePlan & { w: number; h: number; radius: number } {
  const { w, h } = collageSize(look.ratio, long);
  const px = (v: number) => (v * long) / 1000;
  return { ...planCollage(tree, w, h, px(look.gap), px(look.pad)), w, h, radius: px(look.radius) };
}

/** 成品长边：让原图的像素尽量都用上，但不超过上限，也不小得发糊。 */
export function bestLong(tree: Tree, look: Look, images: { w: number; h: number; view: View }[], max: number): number {
  const unit = 1000;
  const { cells } = planLook(tree, look, unit);
  const need = images.map((im, i) => (cells[i] ? im.w / placeImage(cells[i], im.w, im.h, im.view).w : 0));
  return Math.round(Math.min(max, Math.max(1200, unit * Math.max(0, ...need))));
}
