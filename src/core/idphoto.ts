/** 证件照的取景和检查（纯函数）。坐标：原图像素；“转正后”的坐标以图片中心为原点。 */
import type { Face } from './face';
import type { Head } from './head';
import type { Pt, Rect } from './geometry';

export interface Rules {
  head?: readonly [number, number];
  aim?: number;
  top?: readonly [number, number];
  bottom?: readonly [number, number];
  eyes?: readonly [number, number];
  /** 眼睛高度只是“应当”：尽量照做，放不下时先保证头部大小 */
  eyesSoft?: boolean;
  center?: number;
}

/** 头顶和下巴两条横线，加一条脸中线，都在转正后的坐标里。eyes 是两眼的高度，没找到脸时没有 */
export interface Marks { crown: number; chin: number; mid: number; eyes?: number }

/** 原图坐标 → 转正后的坐标。deg 顺时针为正，指图片要转多少度。 */
export function turn(p: Pt, w: number, h: number, deg: number): Pt {
  const t = (deg * Math.PI) / 180;
  const x = p.x - w / 2;
  const y = p.y - h / 2;
  return { x: x * Math.cos(t) - y * Math.sin(t), y: x * Math.sin(t) + y * Math.cos(t) };
}
export function unturn(p: Pt, w: number, h: number, deg: number): Pt {
  const t = (-deg * Math.PI) / 180;
  return { x: p.x * Math.cos(t) - p.y * Math.sin(t) + w / 2, y: p.x * Math.sin(t) + p.y * Math.cos(t) + h / 2 };
}

/** 裁剪框的四个角都在图片里面。 */
export function inside(r: Rect, w: number, h: number, deg: number, slack = 0.5): boolean {
  return [[r.x, r.y], [r.x + r.w, r.y], [r.x, r.y + r.h], [r.x + r.w, r.y + r.h]].every(([x, y]) => {
    const p = unturn({ x, y }, w, h, deg);
    return p.x >= -slack && p.y >= -slack && p.x <= w + slack && p.y <= h + slack;
  });
}

const within = (v: number, r: readonly [number, number] | undefined, slack = 0.003) => !r || (v >= r[0] - slack && v <= r[1] + slack);

export interface Measure { head: number; top: number; bottom: number; side: number; eyes?: number }
/** 框里头部的大小和位置，都占框高（side 占框宽，正数表示脸偏右）。 */
export function measure(r: Rect, m: Marks): Measure {
  return {
    head: (m.chin - m.crown) / r.h,
    top: (m.crown - r.y) / r.h,
    bottom: (r.y + r.h - m.chin) / r.h,
    side: (m.mid - (r.x + r.w / 2)) / r.w,
    eyes: m.eyes === undefined ? undefined : (r.y + r.h - m.eyes) / r.h,
  };
}
export const fits = (v: Measure, s: Rules, strict = false): boolean =>
  within(v.head, s.head) && within(v.top, s.top) && within(v.bottom, s.bottom) && (v.eyes === undefined || (s.eyesSoft && !strict) || within(v.eyes, s.eyes));

/** 从 mid 往两边数，先试最理想的。 */
function* spread(lo: number, hi: number, mid: number, n = 16): Generator<number> {
  const list = Array.from({ length: n + 1 }, (_, i) => lo + ((hi - lo) * i) / n);
  yield mid;
  yield* list.sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid));
}

/**
 * 按规格自动取景。先试头部居中大小和理想留白；照片边上不够时，在规格允许的范围里挪一挪。
 * 实在放不下就照理想位置放，由检查项说明哪里不够。绝不会补画背景。
 */
