import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { markCenter, outputNames, planStitch, targetSize } from '../src/core/batch';
import { expired } from '../src/io/draft';
import { decodeHeic, type HeifFactory } from '../src/io/heic-decode';

describe('批量尺寸和文件名', () => {
  it('长边只缩小不放大，百分比照算，超上限会压回来', () => {
    expect(targetSize(4000, 3000, 'long', 2000)).toEqual({ w: 2000, h: 1500 });
    expect(targetSize(800, 600, 'long', 2000)).toEqual({ w: 800, h: 600 });
    expect(targetSize(800, 600, 'percent', 50)).toEqual({ w: 400, h: 300 });
    expect(targetSize(801, 3, 'keep', 0)).toEqual({ w: 801, h: 3 });
    const big = targetSize(4000, 4000, 'percent', 200, 16_000_000);
    expect(big.w * big.h).toBeLessThanOrEqual(16_000_000);
  });
  it('重名自动编号，大小写不同也算重名', () => {
    expect(outputNames([
      { name: 'a.png', format: 'jpeg' }, { name: 'A.heic', format: 'jpeg' }, { name: 'a.webp', format: 'jpeg' }, { name: 'x/y.png', format: 'webp' },
    ])).toEqual(['a.jpg', 'A (2).jpg', 'a (3).jpg', 'x_y.webp']);
  });
});

describe('拼长图', () => {
  const sizes = [{ w: 1000, h: 500 }, { w: 500, h: 1000 }, { w: 333, h: 777 }];
  it('竖着拼：统一宽度，首尾相接没有缝', () => {
    const p = planStitch(sizes, 'v', 0);
    expect(p.w).toBe(1000);
    expect(p.rects[0]).toEqual({ x: 0, y: 0, w: 1000, h: 500 });
    for (let i = 1; i < 3; i++) expect(p.rects[i].y).toBe(p.rects[i - 1].y + p.rects[i - 1].h);
    expect(p.h).toBe(p.rects[2].y + p.rects[2].h);
    expect(p.scaled).toBe(false);
  });
  it('横着拼：统一高度', () => {
    const p = planStitch([{ w: 400, h: 200 }, { w: 100, h: 100 }], 'h', 0);
    expect([p.w, p.h]).toEqual([600, 200]);
    expect(p.rects[1]).toEqual({ x: 400, y: 0, w: 200, h: 200 });
  });
  it('间距按比例，总尺寸不超过上限', () => {
    const p = planStitch([{ w: 1000, h: 100 }, { w: 1000, h: 100 }], 'v', 50);
    expect(p.rects[1].y).toBe(150);
    const big = planStitch(Array(30).fill({ w: 1170, h: 2532 }), 'v', 10, 4096 * 4096, 8192);
    expect(big.scaled).toBe(true);
    expect(big.w * big.h).toBeLessThanOrEqual(4096 * 4096 * 1.01);
    expect(Math.max(big.w, big.h)).toBeLessThanOrEqual(8193);
  });
});

it('水印不出画面', () => {
  for (const pos of ['br', 'bl', 'tr', 'tl', 'c'] as const) {
    const p = markCenter(pos, 800, 500, 200, 40);
    expect(p.x - 100).toBeGreaterThanOrEqual(0);
    expect(p.x + 100).toBeLessThanOrEqual(800);
    expect(p.y - 20).toBeGreaterThanOrEqual(0);
    expect(p.y + 20).toBeLessThanOrEqual(500);
  }
});

it('草稿 3 天后过期', () => {
  const now = 1_800_000_000_000;
  expect(expired(now - 2 * 86_400_000, now)).toBe(false);
  expect(expired(now - 4 * 86_400_000, now)).toBe(true);
});

it('HEIC 解码出正确的颜色', async () => {
  const require = createRequire(import.meta.url);
  const factory = require('libheif-js/libheif-wasm/libheif.js') as HeifFactory;
  const wasm = readFileSync(require.resolve('libheif-js/libheif-wasm/libheif.wasm'));
  const out = await decodeHeic(factory, wasm, readFileSync(new URL('./fixtures/quad.heic', import.meta.url)));
  expect([out.width, out.height]).toEqual([320, 200]);
  const px = (x: number, y: number) => [...out.data.subarray((y * 320 + x) * 4, (y * 320 + x) * 4 + 3)];
  const near = (a: number[], b: number[]) => a.forEach((v, i) => expect(Math.abs(v - b[i])).toBeLessThan(12));
  near(px(40, 40), [255, 0, 0]);
  near(px(280, 40), [0, 255, 0]);
  near(px(40, 160), [0, 0, 255]);
  near(px(280, 160), [255, 255, 255]);
});
