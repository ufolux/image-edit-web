import { expect, test } from '@playwright/test';
import { BLUE, GREEN, H, RED, W, at, close, drag, exportAs, makeImage, nearby, noErrors, settle, shot, start, tool, withExif } from './helpers';

noErrors();

test('首页不提前下载编辑器', async ({ page }) => {
  const urls: string[] = [];
  page.on('request', (r) => urls.push(r.url()));
  await page.goto('./');
  await expect(page.locator('h1')).toHaveText('改一张图，马上发出去');
  await page.waitForLoadState('networkidle');
  expect(urls.filter((u) => /app-|webp_enc|heif|zip-|stickers/.test(u))).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await shot(page, '1-home');
});

test('不改动直接导出 PNG，像素不变', async ({ page }) => {
  await start(page);
  await shot(page, '2-open');
  await page.locator('#export').click();
  await page.locator('[data-format="jpeg"]').click();
  await expect(page.locator('#download')).toBeEnabled();
  await shot(page, '13-export');
  await page.locator('#export-close').click();
  const out = await exportAs(page);
  expect([out.w, out.h]).toEqual([W, H]);
  expect(out.name).toBe('测试图-已修.png');
  expect(out.px(10, 10)).toEqual(RED);
  expect(out.px(W - 10, 10)).toEqual(GREEN);
  expect(out.px(10, H - 10)).toEqual(BLUE);
});

test('裁剪到 1:1，并能撤销', async ({ page }) => {
  await start(page);
  await tool(page, 'crop');
  await page.locator('[data-ratio="1:1"]').click();
  await expect(page.locator('#crop-size')).toHaveText('500 × 500');
  await shot(page, '3-crop');
  await page.locator('#crop-apply').click();
  await settle(page);
  let out = await exportAs(page);
  expect([out.w, out.h]).toEqual([500, 500]);
  expect(out.px(5, 5)).toEqual(RED);
  expect(out.px(495, 5)).toEqual(GREEN);
  await page.locator('#undo').click();
  await settle(page);
  out = await exportAs(page);
  expect([out.w, out.h]).toEqual([W, H]);
});

test('拖动裁剪框的角', async ({ page }) => {
  await start(page);
  await tool(page, 'crop');
  await drag(page, [W, H], [W / 2, H / 2]);
  await page.locator('#crop-apply').click();
  await settle(page);
  const out = await exportAs(page);
  expect(Math.abs(out.w - W / 2)).toBeLessThanOrEqual(3);
  expect(Math.abs(out.h - H / 2)).toBeLessThanOrEqual(3);
  expect(out.px(out.w - 8, out.h - 8)).toEqual(RED);
});

test('旋转、翻转和拉直', async ({ page }) => {
  await start(page);
  await tool(page, 'crop');
  await page.locator('#rot-right').click();
  await settle(page);
  await page.locator('#crop-apply').click();
  let out = await exportAs(page);
  expect([out.w, out.h]).toEqual([H, W]);
  expect(out.px(10, 10)).toEqual(BLUE);
  expect(out.px(H - 10, 10)).toEqual(RED);

  await tool(page, 'crop');
  await page.locator('#flip-x').click();
  await settle(page);
  await page.locator('#angle').fill('10');
  await page.waitForTimeout(400);
  await shot(page, '4-straighten');
  await page.locator('#crop-apply').click();
  await settle(page);
  out = await exportAs(page);
  expect(out.w).toBeLessThan(H);
  close(out.px(3, 3), RED);
  // 上边红蓝分界原本在正中，转 10° 后移到约 64% 处
  close(out.px(Math.round(out.w * 0.57), 6), RED);
  close(out.px(Math.round(out.w * 0.75), 6), BLUE);
  // 四角都不透明，说明没有露出空白
  for (const [x, y] of [[0, 0], [out.w - 1, 0], [0, out.h - 1], [out.w - 1, out.h - 1]]) expect(out.px(x, y)[3]).toBeGreaterThan(250);
});

