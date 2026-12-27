import { describe, expect, it } from 'vitest';
import { NO_ADJUST, PRESETS, applyEffect, applyVignette, effectOf, isIdentity } from '../src/core/adjust';
import { averageCells, blockFor, strengthOf } from '../src/core/mosaic';

const run = (px: number[], a: Partial<typeof NO_ADJUST>) => {
  const src = new Uint8ClampedArray(px);
  const out = new Uint8ClampedArray(px.length);
  applyEffect(src, out, effectOf({ ...NO_ADJUST, ...a }));
  return [...out];
};

describe('调色', () => {
  it('不调整时像素完全不变', () => {
    expect(isIdentity(effectOf(NO_ADJUST).mat)).toBe(true);
    expect(run([1, 2, 3, 4, 250, 251, 252, 253], {})).toEqual([1, 2, 3, 4, 250, 251, 252, 253]);
  });
  it('黑白滤镜和饱和度 -100 都得到灰色，透明度不变', () => {
    for (const a of [{ preset: 'mono' as const }, { saturation: -100 }]) {
      const [r, g, b, al] = run([200, 40, 90, 77], a);
      expect(r).toBe(g);
      expect(g).toBe(b);
      expect(al).toBe(77);
    }
  });
  it('方向正确：亮度变亮，对比度拉开，色温变暖', () => {
    expect(run([100, 100, 100, 255], { brightness: 50 })[0]).toBeGreaterThan(100);
    expect(run([200, 200, 200, 255], { contrast: 50 })[0]).toBeGreaterThan(200);
    expect(run([60, 60, 60, 255], { contrast: 50 })[0]).toBeLessThan(60);
    const [r, , b] = run([120, 120, 120, 255], { warmth: 60 });
    expect(r).toBeGreaterThan(b);
  });
  it('每个滤镜都不会让灰阶反转', () => {
    for (const preset of PRESETS) {
      let last = -1;
      for (let v = 0; v <= 255; v += 5) {
        const g = run([v, v, v, 255], { preset })[1];
        expect(g).toBeGreaterThanOrEqual(last);
        last = g;
      }
    }
  });
  it('滤镜强度从 0 到 100 逐渐变化，0 等于原图', () => {
    for (const preset of PRESETS.slice(1)) {
      const px = [180, 90, 60, 255];
      const at = (amount: number) => run(px, { preset, amount });
      expect(at(0)).toEqual(px);
      const far = (o: number[]) => o.reduce((s, v, i) => s + Math.abs(v - px[i]), 0);
      expect(far(at(100)), preset).toBeGreaterThan(10);
      expect(far(at(50)), preset).toBeLessThan(far(at(100)));
    }
  });
  it('暗角只压暗四周，分条处理和整张处理结果一样', () => {
    const [w, h] = [40, 30];
    const all = new Uint8ClampedArray(w * h * 4).fill(200);
    applyVignette(all, w, w, h, 0, 80);
    const px = (x: number, y: number) => all[(y * w + x) * 4];
    expect(px(20, 15)).toBe(200);
    expect(px(0, 0)).toBeLessThan(90);
    expect(px(39, 29)).toBe(px(0, 0));
    expect(all[3]).toBe(200);
    const part = new Uint8ClampedArray(w * 10 * 4).fill(200);
    applyVignette(part, w, w, h, 20, 80);
    expect([...part]).toEqual([...all.subarray(20 * w * 4)]);
  });
});

describe('打码', () => {
  it('每格是真正的平均色', () => {
    // 4×2，左右两格，格子边长 2
    const px = [0, 100, 10, 10, 200, 100, 10, 10].flatMap((v) => [v, v, v, 255]);
    const c = averageCells(new Uint8ClampedArray(px), 4, 2, 1, 2);
    expect([c.cols, c.rows]).toEqual([2, 1]);
    expect([c.data[0], c.data[4]]).toEqual([100, 10]);
  });
  it('预览缩小一半时格子数不变', () => {
    const full = averageCells(new Uint8ClampedArray(100 * 60 * 4), 100, 60, 1, 10);
    const half = averageCells(new Uint8ClampedArray(50 * 30 * 4), 50, 30, 0.5, 10);
    expect([half.cols, half.rows]).toEqual([full.cols, full.rows]);
  });
  it('透明像素不会把颜色拉黑', () => {
    const c = averageCells(new Uint8ClampedArray([200, 0, 0, 255, 0, 0, 0, 0]), 2, 1, 1, 2);
    expect([...c.data]).toEqual([200, 0, 0, 128]);
  });
  it('强度越高格子越大，并能反查', () => {
    const b = [1, 2, 3, 4, 5].map((s) => blockFor(s, 1200, 800));
    expect([...b].sort((x, y) => x - y)).toEqual(b);
    expect(b.map((v) => strengthOf(v, 1200, 800))).toEqual([1, 2, 3, 4, 5]);
  });
});
