/** 拼图：预览画在一张画布上，格子和分隔线是盖在上面的按钮，鼠标、触摸和键盘都能用。 */
import {
  MAX_ZOOM, START_LOOK, bestLong, clampView, layouts, minZoom, placeImage, planLook, setShare,
  type Look, type Tree, type View,
} from '../core/collage';
import { GRADIENTS } from '../core/frame';
import type { Pt, Rect } from '../core/geometry';
import { $, all, press } from '../dom';
import { t } from '../i18n';
import { ctx2d } from '../io/canvas';
import { MAX_PIXELS } from '../io/limits';
import { paintBackground, paintCell, renderCollage, snap } from './paint';

export interface Pic { id: number; w: number; h: number; thumb: HTMLCanvasElement | null; view: View }
interface Host { pics: () => Pic[]; swap: (a: Pic, b: Pic) => void; remove: (p: Pic) => void }

const LONG = 1400;
/** 成品长边上限。画布像素更少的设备再按面积往下压 */
const MAX_LONG = 4096;

let host: Host;
let look: Look = { ...START_LOOK };
/** 每个张数各记一个布局，删掉一张再加回来还是原来的样子 */
const picked = new Map<number, { index: number; tree: Tree }>();
let selected: number | null = null;
let swapping = false;

const board = $('board');
const canvas = $<HTMLCanvasElement>('collage');
const zoom = $<HTMLInputElement>('cell-zoom');
const cells: HTMLButtonElement[] = [];
const bars: HTMLDivElement[] = [];

function current(n: number): { index: number; tree: Tree } {
  let c = picked.get(n);
  if (!c) picked.set(n, (c = { index: 0, tree: layouts(n)[0] }));
  return c;
}
const plan = () => planLook(current(host.pics().length).tree, look, LONG);
const chosen = (): number => host.pics().findIndex((p) => p.id === selected);

// ---------- 画面 ----------

let queued = 0;
/** 拖动时一帧只画一次。 */
function repaint(): void {
  if (queued) return;
  queued = requestAnimationFrame(() => { queued = 0; paint(); });
}

function paint(): void {
  const pics = host.pics();
  if (pics.length < 2 || $('board-wrap').hidden) return;
  const p = plan();
  if (canvas.width !== p.w || canvas.height !== p.h) { canvas.width = p.w; canvas.height = p.h; }
  const ctx = ctx2d(canvas);
  paintBackground(ctx, p.w, p.h, look.bg);
  pics.forEach((pic, i) => { if (pic.thumb) paintCell(ctx, snap(p.cells[i]), p.radius, pic.thumb, pic.w, pic.h, pic.view); });
}

/** 让按钮的数量和格子一样多。已有的留着不动，拖动和焦点都不会断。 */
function fill<T extends HTMLElement>(list: T[], n: number, make: () => T): void {
  while (list.length > n) list.pop()!.remove();
  while (list.length < n) { const el = make(); list.push(el); board.append(el); }
}

const makeCell = (): HTMLButtonElement => {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'cell';
  return b;
};
const makeBar = (): HTMLDivElement => {
  const d = document.createElement('div');
  d.tabIndex = 0;
  d.setAttribute('role', 'separator');
  d.setAttribute('aria-valuemin', '12');
  d.setAttribute('aria-valuemax', '88');
  return d;
};

/** 按钮摆到格子和分隔线的位置上。 */
function place(): void {
  const p = plan();
  const put = (el: HTMLElement, r: Rect, row = true, col = true) => {
    el.style.left = `${(r.x / p.w) * 100}%`;
    el.style.top = `${(r.y / p.h) * 100}%`;
    el.style.width = col ? `${(r.w / p.w) * 100}%` : '';
    el.style.height = row ? `${(r.h / p.h) * 100}%` : '';
  };
  board.style.setProperty('--ratio', String(p.w / p.h));
  fill(cells, p.cells.length, makeCell);
  fill(bars, p.bars.length, makeBar);
  p.cells.forEach((r, i) => {
    put(cells[i], r);
    cells[i].setAttribute('aria-label', t('collage.cell', { n: i + 1 }));
    cells[i].setAttribute('aria-pressed', String(i === chosen()));
  });
  p.bars.forEach((b, i) => {
    const el = bars[i];
    el.className = `bar ${b.dir}${el.classList.contains('on') ? ' on' : ''}`;
    put(el, b.rect, b.dir === 'row', b.dir === 'col');
    el.setAttribute('aria-label', t('collage.bar'));
    el.setAttribute('aria-orientation', b.dir === 'row' ? 'vertical' : 'horizontal');
    el.setAttribute('aria-valuenow', String(Math.round(b.share * 100)));
  });
}

