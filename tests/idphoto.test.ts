import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { YuNet, findFaces, fromHalf } from '../src/core/face';
import { measureHead } from '../src/core/head';
import { autoFrame, background, bgColor, fits, hairFills, inside, lightRatio, measure, sheet, squeeze, turn, unturn, withDpi, type Marks } from '../src/core/idphoto';
import { READ, REGIONS, SPECS, dpiOf, outputSize, ratioOf } from '../src/idphoto/specs';
import zh from '../src/i18n/locales/zh-CN';

const made = SPECS.filter((s) => s.mode === 'make');

describe('证件照规格', () => {
  it('每条都有官方来源、不重名，文字都能找到', () => {
    expect(new Set(SPECS.map((s) => s.id)).size).toBe(SPECS.length);
    expect(READ).toMatch(/^\d{4}-\d\d-\d\d$/);
    for (const s of SPECS) {
      expect(s.src.length, s.id).toBeGreaterThan(0);
      for (const u of s.src) expect(/^https?:\/\//.test(u), s.id).toBe(true);
      expect(REGIONS.includes(s.region), s.id).toBe(true);
      for (const k of [`id.doc.${s.doc}`, ...(s.bg ? [`id.bg.${s.bg}`] : []), ...(s.notes ?? [])]) expect(k in zh, k).toBe(true);
    }
    for (const r of REGIONS) expect(SPECS.some((s) => s.region === r), r).toBe(true);
  });
  it('尺寸和范围说得通', () => {
    for (const s of made) {
      expect(!!(s.px || s.mm), s.id).toBe(true);
      for (const r of [s.head, s.top, s.bottom, s.eyes]) if (r) expect(r[0] > 0 && r[0] < r[1] && r[1] <= 1, s.id).toBe(true);
      // 同时有毫米和像素时，两边的比例要一致，印出来才不会变形
      if (s.px && s.mm) expect(Math.abs(s.px[0] / s.px[1] - s.mm[0] / s.mm[1]), s.id).toBeLessThan(0.002);
      if (s.px && s.pxMax) expect(Math.abs(s.px[0] / s.px[1] - s.pxMax[0] / s.pxMax[1]), s.id).toBeLessThan(0.002);
      if (s.kb?.[0] && s.kb[1]) expect(s.kb[0], s.id).toBeLessThan(s.kb[1]);
    }
  });
  it('成品像素落在官方范围里', () => {
    for (const s of made) {
      for (const w of [100, 700, 1500, 9000]) {
        const o = outputSize(s, w);
        if (s.px) { expect(o.w, s.id).toBeGreaterThanOrEqual(s.px[0]); expect(o.h, s.id).toBeGreaterThanOrEqual(s.px[1]); }
        const max = s.pxMax ?? s.px;
        if (max) { expect(o.w, s.id).toBeLessThanOrEqual(max[0]); expect(o.h, s.id).toBeLessThanOrEqual(max[1]); }
        expect(Math.abs(o.w / o.h - ratioOf(s)), s.id).toBeLessThan(0.004);
      }
    }
    const us = SPECS.find((s) => s.id === 'us-passport-paper')!;
    expect(outputSize(us, 0)).toEqual({ w: 600, h: 600 });
    expect(dpiOf(us, 600)).toBe(300);
    expect(dpiOf(SPECS.find((s) => s.id === 'cn-id')!, 358)).toBe(350);
  });
});

describe('自动取景', () => {
  // 1200×1600 的照片，头高 660，周围留得很宽
  const marks: Marks = { crown: -405, chin: 255, mid: 10, eyes: -65 };
  it('每种规格都放得进官方范围，而且不露出照片外面', () => {
    for (const s of made) {
      const r = autoFrame(s, marks, ratioOf(s), 1200, 1600, 0);
      expect(fits(measure(r, marks), s), s.id).toBe(true);
      expect(inside(r, 1200, 1600, 0), s.id).toBe(true);
      expect(Math.abs(measure(r, marks).side), s.id).toBeLessThan(0.001);
      expect(Math.abs(r.w / r.h - ratioOf(s)), s.id).toBeLessThan(1e-6);
    }
  });
  it('头顶上方不够时挪一挪，实在不够就如实露出来', () => {
    const jp = SPECS.find((s) => s.id === 'jp-passport')!;
    // 头顶离照片上边只有 40 像素，规格允许少留一点
    const tight: Marks = { crown: -760, chin: -100, mid: 0 };
    const r = autoFrame(jp, tight, ratioOf(jp), 1200, 1600, 0);
    expect(inside(r, 1200, 1600, 0)).toBe(true);
    expect(fits(measure(r, tight), jp)).toBe(true);
    // 脸贴着左边，怎么放都不够
    const edge: Marks = { crown: -400, chin: 260, mid: -560 };
    expect(inside(autoFrame(jp, edge, ratioOf(jp), 1200, 1600, 0), 1200, 1600, 0)).toBe(false);
  });
  it('眼睛高度只是建议时，先保证头部大小和不露空白', () => {
    const us = SPECS.find((s) => s.id === 'us-visa-online')!;
    const usual: Marks = { crown: -300, chin: 200, mid: 0, eyes: -20 };
    expect(fits(measure(autoFrame(us, usual, 1, 1200, 1600, 0), usual), us, true)).toBe(true);
    // 头发很高、两边又不宽：眼睛只能低一些，照样裁得出来
    const tall: Marks = { crown: -560, chin: 230, mid: 0, eyes: -65 };
    const r = autoFrame(us, tall, 1, 1200, 1600, 0);
    expect(inside(r, 1200, 1600, 0)).toBe(true);
    expect(fits(measure(r, tall), us)).toBe(true);
    expect(fits(measure(r, tall), us, true)).toBe(false);
  });
  it('转正和转回来是一对', () => {
    const p = unturn(turn({ x: 30, y: 900 }, 1200, 1600, 7), 1200, 1600, 7);
    expect(p.x).toBeCloseTo(30);
    expect(p.y).toBeCloseTo(900);
    // 顺时针转 90°，右边的点到了下面
    expect(turn({ x: 1200, y: 800 }, 1200, 1600, 90).y).toBeCloseTo(600);
  });
});

describe('检查', () => {
  const img = (paint: (x: number, y: number) => number[], width = 90, height = 120) => {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set([...paint(x, y), 255], (y * width + x) * 4);
    return { data, width, height };
  };
  it('背景颜色和干净程度', () => {
    const plain = background(img((x, y) => (x > 25 && x < 65 && y > 15 ? [60, 40, 30] : [245, 246, 244])), 0.45);
    expect(plain.rgb).toEqual([245, 246, 244]);
    expect(plain.mess).toBeLessThan(0.05);
    // 上面一截是空白（照片转正后露出来的角），不能当成黑色背景
    const blank = img(() => [245, 245, 245]);
    for (let i = 0; i < 90 * 20; i++) blank.data.fill(0, i * 4, i * 4 + 4);
    expect(background(blank, 0.45)).toEqual({ rgb: [245, 245, 245], mess: 0, uneven: 0 });
    const shade = background(img((x) => (x < 45 ? [240, 240, 240] : [150, 150, 150])), 0.45);
    expect(shade.uneven).toBeGreaterThan(60);
    // 又大又蓬的深色头发占满两侧，也不算背景
    const hair = background(img((x, y) => (Math.hypot(x - 45, (y - 60) * 0.9) < 46 ? [24, 18, 16] : [240, 240, 238])), 0.45);
    expect(hair.rgb).toEqual([240, 240, 238]);
    expect(hair.mess).toBeLessThan(0.02);
    const busy = background(img((x, y) => ((x >> 2) + (y >> 2)) % 2 ? [240, 240, 240] : [90, 120, 200]), 0.45);
    expect(busy.mess + busy.uneven).toBeGreaterThan(0.3);
    // 再蓬一点，把上角也盖住
    expect(hairFills(img((x, y) => (Math.hypot(x - 45, y - 50) < 62 ? [24, 18, 16] : [240, 240, 238])), 0.1, [240, 240, 238])).toBe(true);
    expect(hairFills(img((x, y) => (Math.hypot(x - 45, y - 60) < 40 ? [24, 18, 16] : [240, 240, 238])), 0.15, [240, 240, 238])).toBe(false);
    // 墙上有两幅画
    const frames = background(img((x, y) => ((x > 6 && x < 20 || x > 70 && x < 84) && y > 14 && y < 40 ? [150, 40, 40] : x > 30 && x < 60 && y > 20 ? [60, 40, 30] : [240, 240, 240])), 0.45);
    expect(frames.mess).toBeGreaterThan(0.1);
    expect(bgColor([248, 248, 247], 'white')).toBe('ok');
    expect(bgColor([205, 206, 204], 'white')).toBe('warn');
    expect(bgColor([120, 160, 190], 'white')).toBe('bad');
    expect(bgColor([250, 250, 250], 'tint')).toBe('warn');
    expect(bgColor([190, 205, 225], 'light')).toBe('ok');
    expect(bgColor([60, 60, 70], 'light')).toBe('bad');
  });
  it('深浅肤色用同一个标准看光线', () => {
    const pts = [{ x: 30, y: 40 }, { x: 60, y: 40 }, { x: 45, y: 55 }, { x: 34, y: 70 }, { x: 56, y: 70 }] as never;
    for (const skin of [[238, 200, 178], [140, 94, 68], [70, 44, 32]]) {
      expect(lightRatio(img(() => skin), pts)).toBeCloseTo(1);
      expect(lightRatio(img((x) => (x < 45 ? skin : skin.map((v) => v * 0.45))), pts)).toBeGreaterThan(1.55);
    }
  });
});

describe('导出和排版', () => {
  it('相纸上排得下，不重叠也不出边', () => {
    for (const [pw, ph] of [[101.6, 152.4], [210, 297], [215.9, 279.4]]) {
      for (const s of made.filter((x) => x.mm)) {
        const p = sheet(pw, ph, s.mm![0], s.mm![1]);
        expect(p.spots.length, s.id).toBeGreaterThan(0);
        for (const q of p.spots) expect(q.x >= 4 && q.y >= 4 && q.x + s.mm![0] <= p.w - 4 + 1e-9 && q.y + s.mm![1] <= p.h - 4 + 1e-9, s.id).toBe(true);
      }
    }
    expect(sheet(101.6, 152.4, 35, 45).spots.length).toBe(6);
  });
  it('把分辨率写进 JPG 文件头', () => {
    const bare = new Uint8Array([0xff, 0xd8, 0xff, 0xdb, 0, 2, 1, 2]);
    const out = withDpi(bare, 300);
    expect([...out.subarray(0, 6)]).toEqual([0xff, 0xd8, 0xff, 0xe0, 0, 16]);
    expect([out[13], (out[14] << 8) | out[15], (out[16] << 8) | out[17]]).toEqual([1, 300, 300]);
    expect([...out.subarray(20)]).toEqual([0xff, 0xdb, 0, 2, 1, 2]);
    // 已经有这一段就换掉，不会出现两段
    const again = withDpi(out, 350);
    expect(again.length).toBe(out.length);
    expect((again[14] << 8) | again[15]).toBe(350);
  });
  it('文件大小压进范围，尽量留住质量', async () => {
    const make = (scale: number) => async (q: number) => new Blob([new Uint8Array(Math.round(scale * q * q))]);
    const down = await squeeze(make(20), null, 60);
    expect(down.ok).toBe(true);
    expect(down.blob.size).toBeLessThanOrEqual(60 * 1024);
    expect(down.blob.size).toBeGreaterThan(50 * 1024);
    const up = await squeeze(make(4.2), 40, 120);
    expect(up.ok).toBe(true);
    expect((await squeeze(make(0.1), 40, 120)).ok).toBe(false);
    expect((await squeeze(make(900), null, 10)).ok).toBe(false);
  });
});

describe('找脸', () => {
  it('参数文件完整，空白图里找不到脸', () => {
    const url = new URL('../src/idphoto/yunet.bin', import.meta.url);
    expect(existsSync(url)).toBe(true);
    const b = readFileSync(url);
    const w = fromHalf(b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer);
    expect(w.length).toBe(53104);
    expect(w.every((v) => Number.isFinite(v))).toBe(true);
    expect(findFaces(new YuNet(w), new Uint8ClampedArray(96 * 128 * 4).fill(200), 96, 128)).toEqual([]);
  });
  it('头顶、下巴和歪斜按五个点推算', () => {
    const face = { score: 1, x: 0, y: 0, w: 100, h: 130, pts: [{ x: 70, y: 100 }, { x: 130, y: 100 }, { x: 100, y: 130 }, { x: 78, y: 160 }, { x: 122, y: 160 }] } as never;
    const h = measureHead(face);
    expect(h.roll).toBeCloseTo(0);
    expect(h.turn).toBeCloseTo(0);
    expect(h.chin.y).toBeCloseTo(199.6);
    expect(h.crown.y).toBeCloseTo(-2);
    // 看不到照片时，头发顶按普通厚度估，只会比头骨顶高
    expect(h.hair.y).toBeLessThan(h.crown.y);
    // 蓬松的头发：头骨顶不变，头发顶找到发型最高处
    const w = 200;
    const data = new Uint8ClampedArray(w * 260 * 4).fill(240);
    for (let y = 0; y < 260; y++) for (let x = 0; x < w; x++) if (Math.hypot(x - 100, y - 110) < 90) data.set([30, 24, 20, 255], (y * w + x) * 4);
    const tall = measureHead({ ...(face as object), pts: [{ x: 80, y: 110 }, { x: 120, y: 110 }, { x: 100, y: 130 }, { x: 86, y: 148 }, { x: 114, y: 148 }] } as never, { data, width: w, height: 260 });
    expect(tall.crown.y).toBeCloseTo(110 - 38 * 1.7);
    expect(Math.abs(tall.hair.y - 20)).toBeLessThan(3);
    const side = measureHead({ ...(face as object), pts: [{ x: 70, y: 100 }, { x: 130, y: 110 }, { x: 118, y: 130 }, { x: 78, y: 160 }, { x: 122, y: 160 }] } as never);
    expect(side.roll).toBeGreaterThan(9);
    expect(side.turn).toBeGreaterThan(0.5);
  });
});
