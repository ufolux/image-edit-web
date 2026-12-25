import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { START_FRAME, frameBox, frameRadius } from '../src/core/frame';
import {
  IDENTITY, apply, applyOp, boundsAfter, crop, depth, invert, isConvex, localAffine, mul, perspective, quadSize, rotate90, scaleOf, startGeo, type Hom, type Quad,
} from '../src/core/geometry';
import { warpRows } from '../src/core/warp';
import { STICKERS, stickerSvg } from '../src/editor/stickers';

const near = (p: { x: number; y: number }, x: number, y: number) => {
  expect(p.x).toBeCloseTo(x, 6);
  expect(p.y).toBeCloseTo(y, 6);
};
const quad: Quad = [{ x: 100, y: 50 }, { x: 700, y: 90 }, { x: 760, y: 480 }, { x: 40, y: 420 }];

describe('透视', () => {
  it('四个角正好落在新画面的四角', () => {
    const op = perspective(quad, 600, 400);
    near(apply(op.m, quad[0]), 0, 0);
    near(apply(op.m, quad[1]), 600, 0);
    near(apply(op.m, quad[2]), 600, 400);
    near(apply(op.m, quad[3]), 0, 400);
    expect(depth(op.m, { x: 400, y: 250 })).toBeGreaterThan(0);
  });
  it('长方形的四角等于普通裁剪', () => {
    const op = perspective([{ x: 10, y: 20 }, { x: 110, y: 20 }, { x: 110, y: 70 }, { x: 10, y: 70 }], 100, 50);
    const c = crop({ x: 10, y: 20, w: 100, h: 50 });
    for (const p of [{ x: 33, y: 44 }, { x: 100, y: 21 }]) { const q = apply(c.m, p); near(apply(op.m, p), q.x, q.y); }
  });
  it('能和旋转、裁剪连着做，逆变换能回到原处', () => {
    let g = applyOp(startGeo(800, 500), perspective(quad, 600, 400));
    g = applyOp(g, rotate90(g.w, g.h, 1));
    g = applyOp(g, crop({ x: 10, y: 20, w: 300, h: 300 }));
    expect(g.m).toHaveLength(9);
    // 原左上角 → 拉正后 (0,0) → 右转后 (400,0) → 裁剪后 (390,-20)
    near(apply(g.m, quad[0]), 390, -20);
    const p = { x: 400, y: 300 };
    near(apply(invert(g.m), apply(g.m, p)), p.x, p.y);
    near(apply(mul(IDENTITY, g.m), p), apply(g.m, p).x, apply(g.m, p).y);
  });
  it('局部近似和真实的透视相切', () => {
    const { m } = perspective(quad, 600, 400);
    const p = { x: 400, y: 260 };
    const a = localAffine(m, p);
    near(apply(a, p), apply(m, p).x, apply(m, p).y);
    const q = { x: 400.01, y: 260.01 };
    expect(Math.hypot(apply(a, q).x - apply(m, q).x, apply(a, q).y - apply(m, q).y)).toBeLessThan(1e-6);
    expect(scaleOf(m, p)).toBeGreaterThan(0.5);
  });
  it('翻折或压扁的四边形不接受', () => {
    expect(isConvex(quad)).toBe(true);
    expect(isConvex([quad[1], quad[0], quad[2], quad[3]])).toBe(false);
    expect(isConvex([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 40, y: 40 }, { x: 0, y: 100 }])).toBe(false);
    expect(isConvex([{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 50, y: 50 }, { x: 0, y: 100 }])).toBe(false);
  });
  it('输出大小取较长的边，指定比例时按横竖自动摆', () => {
    const r: Quad = [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 200 }, { x: 0, y: 200 }];
    expect(quadSize(r, null)).toEqual({ w: 400, h: 200 });
    const a4 = quadSize(r, Math.SQRT2);
    expect(a4.w / a4.h).toBeCloseTo(Math.SQRT2, 1);
    const tall = quadSize([r[0], { x: 200, y: 0 }, { x: 200, y: 400 }, { x: 0, y: 400 }], Math.SQRT2);
    expect(tall.h).toBeGreaterThan(tall.w);
    const small = quadSize(r, null, 20_000);
    expect(small.w * small.h).toBeLessThanOrEqual(20_000);
  });
  it('打码框拉正后仍盖住原来的内容', () => {
    const { m } = perspective(quad, 600, 400);
    const box = [{ x: 300, y: 200 }, { x: 420, y: 200 }, { x: 420, y: 260 }, { x: 300, y: 260 }];
    const r = boundsAfter(m, box, 600, 400)!;
    for (let x = 300; x <= 420; x += 20) {
      for (let y = 200; y <= 260; y += 10) {
        const p = apply(m, { x, y });
        expect(p.x).toBeGreaterThanOrEqual(r.x - 1e-6);
        expect(p.x).toBeLessThanOrEqual(r.x + r.w + 1e-6);
        expect(p.y).toBeGreaterThanOrEqual(r.y - 1e-6);
        expect(p.y).toBeLessThanOrEqual(r.y + r.h + 1e-6);
      }
    }
  });
  it('框有一部分在地平线外时，看得见的部分仍然盖住', () => {
    // 上窄下宽得很厉害，地平线就在画面上方不远
    const steep: Quad = [{ x: 380, y: 200 }, { x: 420, y: 200 }, { x: 800, y: 500 }, { x: 0, y: 500 }];
    const { m } = perspective(steep, 400, 400);
    expect(depth(m, { x: 400, y: 0 })).toBeLessThan(0);
    const r = boundsAfter(m, [{ x: 300, y: 0 }, { x: 500, y: 0 }, { x: 500, y: 300 }, { x: 300, y: 300 }], 400, 400)!;
    for (const p of [{ x: 400, y: 201 }, { x: 330, y: 299 }, { x: 470, y: 299 }]) {
      const q = apply(m, p);
      expect(q.x >= r.x - 1e-6 && q.x <= r.x + r.w + 1e-6 && q.y >= r.y - 1e-6 && q.y <= r.y + r.h + 1e-6).toBe(true);
    }
    expect(boundsAfter(m, [{ x: 0, y: 0 }, { x: 9, y: 0 }, { x: 9, y: 9 }], 400, 400)).toBeNull();
  });
  it('逐像素取样：原样搬运时一个像素都不变，透明像素不发黑', () => {
    const src = { width: 3, height: 2, data: Uint8ClampedArray.from({ length: 24 }, (_, i) => (i % 4 === 3 ? 255 : i * 9)) };
    const out = new Uint8ClampedArray(24);
    warpRows(src, [1, 0, 0, 1, 0, 0, 0, 0, 1] as Hom, 3, 0, 2, out);
    expect([...out]).toEqual([...src.data]);
    const half = { width: 2, height: 1, data: Uint8ClampedArray.from([200, 100, 50, 255, 0, 0, 0, 0]) };
    const mid = new Uint8ClampedArray(4);
    warpRows(half, [1, 0, 0, 1, 0.5, 0, 0, 0, 1] as Hom, 1, 0, 1, mid);
    expect([...mid]).toEqual([200, 100, 50, 128]);
  });
});