function tools(): void {
  const i = chosen();
  const pic = host.pics()[i];
  const hint = !pic || swapping;
  $('cell-hint').hidden = !hint;
  $('cell-hint').textContent = t(pic ? 'collage.swapto' : 'collage.hint');
  $('cell-zoom-row').hidden = hint;
  $('cell-swap').hidden = $('cell-remove').hidden = !pic;
  $('cell-swap').setAttribute('aria-pressed', String(swapping));
  $('cell-swap').title = t('collage.swap');
  $('cell-swap').setAttribute('aria-label', t('collage.swap'));
  if (!pic) return;
  const cell = plan().cells[i];
  zoom.min = String(Math.floor(minZoom(cell, pic.w, pic.h) * 100));
  zoom.max = String(MAX_ZOOM * 100);
  zoom.value = String(Math.round(clampView(cell, pic.w, pic.h, pic.view).z * 100));
}

function picker(): void {
  const n = host.pics().length;
  const now = current(n);
  const box = $('collage-layouts');
  // 重画后把焦点放回去，键盘可以接着选
  const focus = [...box.children].indexOf(document.activeElement!);
  box.replaceChildren(...layouts(n).map((tree, index) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('aria-label', t('collage.layout.n', { n: index + 1 }));
    b.setAttribute('aria-pressed', String(index === now.index));
    const p = planLook(tree, { ...look, gap: 50, pad: 0, radius: 0 }, 1000);
    b.innerHTML = `<svg viewBox="0 0 ${p.w} ${p.h}" aria-hidden="true">${p.cells.map((c) => `<rect x="${c.x}" y="${c.y}" width="${c.w}" height="${c.h}" rx="30"/>`).join('')}</svg>`;
    // 再点一次当前布局，分隔线回到原来的位置
    b.addEventListener('click', () => { picked.set(n, { index, tree }); render(true); });
    return b;
  }));
  if (focus >= 0) (box.children[focus] as HTMLElement | undefined)?.focus();
}

/** 图片、布局或样式变了以后整个刷新。show 为假时收起拼图区。 */
export function render(show: boolean): void {
  const n = host.pics().length;
  const on = show && n >= 2;
  $('board-wrap').hidden = $('cell-bar').hidden = !on;
  $('collage-pick').hidden = !on;
  if (!on) return;
  if (chosen() < 0) { selected = null; swapping = false; }
  press('[data-collage-ratio]', (b) => ratioOf(b) === look.ratio);
  press('#collage-bg .swatch', (b) => b.dataset.bg === look.bg);
  picker();
  place();
  tools();
  paint();
}

function select(i: number): void {
  selected = i < 0 ? null : host.pics()[i].id;
  swapping = false;
  cells.forEach((c, k) => c.setAttribute('aria-pressed', String(k === i)));
  tools();
}

function swap(a: number, b: number): void {
  const pics = host.pics();
  selected = pics[a].id;
  swapping = false;
  host.swap(pics[a], pics[b]);
  cells[b]?.focus({ preventScroll: true });
}

function setView(i: number, v: View): void {
  const pic = host.pics()[i];
  pic.view = clampView(plan().cells[i], pic.w, pic.h, v);
  if (i === chosen()) tools();
  repaint();
}

function setTree(tree: Tree): void {
  current(host.pics().length).tree = tree;
  place();
  if (chosen() >= 0) tools();
  repaint();
}

// ---------- 鼠标和触摸 ----------

/** 屏幕像素换算成预览画布的像素 */
const unit = () => plan().w / board.getBoundingClientRect().width;
const inBoard = (e: PointerEvent): Pt => {
  const b = board.getBoundingClientRect();
  return { x: (e.clientX - b.x) * unit(), y: (e.clientY - b.y) * unit() };
};