test('拉直没应用就离开，会还原', async ({ page }) => {
  await start(page);
  await tool(page, 'crop');
  await page.locator('#angle').fill('15');
  await settle(page);
  await tool(page, 'select');
  const out = await exportAs(page);
  expect([out.w, out.h]).toEqual([W, H]);
  expect(out.px(1, 1)).toEqual(RED);
  await expect(page.locator('#undo')).toBeDisabled();
});

test('黑白滤镜写进导出的图片', async ({ page }) => {
  await start(page);
  await tool(page, 'adjust');
  await page.locator('[data-preset="mono"]').click();
  await page.locator('#brightness').fill('20');
  await settle(page);
  await shot(page, '5-adjust');
  const [r, g, b] = (await exportAs(page)).px(10, 10);
  expect(r).toBe(g);
  expect(g).toBe(b);
  await page.locator('#adjust-reset').click();
  expect((await exportAs(page)).px(10, 10)).toEqual(RED);
});

test('方框、箭头和画笔都画在正确位置', async ({ page }) => {
  await start(page);
  await tool(page, 'rect');
  await page.locator('[data-color="#111111"]').click();
  await drag(page, [100, 60], [300, 200]);
  await tool(page, 'arrow');
  await page.locator('[data-color="#ffffff"]').click();
  await drag(page, [450, 60], [700, 60]);
  await tool(page, 'pen');
  await page.locator('[data-color="#f59e0b"]').click();
  await drag(page, [80, 350], [320, 350]);
  await shot(page, '6-annotate');
  let out = await exportAs(page);
  nearby(out, 100, 130, [17, 17, 17, 255]);
  expect(out.px(200, 130)).toEqual(RED);
  nearby(out, 580, 60, [255, 255, 255, 255]);
  expect(out.px(580, 100)).toEqual(GREEN);
  nearby(out, 200, 350, [245, 158, 11, 255]);

  // 标注跟着左右翻转
  await tool(page, 'crop');
  await page.locator('#flip-x').click();
  await page.locator('#crop-apply').click();
  await settle(page);
  out = await exportAs(page);
  nearby(out, W - 1 - 100, 130, [17, 17, 17, 255]);
  nearby(out, W - 1 - 580, 60, [255, 255, 255, 255]);

  for (let i = 0; i < 4; i++) { await page.locator('#undo').click(); await settle(page); }
  await expect(page.locator('#undo')).toBeDisabled();
  out = await exportAs(page);
  expect(out.px(100, 130)).toEqual(RED);
  await page.locator('#redo').click();
  await settle(page);
  nearby(await exportAs(page), 100, 130, [17, 17, 17, 255]);
});

test('方框里还能继续画箭头，选中后能删除', async ({ page }) => {
  await start(page);
  await tool(page, 'rect');
  await drag(page, [40, 40], [380, 230]);
  await tool(page, 'arrow');
  await page.locator('[data-color="#ffffff"]').click();
  await drag(page, [100, 140], [300, 140]);
  nearby(await exportAs(page), 200, 140, [255, 255, 255, 255]);
  await tool(page, 'select');
  const p = await at(page, 200, 140);
  await page.mouse.click(p.x, p.y);
  await page.locator('#delete').click();
  expect((await exportAs(page)).px(200, 140)).toEqual(RED);
});

test('马赛克、模糊和纯色都让原文消失', async ({ page }) => {
  await start(page);
  const area = [430, 280, 340, 180] as const;
  const before = (await exportAs(page)).colors(...area);
  expect(before).toBeGreaterThan(30);
  await tool(page, 'redact');
  await drag(page, [420, 265], [790, 480]);
  await shot(page, '7-redact');
  // 格子边长 18，340×180 的范围最多 20×11 格
  const mosaic = await exportAs(page);
  expect(mosaic.colors(...area)).toBeLessThanOrEqual(231);
  let flat = 0;
  for (let y = 290; y < 450; y += 7) for (let x = 440; x < 760; x += 7) if (mosaic.px(x, y).join() === mosaic.px(x + 1, y).join()) flat++;
  expect(flat).toBeGreaterThan(900);
  await page.locator('[data-mode="blur"]').click();
  await settle(page);
  const blur = await exportAs(page);
  for (let y = 300; y < 440; y += 9) {
    for (let x = 450; x < 750; x += 9) expect(Math.abs(blur.px(x, y)[0] - blur.px(x + 2, y)[0])).toBeLessThan(60);
  }
  await page.locator('[data-mode="solid"]').click();
  await settle(page);
  expect((await exportAs(page)).colors(...area)).toBe(1);
});

