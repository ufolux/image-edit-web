import { describe, expect, it } from 'vitest';
import { detectQuad, refineQuad } from '../src/core/detect';
import { apply, perspective, type Quad } from '../src/core/geometry';
import { applyScan, paperOf, type ScanMode } from '../src/core/scan';

type Color = readonly [number, number, number];
/** 固定的伪随机数，每次结果一样。 */
function random(seed: number): () => number {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
}

/** 画一张“桌上的纸”。paper(u, v) 给出纸上的颜色，u、v 从 0 到 1。 */
function photo(w: number, h: number, q: Quad, table: (x: number, y: number) => Color, paper: (u: number, v: number) => Color) {
  const data = new Uint8ClampedArray(w * h * 4);
  const back = perspective(q, 1, 1).m;
  const rnd = random(7);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // 每个像素取四个点，边缘有正常的过渡
      const sum = [0, 0, 0];
      for (const [dx, dy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
        const p = apply(back, { x: x + dx, y: y + dy });
        const c = p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1 ? paper(p.x, p.y) : table(x, y);
        for (let k = 0; k < 3; k++) sum[k] += c[k] / 4;
      }
      const noise = (rnd() - 0.5) * 8;
      data.set([sum[0] + noise, sum[1] + noise, sum[2] + noise, 255], (y * w + x) * 4);
    }
  }
  return { data, width: w, height: h };
}

const text = (u: number, v: number): boolean => u > 0.12 && u < 0.85 && v > 0.1 && v < 0.9 && (v * 24) % 1 < 0.35 && (u * 40) % 1 < 0.6;
const page = (u: number, v: number): Color => (text(u, v) ? [40, 40, 44] : [232, 230, 224]);
const TILTED: Quad = [{ x: 96, y: 52 }, { x: 300, y: 70 }, { x: 340, y: 350 }, { x: 52, y: 330 }];
const off = (a: Quad, b: Quad): number => Math.max(...a.map((p, i) => Math.hypot(p.x - b[i].x, p.y - b[i].y)));

describe('找文件的边', () => {
  it('木纹桌上斜放的纸，四个角都对得上', () => {
    const wood = (_x: number, y: number): Color => { const k = 12 * Math.sin(y / 3); return [130 + k, 92 + k, 60 + k]; };
    const q = detectQuad(photo(400, 400, TILTED, wood, page));
    expect(q).not.toBeNull();
    expect(off(q!, TILTED)).toBeLessThan(5);
  });
  it('浅色桌面上的白纸也能找到', () => {
    const q = detectQuad(photo(400, 400, TILTED, () => [196, 194, 190], page));
    expect(off(q!, TILTED)).toBeLessThan(5);
  });
  it('纸上印的大方框不会被当成纸边', () => {
    const boxed = (u: number, v: number): Color => {
      const edge = Math.min(Math.abs(u - 0.15), Math.abs(u - 0.85), Math.abs(v - 0.15), Math.abs(v - 0.85));
      return u > 0.14 && u < 0.86 && v > 0.14 && v < 0.86 && edge < 0.012 ? [20, 20, 20] : [232, 230, 224];
    };
    const q = detectQuad(photo(400, 400, TILTED, () => [96, 84, 70], boxed));
    expect(off(q!, TILTED)).toBeLessThan(6);
  });
  it('在大图上对准后误差不超过两个像素', () => {
    const k = 3;
    const big = TILTED.map((p) => ({ x: p.x * k, y: p.y * k })) as unknown as Quad;
    const rough = big.map((p, i) => ({ x: p.x + [4, -3, 3, -4][i], y: p.y + [-3, 4, -4, 3][i] })) as unknown as Quad;
    const fine = refineQuad(photo(1200, 1200, big, () => [110, 90, 70], page), rough, 8);
    expect(off(fine, big)).toBeLessThan(2);
  });
  it('没有文件的画面返回空', () => {
    const none: Quad = [{ x: -9, y: -9 }, { x: -8, y: -9 }, { x: -8, y: -8 }, { x: -9, y: -8 }];
    expect(detectQuad(photo(400, 300, none, () => [150, 150, 150], page))).toBeNull();
    expect(detectQuad(photo(400, 300, none, (x, y) => [60 + x / 3, 80 + y / 3, 120], page))).toBeNull();
  });
});

describe('扫描效果', () => {
  const [w, h] = [480, 640];
  /** 正对着拍的一页纸，light 给出每一处的光线 */
  const shot = (light: (x: number) => number, paper: Color = [232, 226, 210]) => {
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const k = light(x) * (text(x / w, y / h) ? 0.2 : 1);
      data.set([paper[0] * k, paper[1] * k, paper[2] * k, 255], (y * w + x) * 4);
    }
    return { data, width: w, height: h };
  };
  const scan = (img: ReturnType<typeof shot>, mode: ScanMode, strength = 50) => {
    const paper = paperOf(img);
    const data = new Uint8ClampedArray(img.data);
    applyScan(data, w, h, 0, paper, { mode, strength });
    return data;
  };
  const shadow = (x: number) => 0.45 + (0.55 * x) / w;

  it('一边亮一边暗的发黄的纸变成均匀的白，字还是黑的', () => {
    for (const mode of ['color', 'gray', 'bw'] as const) {
      const out = scan(shot(shadow), mode);
      let [paperLow, inkHigh] = [255, 0];
      for (let y = 40; y < h - 40; y++) for (let x = 40; x < w - 40; x++) {
        const v = out[(y * w + x) * 4 + 2];
        if (text(x / w, y / h)) inkHigh = Math.max(inkHigh, v); else paperLow = Math.min(paperLow, v);
      }
      expect(paperLow, mode).toBeGreaterThan(235);
      expect(inkHigh, mode).toBeLessThan(40);
    }
  });
  it('彩色模式留住章的红色，灰度和黑白没有颜色', () => {
    const img = shot(() => 0.8);
    for (let y = 300; y < 340; y++) for (let x = 200; x < 260; x++) img.data.set([170, 40, 45, 255], (y * w + x) * 4);
    const p = (320 * w + 230) * 4;
    const color = scan(img, 'color');
    expect(color[p] - color[p + 1]).toBeGreaterThan(120);
    for (const mode of ['gray', 'bw'] as const) {
      const out = scan(img, mode);
      expect(out[p]).toBe(out[p + 1]);
      expect(out[p]).toBe(out[p + 2]);
    }
  });
  it('蓝色卡片不会被漂白', () => {
    const out = scan(shot(() => 1, [40, 90, 170]), 'color');
    expect(out[2] - out[0]).toBeGreaterThan(120);
  });
  it('强度越大越干净，原图模式什么都不改', () => {
    const img = shot(shadow);
    // 一个浅灰的点，像纸背透过来的字
    const p = (600 * w + 440) * 4;
    img.data.set([190, 186, 172, 255], p);
    expect(scan(img, 'gray', 100)[p]).toBeGreaterThan(scan(img, 'gray', 10)[p]);
    expect([...scan(img, 'none').subarray(0, 400)]).toEqual([...img.data.subarray(0, 400)]);
  });
  it('分条处理和整张处理结果一样，透明度不变', () => {
    const img = shot(shadow);
    img.data[3] = 77;
    const paper = paperOf(img);
    const all = scan(img, 'color');
    const part = img.data.slice(256 * w * 4, 512 * w * 4);
    applyScan(part, w, h, 256, paper, { mode: 'color', strength: 50 });
    expect(Buffer.compare(Buffer.from(part), Buffer.from(all.subarray(256 * w * 4, 512 * w * 4)))).toBe(0);
    expect(all[3]).toBe(77);
  });
});
