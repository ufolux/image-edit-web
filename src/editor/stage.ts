import {
  Canvas, FabricObject, IText, InteractiveFabricObject, Path, Point, Rect, util,
  type TMat2D, type TPointerEvent, type TPointerEventInfo,
} from 'fabric';
import { NO_ADJUST, applyEffect, applyVignette, effectOf, type Adjust } from '../core/adjust';
import { detectQuad, refineQuad } from '../core/detect';
import { frameBox, type Frame } from '../core/frame';
import {
  apply, applyOp, boundsAfter, depth, fitWithin, invert, isHom, localAffine, mul, scaleOf, startGeo, type Affine, type Geo, type Hom, type Op, type Pt, type Quad,
} from '../core/geometry';
import { History } from '../core/history';
import { averageCells, blockFor, strengthOf, type Cells } from '../core/mosaic';
import { NO_SCAN, applyScan, paperOf, type Paper, type Scan } from '../core/scan';
import { contrastColor, penPath } from '../core/shapes';
import { warpRows } from '../core/warp';
import { ctx2d, freeCanvas, makeCanvas } from '../io/canvas';
import { DRAG_PIXELS, MAX_PIXELS, MAX_SIDE, PREVIEW_PIXELS } from '../io/limits';
import type { Source } from '../io/load';
import { assetOf, ensureAsset } from './assets';
import { imagePath, paintFrame } from './frame';
import { Arrow, Redact, Sticker, setCellSource, setImageClip, type CellImage, type RedactMode } from './shapes';

export type Tool = 'select' | 'crop' | 'persp' | 'adjust' | 'sticker' | 'text' | 'arrow' | 'rect' | 'pen' | 'redact' | 'frame' | 'resize';
export type Kind = 'text' | 'arrow' | 'rect' | 'pen' | 'redact' | 'sticker' | 'number';
const DRAW_TOOLS: readonly Tool[] = ['arrow', 'rect', 'pen', 'redact'];

export interface Props {
  color: string;
  /** 粗细，1 = 图片长边的千分之一 */
  stroke: number;
  /** 字号，单位同上 */
  font: number;
  outline: boolean;
  mode: RedactMode;
  redactColor: string;
  strength: number;
  /** 贴纸的不透明度，1 到 100 */
  opacity: number;
}

export interface Snapshot { geo: Geo; adjust: Adjust; objects: Record<string, unknown>[]; frame?: Frame | null; scan?: Scan }

InteractiveFabricObject.ownDefaults = {
  ...InteractiveFabricObject.ownDefaults,
  objectCaching: false,
  cornerStyle: 'circle',
  cornerColor: '#ffffff',
  cornerStrokeColor: '#0f766e',
  borderColor: '#0d9488',
  transparentCorners: false,
  cornerSize: 12,
  touchCornerSize: 36,
  borderScaleFactor: 1.5,
};

const FONT = '-apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", "Segoe UI", sans-serif';

export function kindOf(o: FabricObject | undefined): Kind | null {
  if (o instanceof Redact) return 'redact';
  if (o instanceof Sticker) return o.number ? 'number' : 'sticker';
  if (o instanceof Arrow) return 'arrow';
  if (o instanceof IText) return 'text';
  if (o instanceof Path) return 'pen';
  if (o instanceof Rect) return 'rect';
  return null;
}

/** 画布：显示图片和标注、处理鼠标和触摸、维护历史，并按原尺寸导出。 */
export class Stage {
  readonly canvas: Canvas;
  source: Source | null = null;
  geo: Geo = startGeo(1, 1);
  adjust: Adjust = NO_ADJUST;
  /** 文件扫描效果，在调色之前做 */
  scan: Scan = NO_SCAN;
  /** 截图美化。null 为不加 */
  frame: Frame | null = null;
  tool: Tool = 'select';
  props: Props = { color: '#e5342b', stroke: 8, font: 50, outline: true, mode: 'mosaic', redactColor: '#111111', strength: 3, opacity: 100 };
  /** 状态变了（选中、历史、工具），界面需要刷新 */
  onChange: () => void = () => {};
  /** 视图变了（缩放、平移、换尺寸），裁剪框需要重新定位 */
  onView: () => void = () => {};
  /** 放下一段新文字后调用 */
  onText: (touch: boolean) => void = () => {};
  /** 多了一步历史（含撤销和重做），草稿据此保存 */
  onStep: () => void = () => {};
  placeholder: () => string = () => 'Text';

  private history = new History<Snapshot>();
  private mips: HTMLCanvasElement[] = [];
  private view = makeCanvas(1, 1);
  private viewScale = 1;
  /** 只做了几何变换的预览 */
  private base: ImageData | null = null;
  /** 再加上扫描效果。调色和打码都从这里算 */
  private raw: ImageData | null = null;
  private paper: { geo: Geo; map: Paper } | null = null;
  private rawCells = new Map<number, Cells>();
  private cellImages = new Map<number, CellImage>();
  private drawing: { from: Pt; obj: FabricObject | null; pts: Pt[] } | null = null;
  private pan: { x: number; y: number } | null = null;
  private pinch: { dist: number; mid: Pt } | null = null;
  private spaceDown = false;
  private exporting = false;
  private fitted = true;
  private queue: Promise<void> = Promise.resolve();
  private checker: CanvasPattern | null = null;

