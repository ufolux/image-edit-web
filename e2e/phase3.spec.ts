import { expect, test, type Page } from '@playwright/test';
import { BLUE, GREEN, H, RED, W, at, close, drag, exportAs, nearby, noErrors, settle, shot, start, tool } from './helpers';

noErrors();

/** 把透视的第 i 个角拖到图片坐标 (x, y)。 */
async function corner(page: Page, i: number, x: number, y: number): Promise<void> {
  const b = (await page.locator(`[data-corner="${i}"]`).boundingBox())!;
  const to = await at(page, x, y);
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  for (let k = 1; k <= 5; k++) await page.mouse.move(b.x + b.width / 2 + ((to.x - b.x - b.width / 2) * k) / 5, b.y + b.height / 2 + ((to.y - b.y - b.height / 2) * k) / 5);
  await page.mouse.up();
}

/** 一张斜着拍的“文件”：灰底上一个梯形，四块颜色按透视画出来。 */
const DOC = [[200, 80], [600, 120], [700, 460], [80, 420]] as const;
async function makeTilted(page: Page): Promise<Buffer> {
  const b64 = await page.evaluate(([w, h, q]) => {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const k = c.getContext('2d')!;
    k.fillStyle = '#777'; k.fillRect(0, 0, w, h);
    const poly = (color: string, p: number[][]) => { k.fillStyle = color; k.beginPath(); p.forEach(([x, y]) => k.lineTo(x, y)); k.fill(); };
    const [a, b, d, e] = q.map((p) => [...p]);
    // 对角线的交点就是文件的中心，过中心和灭点的线把它分成四块
    const cross = (p: number[], r: number[], s: number[], t: number[]) => {
      const n = (p[0] - r[0]) * (s[1] - t[1]) - (p[1] - r[1]) * (s[0] - t[0]);
      const m1 = p[0] * r[1] - p[1] * r[0], m2 = s[0] * t[1] - s[1] * t[0];
      return [(m1 * (s[0] - t[0]) - (p[0] - r[0]) * m2) / n, (m1 * (s[1] - t[1]) - (p[1] - r[1]) * m2) / n];
    };
    const mid = cross(a, d, b, e);
    const vx = cross(a, b, e, d), vy = cross(a, e, b, d);
    const top = cross(a, b, mid, vy), bottom = cross(e, d, mid, vy), left = cross(a, e, mid, vx), right = cross(b, d, mid, vx);
    poly('#ff0000', [a, top, mid, left]); poly('#00ff00', [top, b, right, mid]);
    poly('#0000ff', [left, mid, bottom, e]); poly('#ffff00', [mid, right, d, bottom]);
    return c.toDataURL().split(',')[1];
  }, [W, H, DOC as unknown as number[][]] as const);
  return Buffer.from(b64, 'base64');
}

test('把斜拍的文件拉正，还能撤销', async ({ page }) => {
  await page.goto('./');
  await start(page, await makeTilted(page));
  await tool(page, 'persp');
  for (const [i, [x, y]] of DOC.entries()) await corner(page, i, x, y);
  await shot(page, '40-persp');
  await page.locator('[data-quad-ratio="A4"]').click();
  const [w, h] = (await page.locator('#persp-size').textContent())!.split('×').map(Number);
  expect(w / h).toBeCloseTo(Math.SQRT2, 1);
  await page.locator('#persp-apply').click();
  await settle(page);
  await shot(page, '41-flat');
  const out = await exportAs(page);
  expect([out.w, out.h]).toEqual([w, h]);
  // 四块颜色正好各占四分之一，边上没有露出灰底
  const YELLOW = [255, 255, 0, 255];
  for (const [fx, fy, color] of [[0.05, 0.05, RED], [0.47, 0.47, RED], [0.95, 0.05, GREEN], [0.53, 0.47, GREEN], [0.05, 0.95, BLUE], [0.47, 0.53, BLUE], [0.95, 0.95, YELLOW], [0.53, 0.53, YELLOW]] as const) {
    close(out.px(Math.round(out.w * fx), Math.round(out.h * fy)), [...color], 8);
  }
  await page.locator('#undo').click();
  await settle(page);
  expect([(await exportAs(page)).w]).toEqual([W]);
});