export function autoFrame(s: Rules, m: Marks, ratio: number, w: number, h: number, deg: number): Rect {
  const head = Math.max(1, m.chin - m.crown);
  const aim = s.aim ?? 0.7;
  const [lo, hi] = s.head ?? [aim - 0.08, aim + 0.08];
  const want = s.head ? (lo + hi) / 2 : aim;
  const at = (k: number, top: number): Rect => {
    const fh = head / k;
    return { x: m.mid - (fh * ratio) / 2, y: m.crown - fh * top, w: fh * ratio, h: fh };
  };
  const ideal = (k: number) => {
    const free = 1 - k;
    return s.top ? (s.top[0] + s.top[1]) / 2 : free * 0.36;
  };
  let first: Rect | undefined;
  for (const strict of s.eyesSoft ? [true, false] : [true]) {
    for (const k of spread(lo, hi, want)) {
      const [t0, t1] = s.top ?? [(1 - k) * 0.15, (1 - k) * 0.7];
      for (const top of spread(t0, t1, Math.min(t1, Math.max(t0, ideal(k))))) {
        const r = at(k, top);
        if (!fits(measure(r, m), s, strict)) continue;
        first ??= r;
        if (inside(r, w, h, deg)) return r;
      }
    }
  }
  return first ?? at(want, ideal(want));
}

// ---------- 检查 ----------

export type State = 'ok' | 'warn' | 'bad';
export type Bg = 'white' | 'offwhite' | 'whitegrey' | 'light' | 'grey' | 'tint';
interface Pixels { data: Uint8ClampedArray; width: number; height: number }

const median = (v: number[]) => v.sort((a, b) => a - b)[v.length >> 1] ?? 0;

/**
 * 看成品里的背景。从上面两个角往里找，颜色接近的连成一片就是背景；连着头的是头发和肩膀，
 * 头发再蓬也不会算成背景里的杂物。剩下的零散块才是杂物。
 * @param eyeLine 只看这条线以上，占高度的多少
 * @returns rgb 背景色，mess 杂物占多少，uneven 左右两边和明暗的差
 */
export function background({ data, width: w, height }: Pixels, eyeLine: number): { rgb: [number, number, number]; mess: number; uneven: number } {
  const h = Math.max(1, Math.round(height * eyeLine));
  const at = (i: number): [number, number, number] => [data[i * 4], data[i * 4 + 1], data[i * 4 + 2]];
  const diff = (a: readonly number[], b: readonly number[]) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
  const cw = Math.max(2, Math.round(w * 0.08));
  const ch = Math.max(2, Math.round(height * 0.08));
  const corners = [0, w - cw].map((x0) => {
    const px: [number, number, number][] = [];
    // 照片转正后角上会露出空白，跳过空白往下找
    for (let y = 0; y < h && px.length < cw * ch; y++) for (let x = x0; x < x0 + cw; x++) if (data[(y * w + x) * 4 + 3] > 127) px.push(at(y * w + x));
    return [0, 1, 2].map((c) => median(px.map((p) => p[c]))) as [number, number, number];
  });
  // 0 没看过，1 背景，2 连着头的，3 照片外面
  const kind = new Uint8Array(w * h);
  const flood = (seeds: number[], tag: number, ok: (i: number) => boolean) => {
    const stack = seeds.filter((i) => !kind[i] && ok(i));
    stack.forEach((i) => (kind[i] = tag));
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % w;
      for (const j of [x ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
        if (j >= 0 && j < w * h && !kind[j] && ok(j)) { kind[j] = tag; stack.push(j); }
      }
    }
  };
  for (let i = 0; i < w * h; i++) if (data[i * 4 + 3] < 128) kind[i] = 3;
  const row = Array.from({ length: w }, (_, x) => x);
  flood([...row, ...Array.from({ length: h }, (_, y) => [y * w, y * w + w - 1]).flat()], 1, (i) => Math.min(...corners.map((c) => diff(at(i), c))) < 75);
  // 头在正中间，从眼睛高度往上都算
  flood(Array.from({ length: Math.round(h * 0.3) }, (_, k) => (h - 1 - k) * w + (w >> 1)), 2, () => true);
  const back: number[] = [];
  let loose = 0;
  for (let i = 0; i < w * h; i++) { if (kind[i] === 1) back.push(i); else if (!kind[i]) loose++; }
  const rgb = [0, 1, 2].map((c) => median(back.map((i) => data[i * 4 + c]))) as [number, number, number];
  const light = back.map((i) => (data[i * 4] + data[i * 4 + 1] + data[i * 4 + 2]) / 3).sort((a, b) => a - b);
  const spread = back.length ? light[Math.floor(light.length * 0.95)] - light[Math.floor(light.length * 0.05)] : 0;
  const sides = Math.abs(corners[0].reduce((a, b) => a + b) - corners[1].reduce((a, b) => a + b)) / 3;
  return { rgb: back.length ? rgb : corners[0], mess: loose / (back.length + loose || 1), uneven: Math.max(sides, spread) };
}