  constructor(private host: HTMLElement, el: HTMLCanvasElement) {
    this.canvas = new Canvas(el, { preserveObjectStacking: true, selection: true, targetFindTolerance: 6, fireMiddleClick: false });
    setCellSource((b) => this.cells(b));
    setImageClip(() => {
      const f = this.shownFrame;
      return f && ((ctx) => imagePath(ctx, this.geo.w, this.geo.h, f));
    });
    const c = this.canvas;
    c.on('before:render', ({ ctx }) => this.drawImage(ctx));
    c.on('after:render', ({ ctx }) => this.drawPenStroke(ctx));
    c.on('mouse:down', (e) => this.down(e));
    c.on('mouse:move', (e) => this.move(e));
    c.on('mouse:up', (e) => this.up(e));
    c.on('object:modified', () => this.commit());
    c.on('text:changed', () => this.onChange());
    c.on('text:editing:exited', ({ target }) => {
      if (!target.text.trim()) c.remove(target);
      this.commit();
    });
    const sel = () => { this.updateTargets(); this.onChange(); };
    c.on('selection:created', sel);
    c.on('selection:updated', sel);
    c.on('selection:cleared', sel);
    this.wireViewInput();
    // 不用 ResizeObserver：WebKit 会不时抛出 “loop completed” 错误。
    // 画布大小只跟着窗口、语言和工具栏变，在这几处重新量就够了
    addEventListener('resize', () => this.layout());
    visualViewport?.addEventListener('resize', () => this.layout());
  }

  // ---------- 图片 ----------

  open(src: Source): void {
    if (this.source !== src) freeCanvas(this.source?.canvas);
    this.mips.forEach(freeCanvas);
    this.mips = [];
    this.source = src;
    this.geo = startGeo(src.w, src.h);
    this.adjust = NO_ADJUST;
    this.scan = NO_SCAN;
    this.paper = null;
    this.frame = null;
    this.canvas.discardActiveObject();
    this.canvas.remove(...this.canvas.getObjects());
    this.rebuild();
    this.history.reset(this.snapshot());
    this.layout();
    this.fit();
    this.onChange();
  }

  get dirty(): boolean { return this.history.canUndo; }

  /** 恢复到草稿里的状态。撤销一次就回到原图。 */
  async restore(snap: Snapshot): Promise<void> {
    this.history.push(snap);
    await this.apply(snap);
  }
  get state(): Snapshot { return this.history.current; }

  /** 当前画面的小图，草稿卡片用。 */
  thumb(size: number): string {
    return this.whole(() => {
      const box = this.box;
      const k = Math.min(1, size / Math.max(box.w, box.h));
      const c = makeCanvas(box.w * k, box.h * k);
      const ctx = ctx2d(c);
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.setTransform(k, 0, 0, k, -box.x * k, -box.y * k);
      this.paintImage(ctx, this.view);
      this.paintObjects(ctx);
      return c.toDataURL('image/jpeg', 0.7);
    });
  }

  /** 裁剪和透视时要看清原图的边，先不显示背景；导出时总是带上。 */
  private get shownFrame(): Frame | null {
    return this.exporting || (this.tool !== 'crop' && this.tool !== 'persp') ? this.frame : null;
  }
  /** 整个成品在图片坐标里的范围。 */
  get box(): { x: number; y: number; w: number; h: number } { return frameBox(this.geo.w, this.geo.h, this.shownFrame); }
  private whole<T>(work: () => T): T {
    this.exporting = true;
    try { return work(); } finally { this.exporting = false; }
  }

  /** 放大镜：把图片上 at 周围画满一块 size×size 的画布，k 是每个图片像素画多大。 */
  paintAround(ctx: CanvasRenderingContext2D, at: Pt, k: number, size: number): void {
    const { w, h } = this.geo;
    const half = size / 2;
    ctx.fillStyle = '#6b7678';
    ctx.fillRect(0, 0, size, size);
    ctx.imageSmoothingEnabled = k * (w / this.view.width) < 4;
    ctx.drawImage(this.view, half - at.x * k, half - at.y * k, w * k, h * k);
  }

  /** 画图片本身，有美化时连背景、阴影和圆角一起。ctx 已经在图片坐标里。 */
  private paintImage(ctx: CanvasRenderingContext2D, image: HTMLCanvasElement): void {
    const { w, h } = this.geo;
    const f = this.shownFrame;
    ctx.save();
    if (f) {
      paintFrame(ctx, w, h, f);
      ctx.beginPath();
      imagePath(ctx, w, h, f);
      ctx.clip();
    }
    ctx.drawImage(image, 0, 0, w, h);
    ctx.restore();
  }

  private paintObjects(ctx: CanvasRenderingContext2D): void {
    const skip = this.canvas.skipOffscreen;
    this.canvas.skipOffscreen = false;
    try {
      this.canvas.getObjects().forEach((o) => o.render(ctx));
    } finally {
      this.canvas.skipOffscreen = skip;
    }
  }

  /** 把某个几何状态画成位图。大幅缩小时先逐级减半，避免锯齿和摩尔纹。 */
  private renderGeo(geo: Geo, scale: number, readBack = false): HTMLCanvasElement {
    const out = makeCanvas(geo.w * scale, geo.h * scale);
    const ctx = ctx2d(out, readBack);
    // 输出尺寸取整后的实际比例
    let m = mul([out.width / geo.w, 0, 0, out.height / geo.h, 0, 0], geo.m);
    // 透视的缩放各处不同，以画面中心为准
    let mid = apply(invert(m), { x: out.width / 2, y: out.height / 2 });
    let img = this.source!.canvas;
    let level = 0;
    while (scaleOf(m, mid) < 0.5 && Math.min(img.width, img.height) > 8) {
      if (!this.mips[level]) {
        const half = makeCanvas(img.width / 2, img.height / 2);
        ctx2d(half).drawImage(img, 0, 0, half.width, half.height);
        this.mips[level] = half;
      }
      const half = this.mips[level++];
      m = mul(m, [img.width / half.width, 0, 0, img.height / half.height, 0, 0]);
      mid = { x: (mid.x * half.width) / img.width, y: (mid.y * half.height) / img.height };
      img = half;
    }
    if (isHom(m)) { warp(img, m, out, ctx); return out; }
    ctx.setTransform(...([...m] as TMat2D));
    // 只有整数搬移时关掉插值，像素原样保留
    const exact = m.slice(0, 4).every((v) => Math.abs(v - Math.round(v)) < 1e-9) && Math.abs(scaleOf(m) - 1) < 1e-9;
    ctx.imageSmoothingEnabled = !exact;
    ctx.drawImage(img, 0, 0);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    return out;
  }

