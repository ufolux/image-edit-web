import { describe, expect, it } from 'vitest';
import { START_LOOK, bestLong, clampView, collageSize, layouts, minZoom, placeImage, planCollage, planLook, setShare } from '../src/core/collage';

const area = (r: { w: number; h: number }) => r.w * r.h;

describe('拼图布局', () => {
  it('每种张数都有多个布局，格子数对得上，铺满整张且不重叠', () => {
    for (let n = 2; n <= 24; n++) {
      const all = layouts(n);
      expect(all.length, `${n} 张`).toBeGreaterThanOrEqual(4);
      const seen = new Set<string>();
      for (const tree of all) {
        const { cells, bars } = planCollage(tree, 1000, 800, 0, 0);
        expect(cells).toHaveLength(n);
        expect(bars).toHaveLength(n - 1);
        expect(cells.reduce((s, c) => s + area(c), 0)).toBeCloseTo(800_000, 3);
        for (const c of cells) {
          expect(Math.min(c.x, c.y)).toBeGreaterThanOrEqual(-1e-6);
          expect(c.x + c.w).toBeLessThanOrEqual(1000.001);
          expect(c.y + c.h).toBeLessThanOrEqual(800.001);
        }
        for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
          const [a, b] = [cells[i], cells[j]];
          const over = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0.01 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0.01;
          expect(over).toBe(false);
        }
        seen.add(JSON.stringify(cells.map((c) => [c.x, c.y, c.w, c.h].map(Math.round))));
      }
      expect(seen.size, `${n} 张有重复布局`).toBe(all.length);
    }
  });

  it('间距和留白', () => {
    const { cells, bars } = planCollage(layouts(2)[0], 1000, 500, 20, 40);
    expect(cells).toEqual([{ x: 40, y: 40, w: 450, h: 420 }, { x: 510, y: 40, w: 450, h: 420 }]);
    expect(bars[0]).toMatchObject({ dir: 'row', pair: 900, share: 0.5, rect: { x: 500, y: 40, w: 0, h: 420 } });
  });

  it('拖分隔线只影响相邻两块，不会压没', () => {
    const tree = layouts(3).find((t) => t.dir === 'row' && t.kids!.length === 3)!;
    const w = (t: typeof tree) => planCollage(t, 900, 300, 0, 0).cells.map((c) => Math.round(c.w));
    expect(w(tree)).toEqual([300, 300, 300]);
    expect(w(setShare(tree, [], 0, 0.75))).toEqual([450, 150, 300]);
    expect(w(setShare(tree, [], 1, 0))).toEqual([300, 72, 528]);
    // 里层的分隔线
    const nested = setShare(layouts(3)[0], [1], 0, 0.25);
    expect(planCollage(nested, 1000, 1000, 0, 0).cells.map((c) => Math.round(c.h))).toEqual([1000, 250, 750]);
  });
});

describe('格子里的图片', () => {
  const cell = { x: 100, y: 50, w: 200, h: 200 };
  it('默认填满并居中', () => {
    expect(placeImage(cell, 800, 400, { z: 1, x: 0.5, y: 0.5 })).toEqual({ x: 0, y: 50, w: 400, h: 200 });
  });
  it('移动不会露出空白，缩到最小能看到整张', () => {
    expect(clampView(cell, 800, 400, { z: 1, x: 0, y: 0 })).toEqual({ z: 1, x: 0.25, y: 0.5 });
    expect(minZoom(cell, 800, 400)).toBe(0.5);
    expect(placeImage(cell, 800, 400, { z: 0, x: 0.1, y: 0.9 })).toEqual({ x: 100, y: 100, w: 200, h: 100 });
    expect(clampView(cell, 800, 400, { z: 99, x: 0.5, y: 0.5 }).z).toBe(4);
  });
});

describe('成品大小', () => {
  it('按比例和长边', () => {
    expect(collageSize(16 / 9, 1600)).toEqual({ w: 1600, h: 900 });
    expect(collageSize(3 / 4, 1600)).toEqual({ w: 1200, h: 1600 });
  });
  it('跟着原图清晰度走，有上下限', () => {
    const look = { ...START_LOOK, gap: 0, pad: 0 };
    const view = { z: 1, x: 0.5, y: 0.5 };
    const tree = layouts(2)[0];
    // 1000×2000 正好填满半边，成品 2000 时一个像素对一个像素
    expect(bestLong(tree, look, [{ w: 1000, h: 2000, view }, { w: 100, h: 100, view }], 4096)).toBe(2000);
    expect(bestLong(tree, look, [{ w: 100, h: 100, view }, { w: 100, h: 100, view }], 4096)).toBe(1200);
    expect(bestLong(tree, look, [{ w: 9000, h: 9000, view }, { w: 100, h: 100, view }], 4096)).toBe(4096);
    const p = planLook(tree, { ...look, gap: 10, pad: 20, radius: 30 }, 2000);
    expect([p.w, p.h, p.radius, p.cells[0].x]).toEqual([2000, 2000, 60, 40]);
  });
});