test('拉正后打码仍盖住原文，箭头跟着走', async ({ page }) => {
  await start(page);
  await tool(page, 'redact');
  await page.locator('[data-mode="solid"]').click();
  await drag(page, [420, 265], [790, 480]);
  await tool(page, 'arrow');
  await page.locator('[data-color="#ffffff"]').click();
  await drag(page, [100, 125], [300, 125]);
  await tool(page, 'persp');
  await corner(page, 0, 0, 0);
  await corner(page, 1, 760, 40);
  await corner(page, 2, 800, 500);
  await corner(page, 3, 60, 470);
  await page.locator('#persp-apply').click();
  await settle(page);
  const out = await exportAs(page);
  // 原来有黑字的白色区域里，现在只剩纯色；没打码的白边还在
  const dark = new Set<string>();
  for (let y = Math.round(out.h * 0.6); y < out.h * 0.9; y += 3) for (let x = Math.round(out.w * 0.58); x < out.w * 0.9; x += 3) dark.add(out.px(x, y).join());
  expect([...dark]).toEqual(['17,17,17,255']);
  let white = 0;
  for (let y = 0; y < out.h / 2; y += 2) for (let x = 0; x < out.w / 2; x += 2) if (out.px(x, y).join() === '255,255,255,255') white++;
  expect(white).toBeGreaterThan(40);
});

test('透视的角可以用键盘移动，翻折的位置不接受', async ({ page }) => {
  await start(page);
  await tool(page, 'persp');
  const before = await page.locator('#persp-size').textContent();
  await page.locator('[data-corner="1"]').focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowRight');
  expect(await page.locator('#persp-size').textContent()).not.toBe(before);
  await corner(page, 0, 780, 490);
  await page.locator('#persp-apply').click();
  await settle(page);
  const out = await exportAs(page);
  expect(out.w).toBeGreaterThan(50);
  expect(out.h).toBeGreaterThan(50);
});

test('放表情和序号，能拖动、改色、删除', async ({ page }) => {
  await start(page);
  await tool(page, 'sticker');
  await expect(page.locator('[data-sticker]')).toHaveCount(40);
  await page.locator('[data-sticker="red-heart"]').click();
  await expect(page.locator('#sticker-delete')).toBeEnabled();
  await settle(page);
  await shot(page, '42-sticker');
  let out = await exportAs(page);
  // 放在正中：四色交界处变成红心
  const heart = out.px(W / 2, H / 2);
  expect(heart[0]).toBeGreaterThan(200);
  expect(out.colors(W / 2 - 40, H / 2 - 40, 80, 80)).toBeGreaterThan(8);
  await page.locator('#sticker-delete').click();
  await settle(page);
  expect((await exportAs(page)).px(W / 2 - 20, H / 2 - 20)).toEqual(RED);
  await page.locator('#undo').click();
  await settle(page);
  expect((await exportAs(page)).px(W / 2 - 20, H / 2 - 5)).not.toEqual(RED);
  await page.locator('#redo').click();
  await settle(page);

  await page.locator('#sticker-number').click();
  await settle(page);
  await drag(page, [W / 2, H / 2 - 18], [120, 100]);
  await page.locator('#sticker-number').click();
  await settle(page);
  await drag(page, [W / 2, H / 2 - 18], [650, 100]);
  await tool(page, 'select');
  const p = await at(page, 650, 118);
  await page.mouse.click(p.x, p.y);
  await settle(page);
  await page.locator('[data-color="#111111"]').click();
  await shot(page, '43-numbers');
  out = await exportAs(page);
  // 序号圆的边缘：1 是默认红色带白圈，2 改成了黑色
  nearby(out, 650 - 18, 118, [17, 17, 17, 255], 30);
  expect(out.colors(95, 90, 50, 56)).toBeGreaterThan(4);
});

test('插入自己的图片，调透明度，草稿里也留着', async ({ page }) => {
  await start(page);
  await tool(page, 'sticker');
  await page.locator('#sticker-file').setInputFiles({ name: 'logo.png', mimeType: 'image/png', buffer: await solid(page, '#ff00ff') });
  await expect(page.locator('#sticker-delete')).toBeEnabled();
  await settle(page);
  close((await exportAs(page)).px(W / 2, H / 2), [255, 0, 255, 255]);
  await tool(page, 'select');
  const p = await at(page, W / 2, H / 2);
  await page.mouse.click(p.x, p.y);
  await page.locator('#opacity').fill('50');
  await settle(page);
  const half = await exportAs(page);
  close(half.px(W / 2 - 30, H / 2 - 30), [255, 0, 128, 255], 4);
  // 再改一步，等自动保存，然后刷新
  await page.locator('#opacity').fill('100');
  await page.locator('#opacity').dispatchEvent('change');
  await page.waitForTimeout(1500);
  page.on('dialog', (d) => void d.accept());
  await page.reload();
  await page.locator('#draft-open').click();
  await expect(page.locator('body')).toHaveClass(/editing/);
  await settle(page);
  close((await exportAs(page)).px(W / 2, H / 2), [255, 0, 255, 255]);
});