  private rebuild(pixels = PREVIEW_PIXELS): void {
    const { k } = fitWithin(this.geo.w, this.geo.h, pixels);
    const shot = this.renderGeo(this.geo, k, true);
    this.viewScale = shot.width / this.geo.w;
    this.base = ctx2d(shot, true).getImageData(0, 0, shot.width, shot.height);
    freeCanvas(this.view);
    this.view = shot;
    this.rescan();
  }

  /** 某个几何状态的小图，长边不超过 long。 */
  private sample(long: number): ImageData {
    const c = this.renderGeo(this.geo, Math.min(1, long / Math.max(this.geo.w, this.geo.h)), true);
    const data = ctx2d(c, true).getImageData(0, 0, c.width, c.height);
    freeCanvas(c);
    return data;
  }

  /** 纸面亮度。固定从长边 800 的小图估，预览和导出用同一份。 */
  private get paperMap(): Paper {
    if (this.paper?.geo !== this.geo) this.paper = { geo: this.geo, map: paperOf(this.sample(800)) };
    return this.paper.map;
  }

  private rescan(): void {
    if (!this.base) return;
    this.raw = this.base;
    if (this.scan.mode !== 'none') {
      const { width, height } = this.base;
      this.raw = new ImageData(new Uint8ClampedArray(this.base.data), width, height);
      applyScan(this.raw.data, width, height, 0, this.paperMap, this.scan);
    }
    this.rawCells.clear();
    this.recolor();
  }

  /** 找画面里的文件，返回图片坐标里的四个角。先在小图上找，再到大一点的图上对准。 */
  detect(): Quad | null {
    const small = this.sample(400);
    const found = detectQuad(small);
    if (!found) return null;
    const big = this.sample(1200);
    const k = big.width / small.width;
    const fine = refineQuad(big, found.map((p) => ({ x: p.x * k, y: p.y * k })) as unknown as Quad, Math.ceil(k * 2.5));
    const { w, h } = this.geo;
    const [cx, cy] = [fine.reduce((s, p) => s + p.x, 0) / 4, fine.reduce((s, p) => s + p.y, 0) / 4];
    // 往里收一点点，拉正后边上不会带进一条桌面
    const inset = (v: number, c: number, size: number, full: number) => Math.min(full, Math.max(0, ((v + (c - v) * 0.006) * full) / size));
    return fine.map((p) => ({ x: inset(p.x, cx, big.width, w), y: inset(p.y, cy, big.height, h) })) as unknown as Quad;
  }

  /** 每次几何或扫描效果变了都会换一个新的，用来判断滤镜小图要不要重画。 */
  get look(): object | null { return this.raw; }
  /** 滤镜小图用的底图：正中间一块，边长 size。 */
  swatch(size: number): ImageData {
    const { w, h } = this.geo;
    const c = this.renderGeo(this.geo, Math.min(1, size / Math.min(w, h)), true);
    const ctx = ctx2d(c, true);
    const all = ctx.getImageData(0, 0, c.width, c.height);
    if (this.scan.mode !== 'none') applyScan(all.data, c.width, c.height, 0, this.paperMap, this.scan);
    ctx.putImageData(all, 0, 0);
    const [cw, ch] = [Math.min(size, c.width), Math.min(size, c.height)];
    const out = ctx.getImageData((c.width - cw) >> 1, (c.height - ch) >> 1, cw, ch);
    freeCanvas(c);
    return out;
  }

  private recolor(): void {
    if (!this.raw) return;
    const { width, height, data } = this.raw;
    const out = new ImageData(width, height);
    applyEffect(data, out.data, effectOf(this.adjust));
    applyVignette(out.data, width, width, height, 0, this.adjust.vignette);
    ctx2d(this.view, true).putImageData(out, 0, 0);
    this.cellImages.forEach((c) => freeCanvas(c.image));
    this.cellImages.clear();
    this.canvas.requestRenderAll();
  }

  private cells(block: number): CellImage | null {
    if (!this.raw) return null;
    const hit = this.cellImages.get(block);
    if (hit) return hit;
    let raw = this.rawCells.get(block);
    if (!raw) {
      raw = averageCells(this.raw.data, this.raw.width, this.raw.height, this.viewScale, block);
      this.rawCells.set(block, raw);
    }
    const data = new ImageData(raw.cols, raw.rows);
    applyEffect(raw.data, data.data, effectOf(this.adjust));
    applyVignette(data.data, raw.cols, this.geo.w / block, this.geo.h / block, 0, this.adjust.vignette);
    const image = makeCanvas(raw.cols, raw.rows);
    ctx2d(image).putImageData(data, 0, 0);
    const made = { image, w: raw.cols * block, h: raw.rows * block };
    this.cellImages.set(block, made);
    return made;
  }

  private drawImage(ctx: CanvasRenderingContext2D): void {
    if (!this.source) return;
    const v = this.canvas.viewportTransform;
    const box = this.box;
    ctx.save();
    ctx.transform(...v);
    if (this.source.type !== 'image/jpeg' || this.shownFrame?.bg === 'none') {
      this.checker ??= makeChecker(ctx);
      if (this.checker) {
        this.checker.setTransform(new DOMMatrix([1 / v[0], 0, 0, 1 / v[0], 0, 0]));
        ctx.fillStyle = this.checker;
        ctx.fillRect(box.x, box.y, box.w, box.h);
      }
    }
    // 放得很大时显示清楚的像素块，方便看截图细节
    ctx.imageSmoothingEnabled = v[0] < 4;
    this.paintImage(ctx, this.view);
    ctx.restore();
  }

