import { isConvex, type Pt, type Quad } from '../core/geometry';
import { LOUPE, loupeAt, loupeScale } from '../core/loupe';
import { t } from '../i18n';
import { ctx2d } from '../io/canvas';
import type { Stage } from './stage';

const NS = 'http://www.w3.org/2000/svg';

/** 透视用的四边形：四个角各自拖动，鼠标、触摸和方向键都能用。 */
export class QuadBox {
  readonly el = document.createElement('div');
  quad: Quad = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }, { x: 0, y: 1 }];
  moved = false;
  onChange: () => void = () => {};
  private shade = document.createElementNS(NS, 'path');
  private line = document.createElementNS(NS, 'path');
  private handles: HTMLButtonElement[] = [];
  private loupe = document.createElement('canvas');
  /** 正在放大看的角。null 为不显示 */
  private zoomed: number | null = null;

  constructor(host: HTMLElement, private stage: Stage) {
    this.el.className = 'quad-layer';
    this.el.hidden = true;
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('aria-hidden', 'true');
    this.shade.setAttribute('class', 'shade');
    this.shade.setAttribute('fill-rule', 'evenodd');
    this.line.setAttribute('class', 'line');
    svg.append(this.shade, this.line);
    this.el.append(svg);
    for (let i = 0; i < 4; i++) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'corner';
      b.dataset.corner = String(i);
      b.addEventListener('pointerdown', (e) => this.start(e, i));
      b.addEventListener('keydown', (e) => {
        const step = e.shiftKey ? 10 : 1;
        const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
        if (!d) return;
        e.preventDefault();
        this.zoomed = i;
        this.put(i, { x: this.quad[i].x + d[0], y: this.quad[i].y + d[1] });
        this.magnify();
      });
      b.addEventListener('blur', () => this.unzoom());
      this.handles.push(b);
      this.el.append(b);
    }
    this.loupe.className = 'loupe';
    this.loupe.hidden = true;
    this.loupe.setAttribute('aria-hidden', 'true');
    this.el.append(this.loupe);
    host.append(this.el);
    this.label();
  }

  label(): void { this.handles.forEach((b, i) => b.setAttribute('aria-label', t('persp.corner', { n: i + 1 }))); }

  show(): void { this.el.hidden = false; this.reset(); }
  get shown(): boolean { return !this.el.hidden; }
  hide(): void { this.el.hidden = true; this.unzoom(); }

  reset(): void {
    const { w, h } = this.stage.geo;
    const [x, y] = [w * 0.1, h * 0.1];
    this.quad = [{ x, y }, { x: w - x, y }, { x: w - x, y: h - y }, { x, y: h - y }];
    this.moved = false;
    this.place();
    this.onChange();
  }

  /** 直接放到找到的四个角上。 */
  set(quad: Quad): void {
    this.quad = quad;
    this.moved = false;
    this.place();
    this.onChange();
  }

  /** 移动一个角。会让四边形翻折或太扁的位置不接受。 */
  private put(i: number, p: Pt): void {
    const { w, h } = this.stage.geo;
    const next = [...this.quad] as [Pt, Pt, Pt, Pt];
    next[i] = { x: Math.min(w, Math.max(0, p.x)), y: Math.min(h, Math.max(0, p.y)) };
    if (!isConvex(next)) return;
    this.quad = next;
    this.moved = true;
    this.place();
    this.onChange();
  }

  place(): void {
    if (this.el.hidden) return;
    const v = this.stage.canvas.viewportTransform;
    const at = this.quad.map((p) => ({ x: p.x * v[0] + v[4], y: p.y * v[3] + v[5] }));
    const mix = (a: Pt, b: Pt, k: number) => `${a.x + (b.x - a.x) * k} ${a.y + (b.y - a.y) * k}`;
    const loop = `M${at.map((p) => `${p.x} ${p.y}`).join('L')}Z`;
    this.shade.setAttribute('d', `M-9 -9H9999V9999H-9Z${loop}`);
    // 三等分线，方便对齐文件的横竖边
    const [a, b, c, d] = at;
    const grid = [1 / 3, 2 / 3].map((k) => `M${mix(a, b, k)}L${mix(d, c, k)}M${mix(a, d, k)}L${mix(b, c, k)}`).join('');
    this.line.setAttribute('d', loop + grid);
    this.handles.forEach((el, i) => Object.assign(el.style, { left: `${at[i].x}px`, top: `${at[i].y}px` }));
    this.magnify();
  }

  private unzoom(): void {
    this.zoomed = null;
    this.loupe.hidden = true;
  }

  /** 在手指旁边放大画出正在移动的角，还有连到两边的线。 */
  private magnify(): void {
    if (this.zoomed === null || this.el.hidden) return;
    const { zoomed: i, quad, stage, loupe } = this;
    const dpr = Math.min(3, devicePixelRatio || 1);
    const size = Math.round(LOUPE * dpr);
    if (loupe.width !== size) loupe.width = loupe.height = size;
    const c = quad[i];
    const v = stage.canvas.viewportTransform;
    const k = loupeScale(stage.zoom);
    const ctx = ctx2d(loupe);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    stage.paintAround(ctx, c, k, LOUPE);
    const mid = LOUPE / 2;
    ctx.beginPath();
    for (const p of [quad[(i + 3) % 4], c, quad[(i + 1) % 4]]) ctx.lineTo(mid + (p.x - c.x) * k, mid + (p.y - c.y) * k);
    ctx.lineJoin = 'round';
    for (const [color, width] of [['#fff', 3], ['#0f766e', 1.5]] as const) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.stroke();
    }
    const at = loupeAt({ x: c.x * v[0] + v[4], y: c.y * v[3] + v[5] }, this.el.clientWidth, this.el.clientHeight);
    Object.assign(loupe.style, { left: `${at.x - mid}px`, top: `${at.y - mid}px` });
    loupe.hidden = false;
  }

  private start(e: PointerEvent, i: number): void {
    if (e.button !== 0) return;
    e.preventDefault();
    const el = this.handles[i];
    el.focus({ preventScroll: true });
    const from = { x: e.clientX, y: e.clientY };
    const begin = this.quad[i];
    const id = e.pointerId;
    el.setPointerCapture(id);
    // 一按住就放大，不用先拖动
    this.zoomed = i;
    this.magnify();
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      const z = this.stage.zoom;
      this.put(i, { x: begin.x + (ev.clientX - from.x) / z, y: begin.y + (ev.clientY - from.y) / z });
    };
    const end = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      this.unzoom();
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', end);
      el.removeEventListener('pointercancel', end);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }
}