test('打码在标注下面，不会盖掉箭头', async ({ page }) => {
  await start(page);
  await tool(page, 'arrow');
  await page.locator('[data-color="#ffffff"]').click();
  await drag(page, [80, 125], [340, 125]);
  await tool(page, 'redact');
  await page.locator('[data-mode="solid"]').click();
  await drag(page, [40, 40], [380, 220]);
  const out = await exportAs(page);
  nearby(out, 220, 125, [255, 255, 255, 255]);
  nearby(out, 220, 180, [17, 17, 17, 255]);
});

test('放文字，改内容', async ({ page, isMobile }) => {
  await start(page);
  await tool(page, 'text');
  const p = await at(page, 200, 120);
  if (isMobile) await page.touchscreen.tap(p.x, p.y); else await page.mouse.click(p.x, p.y);
  await settle(page);
  await expect(page.locator('#text')).toBeVisible();
  await page.locator('#text').fill('重点看这里');
  await page.locator('#text').blur();
  await settle(page);
  await shot(page, '8-text');
  const out = await exportAs(page);
  expect(out.colors(100, 90, 200, 60)).toBeGreaterThan(10);
  await page.locator('#text').fill('');
  await page.locator('#text').blur();
  await settle(page);
  expect((await exportAs(page)).colors(100, 90, 200, 60)).toBe(1);
});

test('直接在画布上打字', async ({ page, isMobile }) => {
  test.skip(isMobile, '手机上在面板里输入');
  await start(page);
  await tool(page, 'text');
  const p = await at(page, 200, 120);
  await page.mouse.click(p.x, p.y);
  await page.keyboard.type('Hello Z');
  await expect(page.locator('#text')).toHaveValue('Hello Z');
  await page.keyboard.press('Escape');
  await settle(page);
  expect((await exportAs(page)).colors(120, 90, 160, 60)).toBeGreaterThan(10);
});

test('改尺寸，标注一起缩放', async ({ page }) => {
  await start(page);
  await tool(page, 'rect');
  await page.locator('[data-color="#111111"]').click();
  await drag(page, [100, 60], [300, 200]);
  await tool(page, 'resize');
  await page.locator('#width').fill('400');
  await expect(page.locator('#height')).toHaveValue('250');
  await page.locator('#resize-apply').click();
  await settle(page);
  await shot(page, '9-resize');
  const out = await exportAs(page);
  expect([out.w, out.h]).toEqual([400, 250]);
  nearby(out, 50, 65, [17, 17, 17, 255], 60);
  close(out.px(100, 65), RED);
  await page.locator('#width').fill('999999');
  await expect(page.locator('#resize-error')).toBeVisible();
  await expect(page.locator('#resize-apply')).toBeDisabled();
});

test('照片按 EXIF 方向转正，导出后不带拍摄地点', async ({ page }) => {
  await page.goto('./');
  const jpeg = withExif(await makeImage(page, 'image/jpeg'));
  expect(jpeg.includes('GPS-SECRET')).toBe(true);
  await start(page, jpeg, 'IMG_0001.jpg', 'image/jpeg');
  const out = await exportAs(page, 'jpeg');
  expect([out.w, out.h]).toEqual([H, W]);
  close(out.px(10, 10), BLUE, 12);
  close(out.px(H - 10, 10), RED, 12);
  expect(out.bytes.includes('GPS-SECRET')).toBe(false);
  expect(out.name).toBe('IMG_0001-已修.jpg');
});

test('WebP 在每个浏览器都能导出', async ({ page }) => {
  await start(page);
  const out = await exportAs(page, 'webp');
  expect(out.bytes.subarray(0, 4).toString()).toBe('RIFF');
  expect(out.bytes.subarray(8, 12).toString()).toBe('WEBP');
  expect([out.w, out.h]).toEqual([W, H]);
  close(out.px(30, 30), RED, 12);
});