  /** 按原尺寸重画一遍：几何 → 扫描效果 → 调色 → 美化 → 打码和标注。 */
  renderFull(): HTMLCanvasElement {
    this.finishText();
    // 多选时对象坐标是相对选区的，要先换算回来；单选不用取消，导出后可以接着改
    if (this.canvas.getActiveObjects().length > 1) this.canvas.discardActiveObject();
    const box = frameBox(this.geo.w, this.geo.h, this.frame);
    // 加了背景可能超过画布上限，这时整体缩小一点
    const { k } = fitWithin(box.w, box.h, MAX_PIXELS, MAX_SIDE);
    const out = this.renderGeo(this.geo, k, true);
    const ctx = ctx2d(out, true);
    const effect = effectOf(this.adjust);
    const paper = this.scan.mode === 'none' ? null : this.paperMap;
    const strip = 256;
    for (let y = 0; y < out.height; y += strip) {
      const part = ctx.getImageData(0, y, out.width, Math.min(strip, out.height - y));
      if (paper) applyScan(part.data, out.width, out.height, y, paper, this.scan);
      applyEffect(part.data, part.data, effect);
      applyVignette(part.data, out.width, out.width, out.height, y, this.adjust.vignette);
      ctx.putImageData(part, 0, y);
    }
    if (!this.frame) { this.paintObjects(ctx); return out; }
    return this.whole(() => {
      const framed = makeCanvas(box.w * k, box.h * k);
      const fc = ctx2d(framed);
      fc.setTransform(k, 0, 0, k, -box.x * k, -box.y * k);
      this.paintImage(fc, out);
      freeCanvas(out);
      this.paintObjects(fc);
      return framed;
    });
  }

  // ---------- 历史 ----------

  private snapshot(): Snapshot {
    // canvas.toObject 会把多选里的对象换算回画布坐标
    return { geo: this.geo, adjust: { ...this.adjust }, objects: this.canvas.toObject().objects, frame: this.frame, scan: this.scan };
  }

  commit(): void {
    if (!this.history.push(this.snapshot())) return;
    this.onChange();
    this.onStep();
  }

  get canUndo(): boolean { return this.history.canUndo; }
  get canRedo(): boolean { return this.history.canRedo; }
  undo(): Promise<void> { return this.travel(() => this.history.undo()); }
  redo(): Promise<void> { return this.travel(() => this.history.redo()); }

  private travel(step: () => Snapshot | undefined): Promise<void> {
    this.queue = this.queue.then(async () => {
      this.finishText();
      this.cancelDrawing();
      const snap = step();
      if (!snap) return;
      await this.apply(snap);
      this.onStep();
    });
    return this.queue;
  }

  private async apply(snap: Snapshot): Promise<void> {
    const ready = await Promise.all(snap.objects.map((o) => (o.type === 'Sticker' ? ensureAsset(String(o.asset)) : true)));
    const objects = await util.enlivenObjects<FabricObject>(structuredClone(snap.objects.filter((_, i) => ready[i])));
    this.canvas.discardActiveObject();
    this.canvas.remove(...this.canvas.getObjects());
    const moved = JSON.stringify(this.geo) !== JSON.stringify(snap.geo);
    const before = JSON.stringify(this.box);
    this.geo = snap.geo;
    this.frame = snap.frame ?? null;
    // 旧草稿里没有后来加的字段
    this.adjust = { ...NO_ADJUST, ...snap.adjust };
    const scan = snap.scan ?? NO_SCAN;
    const rescan = scan.mode !== this.scan.mode || scan.strength !== this.scan.strength;
    this.scan = scan;
    if (moved) this.rebuild(); else if (rescan) this.rescan(); else this.recolor();
    this.canvas.add(...objects);
    this.updateTargets();
    if (before !== JSON.stringify(this.box)) this.fit(); else this.onView();
    this.onChange();
  }

  /** 镜头中心现在在画面的哪里。裁剪过的照片，它不在正中间。 */
  get lens(): Pt { return this.source && !isHom(this.geo.m) ? apply(this.geo.m, { x: this.source.w / 2, y: this.source.h / 2 }) : { x: this.geo.w / 2, y: this.geo.h / 2 }; }
  /** 整张照片的长边按现在的缩放算有多长。 */
  get lensLong(): number { return this.source && !isHom(this.geo.m) ? Math.max(this.source.w, this.source.h) * scaleOf(this.geo.m) : Math.max(this.geo.w, this.geo.h); }

  // ---------- 几何和调色 ----------

  /** 应用一步几何操作，标注跟着走。 */
  transform(op: Op, record = true): void {
    this.finishText();
    this.canvas.discardActiveObject();
    this.geo = applyOp(this.geo, op);
    this.canvas.remove(...this.canvas.getObjects().filter((o) => !transformObject(o, op)));
    this.rebuild();
    this.fit();
    if (record) this.commit();
    this.onChange();
  }

  /** 拉直时的实时预览。从 base 状态重新算，不累积误差，也不记历史。 */
  previewFrom(base: PreviewBase, op: Op): void {
    this.geo = applyOp(base.geo, op);
    base.objects.forEach(({ obj, pos }) => { obj.set(pos); transformObject(obj, op); });
    this.rebuild(DRAG_PIXELS);
    this.fit();
    // 立刻画，不等下一帧，不然裁剪框会比图片快一拍
    this.canvas.renderAll();
  }
  previewBase(): PreviewBase {
    this.finishText();
    this.canvas.discardActiveObject();
    return {
      geo: this.geo,
      objects: this.canvas.getObjects().map((obj) => ({ obj, pos: { left: obj.left, top: obj.top, angle: obj.angle } })),
    };
  }
  restoreBase(base: PreviewBase): void {
    this.geo = base.geo;
    base.objects.forEach(({ obj, pos }) => { obj.set(pos); obj.setCoords(); });
    this.rebuild();
    this.fit();
  }

  setAdjust(patch: Partial<Adjust>): void {
    this.adjust = { ...this.adjust, ...patch };
    this.recolor();
    this.canvas.renderAll();
  }

  setScan(scan: Scan): void {
    this.scan = scan;
    this.rescan();
    this.canvas.renderAll();
    this.onChange();
  }