type Drag =
  | { kind: 'bar'; i: number; at: Pt; tree: Tree; id: number }
  | { kind: 'cell'; i: number; at: Pt; view: View; onto: number; id: number }
  | { kind: 'pinch'; i: number; view: View; dist: number };
let drag: Drag | null = null;
/** 按下以后有没有动过，动过就不算点击 */
let moved = false;
const fingers = new Map<number, Pt>();
const spread = (): number => { const [a, b] = [...fingers.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };

function mark(from: number, onto: number): void {
  cells.forEach((c, i) => { c.classList.toggle('from', i === from); c.classList.toggle('onto', i === onto); });
}

board.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  const target = e.target as HTMLElement;
  const at = inBoard(e);
  const bar = bars.indexOf(target as HTMLDivElement);
  const cell = cells.indexOf(target as HTMLButtonElement);
  if (bar >= 0 && !drag) {
    moved = false;
    drag = { kind: 'bar', i: bar, at, tree: current(host.pics().length).tree, id: e.pointerId };
    target.classList.add('on');
    target.setPointerCapture(e.pointerId);
    return;
  }
  if (cell < 0 || drag?.kind === 'bar') return;
  fingers.set(e.pointerId, at);
  target.setPointerCapture(e.pointerId);
  if (fingers.size === 2 && drag?.kind === 'cell') {
    // 第二根手指放下：改成缩放第一根手指按住的那张
    mark(-1, -1);
    moved = true;
    select(drag.i);
    drag = { kind: 'pinch', i: drag.i, view: host.pics()[drag.i].view, dist: Math.max(1, spread()) };
  } else if (!drag) {
    moved = false;
    drag = { kind: 'cell', i: cell, at, view: host.pics()[cell].view, onto: -1, id: e.pointerId };
  }
});

board.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const at = inBoard(e);
  if (fingers.has(e.pointerId)) fingers.set(e.pointerId, at);
  if (drag.kind === 'pinch') {
    if (fingers.size === 2) setView(drag.i, { ...drag.view, z: (drag.view.z * spread()) / drag.dist });
    return;
  }
  if (e.pointerId !== drag.id) return;
  const [dx, dy] = [at.x - drag.at.x, at.y - drag.at.y];
  if (!moved && Math.hypot(dx, dy) < 5 * unit()) return;
  moved = true;
  const p = plan();
  if (drag.kind === 'bar') {
    const b = p.bars[drag.i];
    // 从按下时的位置算，拖出范围再拖回来不会跑偏
    const start = planLook(drag.tree, look, LONG).bars[drag.i];
    const share = start.share + (b.dir === 'row' ? dx : dy) / start.pair;
    setTree(setShare(drag.tree, b.path, b.i, Math.abs(share - 0.5) < 0.012 ? 0.5 : share));
    return;
  }
  const { i, view } = drag;
  if (swapping || chosen() !== i) select(i);
  // 拖到另一格的中间部分才算换位置，在边上擦过不算
  const onto = p.cells.findIndex((c, k) => k !== i && Math.abs(at.x - c.x - c.w / 2) < c.w * 0.4 && Math.abs(at.y - c.y - c.h / 2) < c.h * 0.4);
  drag.onto = onto;
  mark(onto >= 0 ? i : -1, onto);
  const pic = host.pics()[i];
  if (onto >= 0) setView(i, view);
  else {
    const r = placeImage(p.cells[i], pic.w, pic.h, view);
    const v = clampView(p.cells[i], pic.w, pic.h, view);
    setView(i, { z: v.z, x: v.x - dx / r.w, y: v.y - dy / r.h });
  }
});

function stop(e: PointerEvent): void {
  fingers.delete(e.pointerId);
  if (!drag) return;
  if (drag.kind === 'pinch') { if (!fingers.size) drag = null; return; }
  if (e.pointerId !== drag.id) return;
  const d = drag;
  drag = null;
  mark(-1, -1);
  if (d.kind === 'bar') bars[d.i]?.classList.remove('on');
  else if (d.onto >= 0 && e.type === 'pointerup') swap(d.i, d.onto);
}
board.addEventListener('pointerup', stop);
board.addEventListener('pointercancel', stop);

