import type { Pt, Rect } from '../core/geometry';
import { turn, unturn, type Marks } from '../core/idphoto';
import { LOUPE, loupeAt, loupeScale } from '../core/loupe';
import { ctx2d, freeCanvas, makeCanvas, scaled } from '../io/canvas';

export type Mode = 'head' | 'frame';
export type LineName = 'crown' | 'chin' | 'mid';
const LINES: readonly LineName[] = ['crown', 'chin', 'mid'];

/** 证件照的画面：标头顶和下巴，或者拖动照片取景。画面上的线只是辅助，不会进成品。 */
export class IdStage {
  photo: HTMLCanvasElement | null = null;
  /** 缩小的预览，拖动时不卡 */
  private small: HTMLCanvasElement | null = null;
  deg = 0;
  marks: Marks = { crown: 0, chin: 1, mid: 0 };
  frame: Rect = { x: 0, y: 0, w: 1, h: 1 };
  mode: Mode = 'head';
  /** 取景时画在框里的参考：下巴该落在哪一段，占框高 */
  band: [number, number] | null = null;
  good = false;
  onMarks: () => void = () => {};
  onFrame: () => void = () => {};
  private view = { x: 0, y: 0, k: 1 };
  private handles = {} as Record<LineName, HTMLButtonElement>;
  private loupe = document.createElement('canvas');
  private held: { line: LineName; at: Pt } | null = null;
  private touches = new Map<number, Pt>();