  /** 改截图美化。null 为去掉。 */
  setFrame(frame: Frame | null): void {
    this.frame = frame;
    this.fit();
    this.onChange();
  }

  // ---------- 工具和属性 ----------

  /** 粗细、字号的基本单位：图片长边的千分之一。 */
  get unit(): number { return Math.max(this.geo.w, this.geo.h) / 1000; }

  setTool(tool: Tool): void {
    if (tool !== this.tool) {
      this.finishText();
      this.cancelDrawing();
      const box = JSON.stringify(this.box);
      this.tool = tool;
      this.canvas.discardActiveObject();
      if (box !== JSON.stringify(this.box)) this.fit();
    }
    this.layout();
    this.canvas.defaultCursor = DRAW_TOOLS.includes(tool) ? 'crosshair' : tool === 'text' ? 'text' : 'default';
    this.canvas.selection = (tool === 'select' || tool === 'sticker') && !matchMedia('(pointer: coarse)').matches;
    this.updateTargets();
    this.canvas.requestRenderAll();
    this.onChange();
  }

  get active(): FabricObject | undefined { return this.canvas.getActiveObject(); }

  /** 画图时只有刚画好的那个能拖，否则在方框里面再画箭头会变成拖动方框。 */
  private updateTargets(): void {
    const active = this.canvas.getActiveObjects();
    const all = this.tool === 'select' || this.tool === 'text' || this.tool === 'sticker' || this.tool === 'frame';
    this.canvas.getObjects().forEach((o) => { o.evented = all || active.includes(o); });
  }

  /** 选中对象的属性；没选中时是下一个要画的默认值。 */
  current(): Props {
    const o = this.active;
    const u = this.unit;
    const p = { ...this.props };
    if (o instanceof Redact) {
      p.mode = o.mode;
      p.strength = strengthOf(o.block, this.geo.w, this.geo.h);
      if (o.mode === 'solid') p.redactColor = String(o.fill);
    } else if (o instanceof Sticker) {
      p.opacity = Math.round(o.opacity * 100);
      if (o.number) p.color = String(o.fill);
    } else if (o instanceof Arrow) {
      p.color = String(o.fill);
      p.stroke = o.thick / u;
    } else if (o instanceof IText) {
      p.color = String(o.fill);
      p.font = (o.fontSize * o.scaleY) / u;
      p.outline = o.strokeWidth > 0;
    } else if (o instanceof Path) {
      p.color = String(o.stroke);
      p.stroke = (o.strokeWidth * o.scaleX) / u;
    } else if (o instanceof Rect) {
      p.color = String(o.stroke);
      p.stroke = o.strokeWidth / u;
    }
    return p;
  }

  setProps(patch: Partial<Props>): void {
    this.props = { ...this.props, ...patch };
    const o = this.active;
    const u = this.unit;
    if (o instanceof Redact) {
      if (patch.mode) o.mode = patch.mode;
      if (patch.strength) o.block = blockFor(patch.strength, this.geo.w, this.geo.h);
      if (patch.redactColor) o.set('fill', patch.redactColor);
    } else if (o instanceof Sticker) {
      if (patch.opacity) o.set('opacity', patch.opacity / 100);
      if (patch.color && o.number) o.set('fill', patch.color);
    } else if (o instanceof Arrow) {
      if (patch.color) o.set('fill', patch.color);
      if (patch.stroke) o.setThick(patch.stroke * u);
    } else if (o instanceof IText) {
      if (patch.font) o.set({ fontSize: patch.font * u, scaleX: 1, scaleY: 1 });
      if (patch.color) o.set('fill', patch.color);
      if (patch.outline !== undefined || patch.color || patch.font) styleOutline(o, patch.outline ?? o.strokeWidth > 0);
      o.setCoords();
    } else if (o instanceof Path) {
      if (patch.color) o.set('stroke', patch.color);
      if (patch.stroke) o.set('strokeWidth', (patch.stroke * u) / o.scaleX);
      o.setCoords();
    } else if (o instanceof Rect) {
      if (patch.color) o.set('stroke', patch.color);
      if (patch.stroke) o.set('strokeWidth', patch.stroke * u);
      o.setCoords();
    }
    this.canvas.requestRenderAll();
    this.onChange();
  }

  get text(): string { const o = this.active; return o instanceof IText ? o.text : ''; }
  setText(s: string): void {
    const o = this.active;
    if (!(o instanceof IText)) return;
    // 面板里输入时不在画布上编辑，避免两个输入框抢光标
    if (o.isEditing) o.exitEditing();
    o.set('text', s);
    o.setCoords();
    this.canvas.requestRenderAll();
  }
  /** 面板里的文字输入结束。空文字直接删掉。 */
  endText(): void {
    this.dropEmptyText();
    this.commit();
  }
  private dropEmptyText(): void {
    const empty = this.canvas.getObjects().filter((o) => o instanceof IText && !o.isEditing && !o.text.trim());
    if (empty.length) { this.canvas.discardActiveObject(); this.canvas.remove(...empty); }
  }
  private finishText(): void {
    const o = this.active;
    if (o instanceof IText && o.isEditing) o.exitEditing();
    this.dropEmptyText();
  }

  removeActive(): void {
    const list = this.canvas.getActiveObjects();
    if (!list.length) return;
    const o = this.active;
    if (o instanceof IText && o.isEditing) return;
    this.canvas.discardActiveObject();
    this.canvas.remove(...list);
    this.commit();
    this.onChange();
  }

  deselect(): void {
    this.cancelDrawing();
    this.finishText();
    this.canvas.discardActiveObject();
    this.canvas.requestRenderAll();
  }

  // ---------- 画 ----------

  private down({ e, target, scenePoint }: TPointerEventInfo<TPointerEvent>): void {
    if (this.pinch || target) return;
    if (DRAW_TOOLS.includes(this.tool)) {
      this.drawing = { from: scenePoint, obj: null, pts: [scenePoint] };
    } else if ((this.tool === 'select' || this.tool === 'sticker' || this.tool === 'frame') && isTouch(e)) {
      this.pan = clientPoint(e);
    }
  }