board.addEventListener('click', (e) => {
  const i = cells.indexOf(e.target as HTMLButtonElement);
  // detail 为 0 是键盘触发的
  if (i < 0 || (moved && e.detail)) return;
  if (swapping && chosen() !== i) swap(chosen(), i);
  else select(chosen() === i && !swapping ? -1 : i);
});

board.addEventListener('wheel', (e) => {
  const i = cells.indexOf(e.target as HTMLButtonElement);
  if (i < 0) return;
  e.preventDefault();
  if (chosen() !== i) select(i);
  const pic = host.pics()[i];
  setView(i, { ...pic.view, z: clampView(plan().cells[i], pic.w, pic.h, pic.view).z * Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.002)) });
}, { passive: false });

// ---------- 键盘 ----------

board.addEventListener('keydown', (e) => {
  const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
  if (!d) return;
  const el = e.target as HTMLElement;
  const p = plan();
  const b = p.bars[bars.indexOf(el as HTMLDivElement)];
  const i = cells.indexOf(el as HTMLButtonElement);
  if (b) {
    const by = b.dir === 'row' ? d[0] : d[1];
    if (by) setTree(setShare(current(host.pics().length).tree, b.path, b.i, b.share + by * 0.02));
  } else if (i >= 0) {
    if (chosen() !== i) select(i);
    const { view } = host.pics()[i];
    setView(i, { z: view.z, x: view.x - d[0] * 0.02, y: view.y - d[1] * 0.02 });
  } else return;
  e.preventDefault();
});

// ---------- 选项 ----------

const ratioOf = (b: HTMLElement): number => { const [w, h] = b.dataset.collageRatio!.split(':').map(Number); return w / h; };

export function setup(h: Host): void {
  host = h;
  for (const bg of ['#ffffff', '#111111', ...Object.keys(GRADIENTS)]) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'swatch';
    b.dataset.bg = bg;
    b.style.setProperty('--c', GRADIENTS[bg] ? `linear-gradient(135deg, ${GRADIENTS[bg].join(', ')})` : bg);
    b.addEventListener('click', () => { look.bg = bg; label(); render(true); });
    $('collage-bg').append(b);
  }
  label();
  all<HTMLButtonElement>('[data-collage-ratio]').forEach((b) => b.addEventListener('click', () => { look.ratio = ratioOf(b); render(true); }));
  for (const key of ['gap', 'pad', 'radius'] as const) {
    $<HTMLInputElement>(`collage-${key}`).addEventListener('input', (e) => { look[key] = Number((e.target as HTMLInputElement).value); place(); repaint(); });
  }
  $<HTMLInputElement>('collage-color').addEventListener('input', (e) => {
    look.bg = (e.target as HTMLInputElement).value;
    press('#collage-bg .swatch', () => false);
    repaint();
  });
  zoom.addEventListener('input', () => { const i = chosen(); if (i >= 0) setView(i, { ...host.pics()[i].view, z: Number(zoom.value) / 100 }); });
  $('cell-swap').addEventListener('click', () => { swapping = !swapping; tools(); });
  $('cell-remove').addEventListener('click', () => { const p = host.pics()[chosen()]; if (p) host.remove(p); });
}

export function label(): void {
  let g = 0;
  all('#collage-bg .swatch').forEach((b) => b.setAttribute('aria-label', GRADIENTS[b.dataset.bg!] ? t('frame.gradient', { n: ++g }) : b.dataset.bg!));
}

/** 按原图拼出成品。 */
export function produce(load: (i: number) => Promise<HTMLCanvasElement>): Promise<HTMLCanvasElement> {
  const pics = host.pics();
  const { tree } = current(pics.length);
  // 面积 = 长边 × 短边
  const short = look.ratio >= 1 ? 1 / look.ratio : look.ratio;
  const max = Math.min(MAX_LONG, Math.floor(Math.sqrt(MAX_PIXELS / short)));
  return renderCollage(tree, { ...look }, bestLong(tree, look, pics, max), pics.map(({ w, h, view }) => ({ w, h, view })), load);
}