/**
 * 头发蓬到照片的上角了：角上的颜色和外面的背景不同，却和头顶附近的头发一样。
 * @param wall 照片更靠外的地方量到的背景色
 */
export function hairFills({ data, width: w, height: h }: Pixels, crown: number, wall: readonly number[]): boolean {
  const n = Math.max(2, Math.round(w * 0.08));
  const near = (a: readonly number[], b: readonly number[], d: number) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) < d;
  const patch = (x0: number, y0: number) => {
    const px: number[][] = [];
    for (let y = y0; y < Math.min(h, y0 + n); y++) for (let x = x0; x < x0 + n; x++) { const i = (y * w + x) * 4; px.push([data[i], data[i + 1], data[i + 2]]); }
    return px;
  };
  const mid = (w - n) >> 1;
  const hair = [0, crown * 0.5, crown + 0.02]
    .map((v) => patch(mid, Math.max(0, Math.min(h - n, Math.round(h * v)))))
    .map((px) => [0, 1, 2].map((c) => median(px.map((p) => p[c]))))
    .filter((c) => !near(c, wall, 75));
  return [0, w - n].some((x) => {
    const px = patch(x, 0);
    return px.filter((p) => hair.some((c) => near(p, c, 45))).length > px.length * 0.2;
  });
}

/** 背景颜色合不合要求。只提醒，不下定论：屏幕、拍摄光线都会影响。 */
export function bgColor(rgb: readonly number[], want: Bg): State {
  const low = Math.min(...rgb);
  const high = Math.max(...rgb);
  const tint = high - low;
  if (want === 'white') return low >= 222 ? 'ok' : low >= 190 && tint < 30 ? 'warn' : 'bad';
  if (want === 'offwhite') return low >= 205 ? 'ok' : low >= 180 && tint < 40 ? 'warn' : 'bad';
  if (want === 'whitegrey') return low >= 180 && tint < 24 ? 'ok' : low >= 150 && tint < 40 ? 'warn' : 'bad';
  if (want === 'light') return low >= 165 ? 'ok' : high >= 150 ? 'warn' : 'bad';
  const dark = low < 165 ? (high >= 150 ? 'warn' : 'bad') : 'ok';
  return low > 244 ? 'warn' : dark;
}

/**
 * 左右脸的亮度差几倍。比的是同一个人的两边脸，深浅肤色用同一个标准。
 * 坐标是这张图里的五个点。
 */