  private move({ e, scenePoint: p }: TPointerEventInfo<TPointerEvent>): void {
    if (this.pinch) return;
    if (this.pan) {
      const at = clientPoint(e);
      this.panBy(at.x - this.pan.x, at.y - this.pan.y);
      this.pan = at;
      return;
    }
    const d = this.drawing;
    if (!d) return;
    if (this.tool === 'pen') {
      d.pts.push(p);
      this.canvas.requestRenderAll();
      return;
    }
    const slop = 4 / this.canvas.getZoom();
    if (!d.obj) {
      if (Math.hypot(p.x - d.from.x, p.y - d.from.y) < slop) return;
      d.obj = this.newShape();
      d.obj.evented = false;
      // 打码遮的是图片，放在标注下面，不会把箭头和文字盖掉
      if (d.obj instanceof Redact) this.canvas.insertAt(this.canvas.getObjects().filter((o) => o instanceof Redact).length, d.obj);
      else this.canvas.add(d.obj);
    }
    if (d.obj instanceof Arrow) {
      d.obj.setEnds(d.from, p);
    } else {
      let w = p.x - d.from.x;
      let h = p.y - d.from.y;
      if ('shiftKey' in e && e.shiftKey) {
        const s = Math.max(Math.abs(w), Math.abs(h));
        w = Math.sign(w || 1) * s;
        h = Math.sign(h || 1) * s;
      }
      d.obj.set({ left: d.from.x + w / 2, top: d.from.y + h / 2, width: Math.max(1, Math.abs(w)), height: Math.max(1, Math.abs(h)) });
      d.obj.setCoords();
    }
    this.canvas.requestRenderAll();
  }

  private up({ e, target, scenePoint }: TPointerEventInfo<TPointerEvent>): void {
    this.pan = null;
    if (this.tool === 'text' && !target && !this.pinch) { this.placeText(scenePoint, isTouch(e)); return; }
    const d = this.drawing;
    this.drawing = null;
    if (!d) return;
    let obj = d.obj;
    if (this.tool === 'pen') {
      obj = new Path(penPath(d.pts), {
        fill: '', stroke: this.props.color, strokeWidth: this.props.stroke * this.unit, strokeLineCap: 'round', strokeLineJoin: 'round',
      });
      this.canvas.add(obj);
    }
    if (!obj) return;
    obj.evented = true;
    obj.setCoords();
    // 画笔往往连着画好几笔，不选中，免得手柄挡住
    if (this.tool !== 'pen') this.canvas.setActiveObject(obj);
    this.updateTargets();
    this.canvas.requestRenderAll();
    this.commit();
  }

  private newShape(): FabricObject {
    const u = this.unit;
    const { color, stroke, mode, redactColor, strength } = this.props;
    if (this.tool === 'arrow') return new Arrow({ fill: color, thick: stroke * u });
    if (this.tool === 'redact') return new Redact({ mode, fill: redactColor, block: blockFor(strength, this.geo.w, this.geo.h) });
    return new Rect({ fill: 'transparent', stroke: color, strokeWidth: stroke * u, strokeUniform: true, strokeLineJoin: 'round' });
  }

  private placeText(p: Pt, touch: boolean): void {
    const text = new IText(this.placeholder(), {
      left: p.x, top: p.y, fontFamily: FONT, fontWeight: 'bold', fontSize: this.props.font * this.unit,
      fill: this.props.color, paintFirst: 'stroke', strokeLineJoin: 'round',
    });
    styleOutline(text, this.props.outline);
    this.setTool('select');
    this.canvas.add(text);
    this.canvas.setActiveObject(text);
    if (!touch) { text.enterEditing(); text.selectAll(); }
    this.commit();
    this.onText(touch);
  }

  /** 把贴纸放到当前看得见的画面中间。asset 为 'num' 时放下一个序号。 */
  async placeSticker(asset: string): Promise<void> {
    let id = asset;
    if (id === 'num') {
      const used = this.canvas.getObjects().map((o) => (o instanceof Sticker ? Number(o.number) : 0));
      id = `num:${Math.max(0, ...used) + 1}`;
    }
    const src = this.source;
    if (!(await ensureAsset(id)) || src !== this.source) return;
    const a = assetOf(id) ?? { w: 100, h: 100 };
    const { w, h } = this.geo;
    // 序号和表情小一点，自己的图片大一点
    const side = Math.max(w, h) * (id.startsWith('num:') ? 0.07 : id.startsWith('emoji:') ? 0.14 : 0.3);
    const k = Math.min(side / Math.max(a.w, a.h), w / a.w, h / a.h);
    const v = this.canvas.viewportTransform;
    const seen = (len: number, size: number, off: number) => (Math.max(0, -off / v[0]) + Math.min(len, (size - off) / v[0])) / 2;
    const at = { x: seen(w, this.canvas.width, v[4]), y: seen(h, this.canvas.height, v[5]) };
    // 连着放几个时错开，不会叠在一起看不见
    while (this.canvas.getObjects().some((o) => o instanceof Sticker && Math.hypot(o.left - at.x, o.top - at.y) < side * 0.2)) {
      at.x += side * 0.5;
      at.y += side * 0.3;
      if (at.x > w || at.y > h) { at.x = w * (0.2 + Math.random() * 0.6); at.y = h * (0.2 + Math.random() * 0.6); }
    }
    const o = new Sticker({
      asset: id, width: a.w, height: a.h, scaleX: k, scaleY: k, left: at.x, top: at.y, opacity: this.props.opacity / 100, fill: this.props.color,
    });
    this.canvas.add(o);
    this.canvas.setActiveObject(o);
    this.updateTargets();
    this.canvas.requestRenderAll();
    this.commit();
  }
  /** 当前画面用到的用户图片，草稿要一起保存。 */
  get userAssets(): string[] {
    return [...new Set(this.state.objects.map((o) => String(o.asset ?? '')).filter((id) => id.startsWith('user:')))];
  }

