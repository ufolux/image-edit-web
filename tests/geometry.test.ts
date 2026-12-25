import { describe, expect, it } from 'vitest';
import {
  apply, applyOp, centeredRect, crop, dragRect, fitWithin, flip, resize, rotate90, roundRect, startGeo, straighten, type Op,
} from '../src/core/geometry';

const near = (p: { x: number; y: number }, x: number, y: number) => {
  expect(p.x).toBeCloseTo(x, 6);
  expect(p.y).toBeCloseTo(y, 6);
};

describe('几何操作', () => {
  it('右转后左上角到右上角，尺寸互换', () => {
    const op = rotate90(400, 300, 1);
    expect([op.w, op.h]).toEqual([300, 400]);
    near(apply(op.m, { x: 0, y: 0 }), 300, 0);
    near(apply(op.m, { x: 400, y: 0 }), 300, 400);
  });
  it('左转再右转回到原样', () => {
    let g = applyOp(startGeo(400, 300), rotate90(400, 300, -1));
    g = applyOp(g, rotate90(g.w, g.h, 1));
    expect([g.w, g.h]).toEqual([400, 300]);
    near(apply(g.m, { x: 12, y: 34 }), 12, 34);
  });
  it('翻转两次回到原样', () => {
    for (const axis of ['x', 'y'] as const) {
      let g = applyOp(startGeo(50, 40), flip(50, 40, axis));
      g = applyOp(g, flip(50, 40, axis));
      near(apply(g.m, { x: 7, y: 9 }), 7, 9);
    }
  });
  it('裁剪加缩放后坐标正确', () => {
    let g = applyOp(startGeo(1000, 800), crop({ x: 100, y: 200, w: 400, h: 200 }));
    g = applyOp(g, resize(g.w, g.h, 200, 100));
    near(apply(g.m, { x: 100, y: 200 }), 0, 0);
    near(apply(g.m, { x: 500, y: 400 }), 200, 100);
  });

  it.each([-30, -7.5, -0.5, 0, 3, 15, 30])('拉直 %s 度时四角都在原图内，不露白边', (deg) => {
    for (const [W, H] of [[1600, 900], [900, 1600], [500, 500]]) {
      const op = straighten(W, H, deg);
      const [a, b, c, d, e, f] = op.m;
      const det = a * d - b * c;
      for (const [x, y] of [[0, 0], [op.w, 0], [0, op.h], [op.w, op.h]]) {
        const u = (d * (x - e) - c * (y - f)) / det;
        const v = (a * (y - f) - b * (x - e)) / det;
        expect(u).toBeGreaterThanOrEqual(-1e-6);
        expect(u).toBeLessThanOrEqual(W + 1e-6);
        expect(v).toBeGreaterThanOrEqual(-1e-6);
        expect(v).toBeLessThanOrEqual(H + 1e-6);
      }
      if (deg === 0) expect([op.w, op.h]).toEqual([W, H]);
    }
  });
  it('任意组合之后，画面里的每个角都来自原图', () => {
    const steps: ((w: number, h: number) => Op)[] = [
      (w, h) => straighten(w, h, 12), (w, h) => rotate90(w, h, 1), (w, h) => crop({ x: 10, y: 20, w: w - 40, h: h - 60 }),
      (w, h) => flip(w, h, 'x'), (w, h) => resize(w, h, 333, 222), (w, h) => straighten(w, h, -8),
    ];
    let g = startGeo(1200, 700);
    for (const s of steps) g = applyOp(g, s(g.w, g.h));
    const [a, b, c, d, e, f] = g.m;
    const det = a * d - b * c;
    for (const [x, y] of [[0, 0], [g.w, 0], [0, g.h], [g.w, g.h]]) {
      const u = (d * (x - e) - c * (y - f)) / det;
      const v = (a * (y - f) - b * (x - e)) / det;
      expect(u >= -1e-6 && u <= 1200 + 1e-6 && v >= -1e-6 && v <= 700 + 1e-6).toBe(true);
    }
  });
});

describe('裁剪框', () => {
  const start = { x: 100, y: 100, w: 200, h: 100 };
  it('自由拖动不越界', () => {
    expect(dragRect(start, 'se', 9999, 9999, 500, 400, null)).toEqual({ x: 100, y: 100, w: 400, h: 300 });
    expect(dragRect(start, 'nw', -9999, -9999, 500, 400, null)).toEqual({ x: 0, y: 0, w: 300, h: 200 });
    expect(dragRect(start, 'move', 9999, -9999, 500, 400, null)).toEqual({ x: 300, y: 0, w: 200, h: 100 });
  });
  it('反向拖过头时停在最小尺寸', () => {
    const r = dragRect(start, 'e', -9999, 0, 500, 400, null, 10);
    expect(r).toEqual({ x: 100, y: 100, w: 10, h: 100 });
  });
  it.each(['n', 's', 'e', 'w', 'nw', 'ne', 'sw', 'se'] as const)('固定比例拖 %s 时比例不变、不越界', (h) => {
    for (const [dx, dy] of [[500, 500], [-500, -500], [30, -20], [-13, 44]]) {
      const r = dragRect({ x: 100, y: 100, w: 160, h: 90 }, h, dx, dy, 500, 400, 16 / 9);
      expect(r.w / r.h).toBeCloseTo(16 / 9, 6);
      expect(r.x).toBeGreaterThanOrEqual(-1e-6);
      expect(r.y).toBeGreaterThanOrEqual(-1e-6);
      expect(r.x + r.w).toBeLessThanOrEqual(500 + 1e-6);
      expect(r.y + r.h).toBeLessThanOrEqual(400 + 1e-6);
    }
  });
  it('居中框和取整', () => {
    expect(centeredRect(400, 300, 1)).toEqual({ x: 50, y: 0, w: 300, h: 300 });
    expect(centeredRect(400, 300, null)).toEqual({ x: 0, y: 0, w: 400, h: 300 });
    expect(roundRect({ x: 399.6, y: -0.2, w: 0.3, h: 300.4 }, 400, 300)).toEqual({ x: 399, y: 0, w: 1, h: 300 });
  });
});

it('fitWithin 只缩小不放大', () => {
  expect(fitWithin(100, 50, 1e6)).toEqual({ w: 100, h: 50, k: 1 });
  const r = fitWithin(8000, 6000, 12_000_000);
  expect(r.w * r.h).toBeLessThanOrEqual(12_000_000);
  expect(r.w / r.h).toBeCloseTo(4 / 3, 2);
  expect(fitWithin(20000, 10, 1e9, 10000).w).toBe(10000);
});
