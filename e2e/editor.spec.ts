import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';

const W = 800;
const H = 500;

/** 在页面里画一张测试图：左上红、右上绿、左下蓝、右下白，中间有几行字。 */
async function makeImage(page: Page, type = 'image/png', w = W, h = H): Promise<Buffer> {
  const b64 = await page.evaluate(async ([type, w, h]) => {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const k = c.getContext('2d')!;
    const put = (color: string, x: number, y: number) => { k.fillStyle = color; k.fillRect(x, y, w / 2, h / 2); };
    put('#ff0000', 0, 0); put('#00ff00', w / 2, 0); put('#0000ff', 0, h / 2); put('#ffffff', w / 2, h / 2);
    k.fillStyle = '#111';
    k.font = `${h / 14}px sans-serif`;
    for (let i = 0; i < 4; i++) k.fillText('SECRET 1234 5678', w * 0.55, h * (0.62 + i * 0.09));
    return c.toDataURL(type, 0.95).split(',')[1];
  }, [type, w, h] as const);
  return Buffer.from(b64, 'base64');
}

/** 给 JPEG 塞一段 EXIF：方向 6（需要右转 90°），再加一个假的 GPS 标记串。 */
function withExif(jpeg: Buffer): Buffer {
  const secret = Buffer.from('GPS-SECRET-40.7128,-74.0060\0', 'latin1');
  const tiff = Buffer.alloc(8 + 2 + 24 + 4);
  tiff.write('MM', 0, 'latin1');
  tiff.writeUInt16BE(42, 2);
  tiff.writeUInt32BE(8, 4);
  tiff.writeUInt16BE(2, 8);
  tiff.writeUInt16BE(0x010e, 10); tiff.writeUInt16BE(2, 12); tiff.writeUInt32BE(secret.length, 14); tiff.writeUInt32BE(tiff.length, 18);
  tiff.writeUInt16BE(0x0112, 22); tiff.writeUInt16BE(3, 24); tiff.writeUInt32BE(1, 26); tiff.writeUInt16BE(6, 30);
  const body = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff, secret]);
  const head = Buffer.alloc(4);
  head.writeUInt16BE(0xffe1, 0);
  head.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([jpeg.subarray(0, 2), head, body, jpeg.subarray(2)]);
}

const settle = (page: Page) => page.waitForTimeout(120);

async function start(page: Page, buffer?: Buffer, name = '测试图.png', mimeType = 'image/png'): Promise<void> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  (page as Page & { errors?: string[] }).errors = errors;
  await page.goto('./');
  await page.locator('#file').setInputFiles({ name, mimeType, buffer: buffer ?? (await makeImage(page, mimeType)) });
  await expect(page.locator('body')).toHaveClass(/editing/);
  await settle(page);
}

/** 图片坐标 → 屏幕坐标。画面按“适合窗口”居中显示。 */
async function at(page: Page, x: number, y: number, w = W, h = H): Promise<{ x: number; y: number }> {
  const b = (await page.locator('#stage').boundingBox())!;
  const pad = Math.min(b.width, b.height) < 500 ? 16 : 40;
  const z = Math.min((b.width - pad * 2) / w, (b.height - pad * 2) / h, 4);
  return { x: b.x + (b.width - w * z) / 2 + x * z, y: b.y + (b.height - h * z) / 2 + y * z };
}

async function drag(page: Page, from: [number, number], to: [number, number], w = W, h = H): Promise<void> {
  const a = await at(page, ...from, w, h);
  const b = await at(page, ...to, w, h);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  for (let i = 1; i <= 6; i++) await page.mouse.move(a.x + ((b.x - a.x) * i) / 6, a.y + ((b.y - a.y) * i) / 6);
  await page.mouse.up();
  await settle(page);
}

const tool = async (page: Page, name: string) => { await page.locator(`[data-tool="${name}"]`).click(); await settle(page); };

interface Out { w: number; h: number; bytes: Buffer; name: string; px: (x: number, y: number) => number[]; colors: (x: number, y: number, w: number, h: number) => number }

async function exportAs(page: Page, format: 'png' | 'jpeg' | 'webp' = 'png'): Promise<Out> {
  await page.locator('#export').click();
  await page.locator(`[data-format="${format}"]`).click();
  await expect(page.locator('#export-info')).toContainText('×');
  await expect(page.locator('#download')).toBeEnabled();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#download').click()]);
  const bytes = readFileSync(await dl.path());
  const img = await page.evaluate(async ([b64, type]) => {
    const im = new Image();
    im.src = `data:${type};base64,${b64}`;
    await im.decode();
    const c = document.createElement('canvas');
    c.width = im.naturalWidth; c.height = im.naturalHeight;
    const k = c.getContext('2d')!;
    k.drawImage(im, 0, 0);
    const d = k.getImageData(0, 0, c.width, c.height).data;
    let s = '';
    for (let i = 0; i < d.length; i += 8192) s += String.fromCharCode(...d.subarray(i, i + 8192));
    return { w: c.width, h: c.height, data: btoa(s) };
  }, [bytes.toString('base64'), `image/${format}`] as const);
  const data = Buffer.from(img.data, 'base64');
  const px = (x: number, y: number) => [...data.subarray((y * img.w + x) * 4, (y * img.w + x) * 4 + 4)];
  return {
    w: img.w, h: img.h, bytes, name: dl.suggestedFilename(), px,
    colors: (x, y, w, h) => {
      const seen = new Set<string>();
      for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) seen.add(px(i, j).join());
      return seen.size;
    },
  };
}

const close = (a: number[], b: number[], tol = 6) => a.forEach((v, i) => expect(Math.abs(v - b[i]), `${a} 应接近 ${b}`).toBeLessThanOrEqual(tol));
/** 手机上画面缩小，手指落点取整会差一两个像素，所以在附近几个像素里找。 */
function nearby(out: Out, x: number, y: number, color: number[], tol = 25): void {
  const got: string[] = [];
  for (let d = 0; d <= 4; d++) {
    for (const [i, j] of [[d, 0], [-d, 0], [0, d], [0, -d]]) {
      const p = out.px(x + i, y + j);
      if (p.every((v, k) => Math.abs(v - color[k]) <= tol)) return;
      got.push(p.join());
    }
  }
  throw new Error(`(${x}, ${y}) 附近没有 ${color}，只有 ${[...new Set(got)].join(' | ')}`);
}
const RED = [255, 0, 0, 255], GREEN = [0, 255, 0, 255], BLUE = [0, 0, 255, 255];

async function shot(page: Page, name: string): Promise<void> {
  mkdirSync('screenshots', { recursive: true });
  await page.screenshot({ path: `screenshots/${test.info().project.name}-${name}.png` });
}

test.afterEach(({ page }) => {
  expect((page as Page & { errors?: string[] }).errors ?? [], '页面不应有报错').toEqual([]);
});

test('首页不提前下载编辑器', async ({ page }) => {
  const urls: string[] = [];
  page.on('request', (r) => urls.push(r.url()));
  await page.goto('./');
  await expect(page.locator('h1')).toHaveText('改一张图，马上发出去');
  await page.waitForLoadState('networkidle');
  expect(urls.filter((u) => /app-|webp_enc/.test(u))).toEqual([]);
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