  private drawPenStroke(ctx: CanvasRenderingContext2D): void {
    const d = this.drawing;
    if (!d || this.tool !== 'pen') return;
    ctx.save();
    ctx.transform(...this.canvas.viewportTransform);
    ctx.strokeStyle = this.props.color;
    ctx.lineWidth = this.props.stroke * this.unit;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke(new Path2D(penPath(d.pts)));
    ctx.restore();
  }

  private cancelDrawing(): void {
    if (this.drawing?.obj) this.canvas.remove(this.drawing.obj);
    this.drawing = null;
    this.pan = null;
    this.canvas.requestRenderAll();
  }

  // ---------- 视图 ----------

  /** 按容器重新量画布大小，没变就什么都不做。 */
  layout(): void {
    const { clientWidth: w, clientHeight: h } = this.host;
    if (!w || !h || (w === this.canvas.width && h === this.canvas.height)) return;
    this.canvas.setDimensions({ width: w, height: h });
    if (this.fitted) this.fit(); else this.onView();
  }

  private get fitZoom(): number {
    const pad = Math.min(this.canvas.width, this.canvas.height) < 500 ? 16 : 40;
    const { w, h } = this.box;
    return Math.min((this.canvas.width - pad * 2) / w, (this.canvas.height - pad * 2) / h, 4);
  }

  fit(): void {
    const z = Math.max(0.001, this.fitZoom);
    const { x, y, w, h } = this.box;
    this.canvas.setViewportTransform([z, 0, 0, z, (this.canvas.width - w * z) / 2 - x * z, (this.canvas.height - h * z) / 2 - y * z]);
    this.fitted = true;
    this.canvas.requestRenderAll();
    this.onView();
  }

  get zoom(): number { return this.canvas.getZoom(); }

  zoomBy(k: number, at?: Pt): void {
    const z = Math.min(16, Math.max(Math.min(this.fitZoom, 1) * 0.5, this.zoom * k));
    this.canvas.zoomToPoint(new Point(at?.x ?? this.canvas.width / 2, at?.y ?? this.canvas.height / 2), z);
    this.fitted = false;
    this.keepInView();
  }

  private panBy(dx: number, dy: number): void {
    this.canvas.relativePan(new Point(dx, dy));
    this.fitted = false;
    this.keepInView();
  }

  /** 图片至少留一部分在窗口里，不会拖丢。 */
  private keepInView(): void {
    const v = [...this.canvas.viewportTransform] as TMat2D;
    const keep = 60;
    const { box } = this;
    v[4] = Math.min(this.canvas.width - keep - box.x * v[0], Math.max(keep - (box.x + box.w) * v[0], v[4]));
    v[5] = Math.min(this.canvas.height - keep - box.y * v[3], Math.max(keep - (box.y + box.h) * v[3], v[5]));
    this.canvas.setViewportTransform(v);
    this.canvas.requestRenderAll();
    this.onView();
  }

  private wireViewInput(): void {
    const { host } = this;
    const local = (x: number, y: number): Pt => { const r = host.getBoundingClientRect(); return { x: x - r.left, y: y - r.top }; };

    host.addEventListener('wheel', (e) => {
      if (!this.source) return;
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) this.zoomBy(Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.004)), local(e.clientX, e.clientY));
      else this.panBy(-e.deltaX, -e.deltaY);
    }, { passive: false });

    // 双指缩放和平移。在捕获阶段拦下，Fabric 就不会同时画线
    const two = (e: TouchEvent) => {
      const [a, b] = [local(e.touches[0].clientX, e.touches[0].clientY), local(e.touches[1].clientX, e.touches[1].clientY)];
      return { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
    };
    host.addEventListener('touchstart', (e) => {
      if (e.touches.length < 2) return;
      e.preventDefault();
      e.stopPropagation();
      this.cancelDrawing();
      this.pinch = two(e);
    }, { capture: true, passive: false });
    host.addEventListener('touchmove', (e) => {
      if (!this.pinch) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.touches.length < 2) return;
      const now = two(e);
      this.panBy(now.mid.x - this.pinch.mid.x, now.mid.y - this.pinch.mid.y);
      this.zoomBy(now.dist / this.pinch.dist, now.mid);
      this.pinch = now;
    }, { capture: true, passive: false });
    const end = (e: TouchEvent) => { if (this.pinch && !e.touches.length) setTimeout(() => (this.pinch = null)); };
    host.addEventListener('touchend', end, true);
    host.addEventListener('touchcancel', end, true);

    // 按住空格或用鼠标中键拖动画面
    const typing = () => /^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(document.activeElement?.tagName ?? '');
    addEventListener('keydown', (e) => {
      if (e.code === 'Space' && !typing() && this.source) { this.spaceDown = true; host.classList.add('grab'); e.preventDefault(); }
    });
    addEventListener('keyup', (e) => { if (e.code === 'Space') { this.spaceDown = false; host.classList.remove('grab'); } });
    host.addEventListener('mousedown', (e) => {
      if (!this.spaceDown && e.button !== 1) return;
      e.preventDefault();
      e.stopPropagation();
      let last = { x: e.clientX, y: e.clientY };
      const move = (ev: MouseEvent) => { this.panBy(ev.clientX - last.x, ev.clientY - last.y); last = { x: ev.clientX, y: ev.clientY }; };
      addEventListener('mousemove', move);
      addEventListener('mouseup', () => removeEventListener('mousemove', move), { once: true });
    }, true);
  }
}

export interface PreviewBase { geo: Geo; objects: { obj: FabricObject; pos: { left: number; top: number; angle: number } }[] }

function styleOutline(o: IText, on: boolean): void {
  o.set({ stroke: on ? contrastColor(String(o.fill)) : '', strokeWidth: on ? o.fontSize / 7 : 0 });
}