test('大图先缩小预览，导出仍是原尺寸', async ({ page }) => {
  await page.goto('./');
  const big = await makeImage(page, 'image/jpeg', 4000, 3000);
  await start(page, big, 'big.jpg', 'image/jpeg');
  await tool(page, 'redact');
  await drag(page, [2100, 1600], [3900, 2900], 4000, 3000);
  const out = await exportAs(page, 'jpeg');
  expect([out.w, out.h]).toEqual([4000, 3000]);
  close(out.px(50, 50), RED, 12);
  await shot(page, '10-big');
});

test('切换语言，选择会记住', async ({ page }) => {
  await page.goto('./');
  await page.locator('#lang').selectOption('en');
  await expect(page.locator('h1')).toHaveText('Fix one image and send it');
  await page.reload();
  await expect(page.locator('h1')).toHaveText('Fix one image and send it');
  expect(await page.evaluate(() => document.documentElement.lang)).toBe('en');
  await page.locator('#file').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer: await makeImage(page) });
  await expect(page.locator('body')).toHaveClass(/editing/);
  await tool(page, 'redact');
  await shot(page, '11-english');
});

test('不是图片时给出提示', async ({ page }) => {
  await page.goto('./');
  await page.locator('#file').setInputFiles({ name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('hi') });
  await expect(page.locator('#toast')).toHaveText('这不是图片文件');
  await page.locator('#file').setInputFiles({ name: 'bad.png', mimeType: 'image/png', buffer: Buffer.from('not a png') });
  await expect(page.locator('#toast')).toContainText('打不开这张图片');
  await expect(page.locator('body')).not.toHaveClass(/editing/);
});

test('深色模式', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await start(page);
  await tool(page, 'arrow');
  await drag(page, [450, 60], [700, 200]);
  await shot(page, '12-dark');
});

test('手指画图、拖动标注和双指缩放', async ({ page }) => {
  test.skip(test.info().project.name !== 'android', '多点触摸要用 Chrome 的调试接口');
  await start(page);
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', pts: { x: number; y: number }[]) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, id) => ({ ...p, id })) });
  const swipe = async (from: [number, number], to: [number, number]) => {
    const a = await at(page, ...from);
    const b = await at(page, ...to);
    await touch('touchStart', [a]);
    for (let i = 1; i <= 8; i++) await touch('touchMove', [{ x: a.x + ((b.x - a.x) * i) / 8, y: a.y + ((b.y - a.y) * i) / 8 }]);
    await touch('touchEnd', []);
    await page.waitForTimeout(500);
  };
  const box = () => page.locator('#stage').boundingBox();
  const size = await box();

  await tool(page, 'redact');
  await page.locator('[data-mode="solid"]').click();
  await swipe([100, 60], [200, 140]);
  nearby(await exportAs(page), 150, 100, [17, 17, 17, 255]);

  // 在“移动”里先取消选中，再一次按住拖走：选项面板出现时图片不能跳
  await tool(page, 'select');
  await swipe([150, 100], [300, 180]);
  expect(await box()).toEqual(size);
  let out = await exportAs(page);
  nearby(out, 300, 180, [17, 17, 17, 255]);
  expect(out.px(120, 80)).toEqual(RED);

  // 双指放大，不留下笔迹
  await tool(page, 'pen');
  const c = await at(page, 400, 250);
  await touch('touchStart', [{ x: c.x - 30, y: c.y }]);
  await touch('touchStart', [{ x: c.x - 30, y: c.y }, { x: c.x + 30, y: c.y }]);
  for (let d = 30; d <= 90; d += 10) await touch('touchMove', [{ x: c.x - d, y: c.y }, { x: c.x + d, y: c.y }]);
  await touch('touchEnd', []);
  await settle(page);
  const zoom = Number.parseInt((await page.locator('#zoom-out-label').textContent())!, 10);
  expect(zoom).toBeGreaterThan(100);
  await shot(page, '14-pinch');
  await page.locator('#undo').click();
  await settle(page);
  out = await exportAs(page);
  nearby(out, 150, 100, [17, 17, 17, 255]);
});