export function lightRatio({ data, width, height }: Pixels, pts: Face['pts']): number {
  const [el, er, nose, ml, mr] = pts;
  const gap = Math.hypot(er.x - el.x, er.y - el.y);
  const patch = (eye: Pt, lip: Pt) => {
    // 眼角和嘴角之间、离鼻子稍远的脸颊
    const c = { x: (eye.x + lip.x) / 2 + ((eye.x + lip.x) / 2 - nose.x) * 0.25, y: (eye.y + lip.y) / 2 };
    const r = Math.max(2, gap * 0.14);
    const v: number[] = [];
    for (let y = Math.round(c.y - r); y <= c.y + r; y++) {
      for (let x = Math.round(c.x - r); x <= c.x + r; x++) {
        if (x < 0 || y < 0 || x >= width || y >= height) continue;
        const i = (y * width + x) * 4;
        v.push(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
      }
    }
    return median(v) + 8;
  };
  const [a, b] = [patch(el, ml), patch(er, mr)];
  return Math.max(a, b) / Math.min(a, b);
}

/** 找到的脸在图里的标记线。hair 为真时“头顶”按头发最高处算。 */
export function marksFrom(h: Head, w: number, ht: number, deg: number, hair = false): Marks {
  const [crown, chin, eyes] = [hair ? h.hair : h.crown, h.chin, h.eyes].map((p) => turn(p, w, ht, deg));
  return { crown: crown.y, chin: chin.y, mid: (eyes.x + chin.x) / 2, eyes: eyes.y };
}

/** 没找到脸时先放在画面中间，等用户拖。 */
export const guessMarks = (w: number, h: number): Marks => ({ crown: -h * 0.3, chin: h * 0.12 - Math.max(0, h - w * 1.3) * 0.1, mid: 0 });

// ---------- 冲印排版 ----------

export interface Sheet { cols: number; rows: number; w: number; h: number; spots: { x: number; y: number }[] }
/**
 * 把同一张照片排满一张相纸。单位毫米。相纸横竖都试，取放得多的。
 * 四周留 4 毫米，照片之间留 2 毫米，裁起来不会切到旁边那张。
 */
export function sheet(pw: number, ph: number, photoW: number, photoH: number, margin = 4, gap = 2): Sheet {
  const plan = (w: number, h: number): Sheet => {
    const cols = Math.max(0, Math.floor((w - margin * 2 + gap) / (photoW + gap)));
    const rows = Math.max(0, Math.floor((h - margin * 2 + gap) / (photoH + gap)));
    const x0 = (w - cols * photoW - (cols - 1) * gap) / 2;
    const y0 = (h - rows * photoH - (rows - 1) * gap) / 2;
    const spots = Array.from({ length: cols * rows }, (_, i) => ({ x: x0 + (i % cols) * (photoW + gap), y: y0 + Math.floor(i / cols) * (photoH + gap) }));
    return { cols, rows, w, h, spots };
  };
  const [a, b] = [plan(pw, ph), plan(ph, pw)];
  return b.spots.length > a.spots.length ? b : a;
}

/** 把每英寸像素数写进 JPG 文件头，打印店和 Word 才知道它实际多大。 */
export function withDpi(jpeg: Uint8Array, dpi: number): Uint8Array<ArrayBuffer> {
  const app0 = new Uint8Array([0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 1, dpi >> 8, dpi & 255, dpi >> 8, dpi & 255, 0, 0]);
  const has = jpeg[2] === 0xff && jpeg[3] === 0xe0;
  const rest = jpeg.subarray(has ? 4 + ((jpeg[4] << 8) | jpeg[5]) : 2);
  const out = new Uint8Array(2 + app0.length + rest.length);
  out.set([0xff, 0xd8]);
  out.set(app0, 2);
  out.set(rest, 2 + app0.length);
  return out;
}

/**
 * 找一个让文件大小落进范围的 JPG 质量，尽量取高的。
 * 怎么都进不去时返回最接近的一个。
 */
export async function squeeze(make: (q: number) => Promise<Blob>, min: number | null, max: number | null, start = 94): Promise<{ blob: Blob; ok: boolean }> {
  const ok = (b: Blob) => (min === null || b.size >= min * 1024) && (max === null || b.size <= max * 1024);
  let best = await make(start);
  if (ok(best)) return { blob: best, ok: true };
  // 太小就往上试，太大就往下找
  let [lo, hi] = max !== null && best.size > max * 1024 ? [20, start] : [start, 100];
  const down = lo === 20;
  for (let i = 0; i < 7 && hi - lo > 1; i++) {
    const q = Math.round((lo + hi) / 2);
    const b = await make(q);
    if (down ? b.size <= max! * 1024 : b.size < min! * 1024) { lo = q; if (down) best = b; } else { hi = q; if (!down) best = b; }
  }
  if (!ok(best)) {
    const last = await make(down ? 20 : 100);
    if (ok(last) || (down ? last.size < best.size : last.size > best.size)) best = last;
  }
  return { blob: best, ok: ok(best) };
}