/** 用逐像素取样画出透视。只读用得到的那块源图，省内存。 */
function warp(img: HTMLCanvasElement, m: Hom, out: HTMLCanvasElement, ctx: CanvasRenderingContext2D): void {
  const inv = invert(m);
  const corners = [[0, 0], [out.width, 0], [out.width, out.height], [0, out.height]].map(([x, y]) => apply(inv, { x, y }));
  const [xs, ys] = [corners.map((p) => p.x), corners.map((p) => p.y)];
  const x0 = Math.max(0, Math.floor(Math.min(...xs)) - 1);
  const y0 = Math.max(0, Math.floor(Math.min(...ys)) - 1);
  const x1 = Math.min(img.width, Math.ceil(Math.max(...xs)) + 1);
  const y1 = Math.min(img.height, Math.ceil(Math.max(...ys)) + 1);
  const src = ctx2d(img).getImageData(x0, y0, Math.max(1, x1 - x0), Math.max(1, y1 - y0));
  const shifted = mul([1, 0, 0, 1, -x0, -y0], inv) as Hom;
  for (let y = 0; y < out.height; y += 256) {
    const part = ctx.createImageData(out.width, Math.min(256, out.height - y));
    warpRows(src, shifted, out.width, y, part.height, part.data);
    ctx.putImageData(part, 0, y);
  }
}

/** 拉正时标注怎么跟着变。返回 false 表示它在画面外，应该拿掉。 */
function warpObject(o: FabricObject, op: Op): boolean {
  const c = o.getCenterPoint();
  if (o instanceof Rect) {
    // 方框和打码框不能变成梯形，用外接矩形。打码宁可多盖一点，也不能漏
    const m = o.calcTransformMatrix();
    const [x, y] = [o.width / 2, o.height / 2];
    const corners = [[-x, -y], [x, -y], [x, y], [-x, y]].map(([px, py]) => new Point(px, py).transform(m));
    const r = boundsAfter(op.m, corners, op.w, op.h);
    if (!r) return false;
    const k = depth(op.m, c) > 0 ? scaleOf(op.m, c) : 1;
    o.set({ angle: 0, scaleX: 1, scaleY: 1, skewX: 0, skewY: 0, flipX: false, flipY: false, width: r.w, height: r.h, strokeWidth: o.strokeWidth * k });
    o.setPositionByOrigin(new Point(r.x + r.w / 2, r.y + r.h / 2), 'center', 'center');
    if (o instanceof Redact) o.block = Math.max(1, o.block * k);
    o.setCoords();
    return true;
  }
  const ends = o instanceof Arrow ? o.ends() : [c];
  if (ends.some((p) => depth(op.m, p) <= 0)) return false;
  const k = scaleOf(op.m, c);
  const at = apply(op.m, c);
  if (o instanceof Arrow) {
    o.thick *= k;
    o.setEnds(apply(op.m, ends[0]), apply(op.m, ends[1]));
  } else if (o instanceof Path) {
    util.applyTransformToObject(o, util.multiplyTransformMatrices([...localAffine(op.m, c)] as TMat2D, o.calcTransformMatrix()));
  } else {
    // 文字和贴纸保持原样，只换位置和大小
    o.set({ scaleX: o.scaleX * k, scaleY: o.scaleY * k });
    o.setPositionByOrigin(new Point(at.x, at.y), 'center', 'center');
  }
  o.setCoords();
  return true;
}

function transformObject(o: FabricObject, op: Op): boolean {
  if (isHom(op.m)) return warpObject(o, op);
  const m: Affine = op.m;
  const k = Math.sqrt(op.sx * op.sy);
  if (o instanceof Arrow) {
    const [a, b] = o.ends();
    o.thick *= k;
    o.setEnds(apply(m, a), apply(m, b));
    return true;
  }
  /** 文字和贴纸不变形，也不变成镜像 */
  const rigid = o instanceof IText || o instanceof Sticker;
  const uniform = Math.abs(op.sx - op.sy) < 1e-3 * op.sx;
  if (!uniform && !rigid) {
    util.applyTransformToObject(o, util.multiplyTransformMatrices([...m] as TMat2D, o.calcTransformMatrix()));
    if (o.strokeUniform) o.set('strokeWidth', o.strokeWidth * k);
  } else {
    const c = apply(m, o.getCenterPoint());
    let angle = o.angle;
    if (op.flip) {
      angle = -angle;
      // 文字和贴纸只换位置，不变成镜像；其他标注跟着画面翻
      if (!rigid) {
        const horizontal = m[0] < 0;
        o.set(horizontal ? 'flipX' : 'flipY', !(horizontal ? o.flipX : o.flipY));
      }
    }
    o.set('angle', angle + op.rot);
    if (o instanceof Rect) o.set({ width: o.width * k, height: o.height * k, strokeWidth: o.strokeWidth * k });
    else o.set({ scaleX: o.scaleX * k, scaleY: o.scaleY * k });
    o.setPositionByOrigin(new Point(c.x, c.y), 'center', 'center');
  }
  if (o instanceof Redact) o.block = Math.max(1, o.block * k);
  o.setCoords();
  return true;
}

const isTouch = (e: TPointerEvent): boolean => 'touches' in e || ('pointerType' in e && e.pointerType === 'touch');
function clientPoint(e: TPointerEvent): Pt {
  const p = 'touches' in e ? (e.touches[0] ?? e.changedTouches[0]) : e;
  return { x: p.clientX, y: p.clientY };
}

function makeChecker(ctx: CanvasRenderingContext2D): CanvasPattern | null {
  const c = makeCanvas(16, 16);
  const k = ctx2d(c);
  k.fillStyle = '#fff';
  k.fillRect(0, 0, 16, 16);
  k.fillStyle = '#d5dbdc';
  k.fillRect(0, 0, 8, 8);
  k.fillRect(8, 8, 8, 8);
  return ctx.createPattern(c, 'repeat');
}
