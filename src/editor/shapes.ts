import { Control, FabricObject, Point, Rect, classRegistry, util, type TPointerEvent, type Transform } from 'fabric';
import { arrowHeight, arrowOutline } from '../core/shapes';

export type RedactMode = 'mosaic' | 'blur' | 'solid';

/** 给打码框提供“每格一个平均色”的小图，由编辑器在换图、调色后更新。 */
export interface CellImage { image: HTMLCanvasElement; w: number; h: number }
let cellsFor: (block: number) => CellImage | null = () => null;
export const setCellSource = (fn: typeof cellsFor): void => { cellsFor = fn; };

export interface RedactProps { mode: RedactMode; block: number }

/** 打码框。它是一扇“窗”：透过它看到的是打过码的整张画面，所以移动时内容跟着位置变。 */
export class Redact extends Rect {
  static type = 'Redact';
  static customProperties = ['mode', 'block'];
  declare mode: RedactMode;
  declare block: number;

  constructor(options: Record<string, unknown> = {}) {
    super({ strokeWidth: 0, mode: 'mosaic', block: 16, ...options } as object);
    this.setControlVisible('mtr', false);
  }

  _render(ctx: CanvasRenderingContext2D): void {
    if (this.mode === 'solid') { super._render(ctx); return; }
    const cells = cellsFor(this.block);
    ctx.beginPath();
    ctx.rect(-this.width / 2, -this.height / 2, this.width, this.height);
    if (!cells) { ctx.fillStyle = '#888'; ctx.fill(); return; }
    ctx.save();
    ctx.clip();
    // 回到图片坐标，把整张打码图画进这扇窗
    ctx.transform(...util.invertTransform(this.calcTransformMatrix()));
    ctx.imageSmoothingEnabled = this.mode === 'blur';
    ctx.drawImage(cells.image, 0, 0, cells.w, cells.h);
    ctx.restore();
  }
}

const dragEnd = (end: -1 | 1) => (_e: TPointerEvent, tr: Transform, x: number, y: number): boolean => {
  const arrow = tr.target as Arrow;
  const [a, b] = arrow.ends();
  if (end === -1) arrow.setEnds({ x, y }, b);
  else arrow.setEnds(a, { x, y });
  return true;
};

/** 箭头。只有两个端点手柄，拖哪头动哪头。 */
export class Arrow extends FabricObject {
  static type = 'Arrow';
  static customProperties = ['thick'];
  declare thick: number;

  static createControls() {
    return {
      controls: {
        tail: new Control({ x: -0.5, y: 0, actionName: 'modify', actionHandler: dragEnd(-1) }),
        tip: new Control({ x: 0.5, y: 0, actionName: 'modify', actionHandler: dragEnd(1) }),
      },
    };
  }

  constructor(options: Record<string, unknown> = {}) {
    super({ strokeWidth: 0, thick: 6, hasBorders: false, ...options } as object);
  }

  ends(): [Point, Point] {
    const m = this.calcTransformMatrix();
    return [new Point(-this.width / 2, 0).transform(m), new Point(this.width / 2, 0).transform(m)];
  }

  setEnds(a: { x: number; y: number }, b: { x: number; y: number }): void {
    this.set({
      width: Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)),
      height: arrowHeight(this.thick),
      scaleX: 1, scaleY: 1, flipX: false, flipY: false, skewX: 0, skewY: 0,
      angle: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI,
      left: (a.x + b.x) / 2,
      top: (a.y + b.y) / 2,
    });
    this.setCoords();
  }

  setThick(t: number): void {
    this.set({ thick: t, height: arrowHeight(t) });
    this.setCoords();
  }

  _render(ctx: CanvasRenderingContext2D): void {
    ctx.beginPath();
    arrowOutline(this.width, this.thick).forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.closePath();
    ctx.fillStyle = String(this.fill);
    ctx.fill();
  }
}

classRegistry.setClass(Redact, 'Redact');
classRegistry.setClass(Arrow, 'Arrow');