  constructor(private host: HTMLElement, private canvas: HTMLCanvasElement) {
    for (const name of LINES) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `id-line ${name}`;
      b.dataset.line = name;
      b.addEventListener('pointerdown', (e) => this.grab(e, name));
      b.addEventListener('keydown', (e) => {
        const n = e.shiftKey ? 10 : 1;
        const d = name === 'mid' ? { ArrowLeft: -n, ArrowRight: n }[e.key] : { ArrowUp: -n, ArrowDown: n }[e.key];
        if (!d) return;
        e.preventDefault();
        this.put(name, this.marks[name] + d / this.view.k);
      });
      this.handles[name] = b;
      host.append(b);
    }
    this.loupe.className = 'loupe';
    this.loupe.hidden = true;
    this.loupe.setAttribute('aria-hidden', 'true');
    host.append(this.loupe);
    canvas.addEventListener('pointerdown', (e) => this.press(e));
    canvas.addEventListener('wheel', (e) => {
      if (this.mode !== 'frame' || !this.photo) return;
      e.preventDefault();
      this.zoomBy(Math.exp(-e.deltaY * 0.0015));
    }, { passive: false });
    canvas.addEventListener('keydown', (e) => {
      if (this.mode !== 'frame') return;
      const n = (e.shiftKey ? 10 : 1) / this.view.k;
      const d = { ArrowLeft: [n, 0], ArrowRight: [-n, 0], ArrowUp: [0, n], ArrowDown: [0, -n] }[e.key];
      if (d) { e.preventDefault(); this.move(d[0], d[1]); } else if (e.key === '+' || e.key === '=') this.zoomBy(1.03); else if (e.key === '-') this.zoomBy(1 / 1.03);
    });
    new ResizeObserver(() => this.draw()).observe(host);
  }

  label(name: LineName, text: string): void {
    const b = this.handles[name];
    b.setAttribute('aria-label', text);
    b.dataset.text = text;
  }

  set(photo: HTMLCanvasElement | null): void {
    freeCanvas(this.photo);
    if (this.small !== this.photo) freeCanvas(this.small);
    this.photo = this.small = photo;
    if (photo) {
      const k = Math.min(1, 1600 / Math.max(photo.width, photo.height));
      if (k < 1) this.small = scaled(photo, photo.width * k, photo.height * k);
    }
    this.deg = 0;
  }

  /** 换了倾斜角度，标记线跟着照片转。 */
  rotate(deg: number): void {
    if (!this.photo) return;
    const { width: w, height: h } = this.photo;
    const go = (p: Pt) => turn(unturn(p, w, h, this.deg), w, h, deg);
    const m = this.marks;
    const [a, b] = [go({ x: m.mid, y: m.crown }), go({ x: m.mid, y: m.chin })];
    const c = m.eyes === undefined ? undefined : go({ x: m.mid, y: m.eyes });
    const mid = go({ x: this.frame.x + this.frame.w / 2, y: this.frame.y + this.frame.h / 2 });
    this.marks = { crown: a.y, chin: b.y, mid: (a.x + b.x) / 2, eyes: c?.y };
    this.frame = { ...this.frame, x: mid.x - this.frame.w / 2, y: mid.y - this.frame.h / 2 };
    this.deg = deg;
    this.draw();
  }

  /** 照片往这个方向移动，也就是框往反方向移动。 */
  private move(dx: number, dy: number): void {
    this.frame = { ...this.frame, x: this.frame.x - dx, y: this.frame.y - dy };
    this.draw();
    this.onFrame();
  }

  /** 以框中心为准放大照片。k 大于 1 时头变大。 */
  zoomBy(k: number): void {
    const f = this.frame;
    const limit = this.photo ? Math.max(this.photo.width, this.photo.height) * 3 : 1e9;
    const w = Math.min(limit, Math.max(40, f.w / k));
    const h = (f.h * w) / f.w;
    // 以脸为中心缩放，头不会跑出去
    const cy = this.marks.eyes ?? (this.marks.crown + this.marks.chin) / 2;
    const t = Math.min(1, Math.max(0, (cy - f.y) / f.h));
    this.frame = { x: f.x + (f.w - w) / 2, y: f.y + (f.h - h) * t, w, h };
    this.draw();
    this.onFrame();
  }

  private put(name: LineName, v: number): void {
    const m = { ...this.marks };
    const min = 8 / this.view.k;
    if (name === 'crown') m.crown = Math.min(v, m.chin - min);
    else if (name === 'chin') m.chin = Math.max(v, m.crown + min);
    else m.mid = v;
    this.marks = m;
    this.draw();
    this.onMarks();
  }

  private grab(e: PointerEvent, name: LineName): void {
    if (e.button !== 0 || this.mode !== 'head') return;
    e.preventDefault();
    const el = this.handles[name];
    el.focus({ preventScroll: true });
    el.setPointerCapture(e.pointerId);
    const box = this.host.getBoundingClientRect();
    const from = name === 'mid' ? e.clientX : e.clientY;
    const start = this.marks[name];
    const at = (ev: PointerEvent) => ({ x: ev.clientX - box.left, y: ev.clientY - box.top });
    this.held = { line: name, at: at(e) };
    this.draw();
    const moveTo = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      this.held = { line: name, at: at(ev) };
      this.put(name, start + ((name === 'mid' ? ev.clientX : ev.clientY) - from) / this.view.k);
    };
    const end = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      this.held = null;
      this.loupe.hidden = true;
      el.removeEventListener('pointermove', moveTo);
      el.removeEventListener('pointerup', end);
      el.removeEventListener('pointercancel', end);
    };
    el.addEventListener('pointermove', moveTo);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }

  private press(e: PointerEvent): void {
    if (this.mode !== 'frame' || e.button !== 0) return;
    e.preventDefault();
    const el = this.canvas;
    el.focus({ preventScroll: true });
    el.setPointerCapture(e.pointerId);
    this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.touches.size > 1) return;
    const spread = () => { const [a, b] = [...this.touches.values()]; return b ? Math.hypot(a.x - b.x, a.y - b.y) : 0; };
    const moveTo = (ev: PointerEvent) => {
      const old = this.touches.get(ev.pointerId);
      if (!old) return;
      const before = spread();
      this.touches.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      const n = this.touches.size;
      this.move((ev.clientX - old.x) / this.view.k / n, (ev.clientY - old.y) / this.view.k / n);
      if (before > 0) this.zoomBy(spread() / before);
    };
    const end = (ev: PointerEvent) => {
      this.touches.delete(ev.pointerId);
      if (this.touches.size) return;
      el.removeEventListener('pointermove', moveTo);
      el.removeEventListener('pointerup', end);
      el.removeEventListener('pointercancel', end);
    };
    el.addEventListener('pointermove', moveTo);
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }

  /** 把照片画到 ctx：转正后的坐标 (x, y) 落在画面原点，每像素放大 k 倍。 */
  private paint(ctx: CanvasRenderingContext2D, x: number, y: number, k: number): void {
    const { photo, small } = this;
    if (!photo || !small) return;
    ctx.save();
    ctx.scale(k, k);
    ctx.translate(-x, -y);
    ctx.rotate((this.deg * Math.PI) / 180);
    ctx.drawImage(small, -photo.width / 2, -photo.height / 2, photo.width, photo.height);
    ctx.restore();
  }

  draw(): void {
    const { host, canvas, photo, marks: m, frame: f } = this;
    const [W, H] = [host.clientWidth, host.clientHeight];
    if (!photo || !W || !H) return;
    const dpr = Math.min(3, devicePixelRatio || 1);
    const [cw, ch] = [Math.round(W * dpr), Math.round(H * dpr)];
    if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
    const ctx = ctx2d(canvas);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (this.mode === 'head') {
      // 拖线时画面不动：范围按照片定，不跟着线走
      const k = Math.min((W - 24) / photo.width, (H - 24) / photo.height);
      this.view = { x: -W / 2 / k, y: -H / 2 / k, k };
      this.paint(ctx, this.view.x, this.view.y, k);
    } else {
      const k = Math.min((W - 36) / f.w, (H - 36) / f.h);
      this.view = { x: f.x + f.w / 2 - W / 2 / k, y: f.y + f.h / 2 - H / 2 / k, k };
      this.paint(ctx, this.view.x, this.view.y, k);
      const box = { x: (W - f.w * k) / 2, y: (H - f.h * k) / 2, w: f.w * k, h: f.h * k };
      ctx.fillStyle = 'rgb(0 0 0 / .55)';
      ctx.beginPath();
      ctx.rect(0, 0, W, H);
      ctx.rect(box.x, box.y, box.w, box.h);
      ctx.fill('evenodd');
      const line = (y: number, color: string) => {
        ctx.fillStyle = 'rgb(0 0 0 / .45)';
        ctx.fillRect(box.x, y - 1.5, box.w, 3);
        ctx.fillStyle = color;
        ctx.fillRect(box.x, y - 0.75, box.w, 1.5);
      };
      const sy = (v: number) => (v - this.view.y) * k;
      const color = this.good ? '#34d399' : '#fbbf24';
      if (this.band) {
        // 从头顶往下量，下巴落在这一段里，头的大小就合格
        const [a, b] = this.band.map((v) => Math.min(box.y + box.h, sy(m.crown) + v * box.h));
        ctx.fillStyle = this.good ? 'rgb(52 211 153 / .28)' : 'rgb(251 191 36 / .32)';
        ctx.fillRect(box.x, a, box.w, b - a);
      }
      ctx.save();
      ctx.beginPath();
      ctx.rect(box.x, box.y, box.w, box.h);
      ctx.clip();
      line(sy(m.crown), color);
      line(sy(m.chin), color);
      ctx.setLineDash([5, 5]);
      ctx.strokeStyle = 'rgb(255 255 255 / .8)';
      ctx.beginPath();
      ctx.moveTo(W / 2, box.y);
      ctx.lineTo(W / 2, box.y + box.h);
      ctx.stroke();
      ctx.restore();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.strokeRect(box.x, box.y, box.w, box.h);
    }
    const { x, y, k } = this.view;
    for (const name of LINES) {
      const b = this.handles[name];
      b.hidden = this.mode !== 'head';
      if (name === 'mid') b.style.left = `${Math.min(W - 8, Math.max(8, (m.mid - x) * k))}px`;
      else b.style.top = `${Math.min(H - 6, Math.max(6, (m[name] - y) * k))}px`;
    }
    this.magnify(W, H);
  }

  private magnify(W: number, H: number): void {
    const { held, loupe, marks: m, view } = this;
    if (!held) { loupe.hidden = true; return; }
    const dpr = Math.min(3, devicePixelRatio || 1);
    loupe.width = loupe.height = Math.round(LOUPE * dpr);
    const upright = held.line === 'mid';
    const k = loupeScale(view.k);
    const c = upright ? { x: m.mid, y: held.at.y / view.k + view.y } : { x: m.mid, y: m[held.line] };
    const ctx = ctx2d(loupe);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.paint(ctx, c.x - LOUPE / 2 / k, c.y - LOUPE / 2 / k, k);
    for (const [color, t] of [['#fff', 3], ['#0f766e', 1.5]] as const) {
      ctx.fillStyle = color;
      if (upright) ctx.fillRect((LOUPE - t) / 2, 0, t, LOUPE); else ctx.fillRect(0, (LOUPE - t) / 2, LOUPE, t);
    }
    const at = loupeAt(held.at, W, H);
    Object.assign(loupe.style, { left: `${at.x - LOUPE / 2}px`, top: `${at.y - LOUPE / 2}px` });
    loupe.hidden = false;
  }

  /** 从原图裁出成品。只有裁剪、缩放和转正，不动颜色和内容。 */
  render(w: number, h: number, f: Rect = this.frame): HTMLCanvasElement {
    const { photo } = this;
    if (!photo) throw new Error('no photo');
    // 先按原图清晰度裁下来，再逐级缩小，边缘不会有锯齿
    const k = Math.max(1, w / f.w);
    const part = makeCanvas(f.w * k, f.h * k);
    const ctx = ctx2d(part);
    ctx.scale(part.width / f.w, part.height / f.h);
    ctx.translate(-f.x, -f.y);
    ctx.rotate((this.deg * Math.PI) / 180);
    ctx.drawImage(photo, -photo.width / 2, -photo.height / 2);
    if (part.width === w && part.height === h) return part;
    const out = scaled(part, w, h);
    freeCanvas(part);
    return out;
  }
}