describe('截图美化', () => {
  it('四边留白一样宽，都是整数', () => {
    expect(frameBox(1000, 500, { ...START_FRAME, pad: 80 })).toEqual({ x: -80, y: -80, w: 1160, h: 660 });
    expect(frameBox(1000, 500, null)).toEqual({ x: 0, y: 0, w: 1000, h: 500 });
  });
  it('指定比例时只加宽背景，不裁图片', () => {
    const b = frameBox(1000, 500, { ...START_FRAME, pad: 50, ratio: 1 });
    expect([b.w, b.h]).toEqual([1100, 1100]);
    expect(b.y).toBe(-300);
    const wide = frameBox(500, 1000, { ...START_FRAME, pad: 0, ratio: 16 / 9 });
    expect(wide.h).toBe(1000);
    expect(wide.w).toBe(1778);
  });
  it('圆角不超过短边一半', () => expect(frameRadius(1000, 20, { ...START_FRAME, radius: 80 })).toBe(10));
});

it('每个贴纸都有图，许可文件也在', () => {
  expect(STICKERS.length).toBe(40);
  expect(new Set(STICKERS.map(([n]) => n)).size).toBe(40);
  for (const [name] of STICKERS) expect(stickerSvg(name), name).toMatch(/^<svg width="32" height="32"/);
  expect(existsSync(new URL('../src/editor/stickers/LICENSE', import.meta.url))).toBe(true);
});