const solid = async (page: Page, color: string) => Buffer.from(await page.evaluate((color) => {
  const c = document.createElement('canvas');
  c.width = 300; c.height = 200;
  const k = c.getContext('2d')!;
  k.fillStyle = color; k.fillRect(0, 0, 300, 200);
  return c.toDataURL().split(',')[1];
}, color), 'base64');

test('截图美化：背景、圆角和比例写进导出', async ({ page }) => {
  await start(page);
  await tool(page, 'frame');
  await page.locator('[data-bg="#111111"]').click();
  await page.locator('#frame-shadow').fill('0');
  await page.locator('#frame-pad').fill('100');
  await page.locator('#frame-radius').fill('50');
  await settle(page);
  await expect(page.locator('#frame-size')).toHaveText('960 × 660');
  let out = await exportAs(page);
  expect([out.w, out.h]).toEqual([960, 660]);
  expect(out.px(5, 5)).toEqual([17, 17, 17, 255]);
  // 圆角外是背景，圆角内是图片，图片像素没有被改动
  expect(out.px(82, 82)).toEqual([17, 17, 17, 255]);
  expect(out.px(80 + 100, 80 + 100)).toEqual(RED);
  expect(out.px(80 + W - 1, 80 + 100)).toEqual(GREEN);
  expect(out.px(80 + 100, 80 + H - 1)).toEqual(BLUE);

  await page.locator('[data-bg="dusk"]').click();
  await page.locator('#frame-shadow').fill('60');
  await page.locator('[data-frame-ratio="1:1"]').click();
  await settle(page);
  await shot(page, '44-frame');
  out = await exportAs(page);
  expect([out.w, out.h]).toEqual([960, 960]);
  close(out.px(1, 1), [249, 168, 212, 255], 4);
  close(out.px(958, 958), [124, 58, 237, 255], 4);
  // 图片正下方有阴影，比同一处的背景暗
  expect(out.px(480, 230 + H + 8)[2]).toBeLessThan(out.px(480, 955)[2] - 15);

  // 透明背景：四角透明，默认导出 PNG
  await page.locator('[data-bg="none"]').click();
  await page.locator('[data-frame-ratio="auto"]').click();
  await page.locator('#frame-shadow').fill('0');
  await page.locator('#frame-pad').fill('0');
  await settle(page);
  out = await exportAs(page);
  expect([out.w, out.h]).toEqual([W, H]);
  expect(out.px(0, 0)[3]).toBe(0);
  expect(out.px(100, 100)).toEqual(RED);

  await page.locator('#frame-remove').click();
  await settle(page);
  expect((await exportAs(page)).px(0, 0)).toEqual(RED);
  await page.locator('#undo').click();
  await settle(page);
  expect((await exportAs(page)).px(0, 0)[3]).toBe(0);
});

test('加了背景后，打码不会露到圆角外，裁剪仍按原图', async ({ page }) => {
  await start(page);
  await tool(page, 'redact');
  await page.locator('[data-mode="solid"]').click();
  await page.locator('[data-color="#ffffff"]').click();
  await drag(page, [-8, -8], [200, 150]);
  await tool(page, 'frame');
  await page.locator('[data-bg="#111111"]').click();
  await page.locator('#frame-shadow').fill('0');
  await page.locator('#frame-pad').fill('100');
  await page.locator('#frame-radius').fill('60');
  await settle(page);
  const out = await exportAs(page);
  expect(out.px(82, 82)).toEqual([17, 17, 17, 255]);
  expect(out.px(75, 180)).toEqual([17, 17, 17, 255]);
  expect(out.px(180, 180)).toEqual([255, 255, 255, 255]);
  await tool(page, 'crop');
  await page.locator('[data-ratio="1:1"]').click();
  await expect(page.locator('#crop-size')).toHaveText('500 × 500');
  await page.locator('#crop-apply').click();
  await settle(page);
  const sq = await exportAs(page);
  expect([sq.w, sq.h]).toEqual([600, 600]);
});

test('窗口变大变小，图片仍然居中，画图位置不变', async ({ page, isMobile }) => {
  test.skip(isMobile, '手机上没有可拖动的窗口');
  await start(page);
  await page.setViewportSize({ width: 1000, height: 640 });
  await settle(page);
  await tool(page, 'rect');
  await page.locator('[data-color="#111111"]').click();
  await drag(page, [100, 60], [300, 200]);
  nearby(await exportAs(page), 100, 130, [17, 17, 17, 255]);
});
