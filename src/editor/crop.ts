import { centeredRect, dragRect, roundRect, type Handle, type Rect } from '../core/geometry';
import type { Stage } from './stage';

const HANDLES: Handle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

/** 盖在画布上的裁剪框。用普通网页元素做，鼠标、触摸和键盘都能操作。 */
export class CropBox {
  readonly el = document.createElement('div');
  rect: Rect = { x: 0, y: 0, w: 1, h: 1 };
  ratio: number | null = null;
  onChange: () => void = () => {};
  private box = document.createElement('div');

  constructor(host: HTMLElement, private stage: Stage) {
    this.el.className = 'crop-layer';
    this.el.hidden = true;
    this.box.className = 'crop-box';
    this.box.tabIndex = 0;
    this.box.setAttribute('role', 'group');
    this.box.dataset.i18nLabel = 'crop.box';
    for (const h of HANDLES) {
      const d = document.createElement('i');
      d.className = `h ${h}`;
      d.dataset.h = h;
      this.box.append(d);
    }
    this.el.append(this.box);
    host.append(this.el);
    this.box.addEventListener('pointerdown', (e) => this.start(e));
    this.box.addEventListener('keydown', (e) => {
      const step = e.shiftKey ? 10 : 1;
      const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
      if (!d) return;
      e.preventDefault();
      this.set(dragRect(this.rect, 'move', d[0], d[1], this.W, this.H, null));
    });
  }

  private get W(): number { return this.stage.geo.w; }
  private get H(): number { return this.stage.geo.h; }

  show(): void { this.el.hidden = false; this.reset(); }
  hide(): void { this.el.hidden = true; }

  /** 回到当前比例下的最大框。 */
  reset(): void { this.set(centeredRect(this.W, this.H, this.ratio)); }
  setRatio(r: number | null): void {
    this.ratio = r;
    if (r) this.reset(); else this.onChange();
  }
  private set(r: Rect): void { this.rect = r; this.place(); this.onChange(); }

  get pixels(): Rect { return roundRect(this.rect, this.W, this.H); }
  /** 框住整张图，等于没有裁剪 */
  get full(): boolean { const r = this.pixels; return r.w === this.W && r.h === this.H; }

  place(): void {
    if (this.el.hidden) return;
    const v = this.stage.canvas.viewportTransform;
    Object.assign(this.box.style, {
      left: `${this.rect.x * v[0] + v[4]}px`,
      top: `${this.rect.y * v[3] + v[5]}px`,
      width: `${this.rect.w * v[0]}px`,
      height: `${this.rect.h * v[3]}px`,
    });
  }

  private start(e: PointerEvent): void {
    if (e.button !== 0) return;
    e.preventDefault();
    this.box.focus({ preventScroll: true });
    const handle = ((e.target as HTMLElement).dataset.h ?? 'move') as Handle;
    const from = { x: e.clientX, y: e.clientY };
    const begin = this.rect;
    const id = e.pointerId;
    this.box.setPointerCapture(id);
    const min = 24 / this.stage.zoom;
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      const z = this.stage.zoom;
      this.set(dragRect(begin, handle, (ev.clientX - from.x) / z, (ev.clientY - from.y) / z, this.W, this.H, this.ratio, min));
    };
    const end = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      this.box.removeEventListener('pointermove', move);
      this.box.removeEventListener('pointerup', end);
      this.box.removeEventListener('pointercancel', end);
    };
    this.box.addEventListener('pointermove', move);
    this.box.addEventListener('pointerup', end);
    this.box.addEventListener('pointercancel', end);
  }
}
