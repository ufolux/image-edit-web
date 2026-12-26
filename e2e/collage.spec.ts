import { expect, test, type Page } from '@playwright/test';
import { BLUE, GREEN, RED, close, exportAs, fillsStage, makeImage, noErrors, settle, shot } from './helpers';

noErrors();

/** 从首页的“拼图”进去，放入几张四色图。第一张 800×500，第二张 300×600，其余 400×400。 */
async function startCollage(page: Page, n: number): Promise<void> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  (page as Page & { errors?: string[] }).errors = errors;
  await page.goto('./');
  await page.locator('#open-collage').click();
  await expect(page.locator('body')).toHaveClass(/multi/);
  await expect(page.locator('[data-multi="collage"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#collage-run')).toBeDisabled();
  const sizes = [[800, 500], [300, 600], ...Array.from({ length: n - 2 }, () => [400, 400])].slice(0, n);
  const files = [];
  for (const [i, [w, h]] of sizes.entries()) files.push({ name: `${i + 1}.png`, mimeType: 'image/png', buffer: await makeImage(page, 'image/png', w, h) });
  await page.locator('#file').setInputFiles(files);
  await expect(page.locator('.cell')).toHaveCount(n);
  await expect(page.locator('#collage-run')).toBeEnabled();
  await settle(page);
}

const slide = (page: Page, id: string, v: number) => page.locator(id).fill(String(v));
const flat = async (page: Page) => { await slide(page, '#collage-gap', 0); await slide(page, '#collage-pad', 0); };
const mid = async (page: Page, sel: string) => { const b = (await page.locator(sel).boundingBox())!; return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
async function pull(page: Page, from: { x: number; y: number }, dx: number, dy: number, drop = true): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(from.x + (dx * i) / 8, from.y + (dy * i) / 8);
  if (drop) await page.mouse.up();
  await settle(page);
}
async function finish(page: Page) {
  await page.locator('#collage-run').click();
  await expect(page.locator('body')).toHaveClass(/editing/);
  await settle(page);
  await fillsStage(page);
  return exportAs(page);
}

test('两张拼一张，拖分隔线调大小', async ({ page }) => {
  await startCollage(page, 2);
  await flat(page);
  const board = (await page.locator('#board').boundingBox())!;
  expect(Math.abs(board.width - board.height)).toBeLessThan(1.5);
  await pull(page, await mid(page, '.bar'), -board.width / 4, 0);
  await expect(page.locator('.bar')).toHaveAttribute('aria-valuenow', '25');
  await shot(page, '40-collage-2');
  const out = await finish(page);
  expect([out.w, out.h]).toEqual([1200, 1200]);
  expect(out.name).toBe('拼图-已修.png');
  // 左边 300 宽是第一张的正中间，右边 900 宽是第二张
  close(out.px(20, 10), RED, 12);
  close(out.px(280, 10), GREEN, 12);
  close(out.px(20, 1190), BLUE, 12);
  close(out.px(330, 10), RED, 12);
  close(out.px(1190, 10), GREEN, 12);
  close(out.px(330, 1190), BLUE, 12);
});

test('拖到另一格换位置，按钮也能换', async ({ page }) => {
  await startCollage(page, 2);
  await flat(page);
  const [a, b] = [await mid(page, '.cell >> nth=0'), await mid(page, '.cell >> nth=1')];
  await pull(page, a, b.x - a.x, b.y - a.y, false);
  await expect(page.locator('.cell').nth(1)).toHaveClass(/onto/);
  await shot(page, '41-collage-swap');
  await page.mouse.up();
  await page.locator('[data-multi="batch"]').click();
  await expect(page.locator('.shot .name').first()).toHaveText('2.png');
  await page.locator('[data-multi="collage"]').click();
  await page.locator('.cell').nth(0).click();
  await page.locator('#cell-swap').click();
  await page.locator('.cell').nth(1).click();
  await page.locator('[data-multi="batch"]').click();
  await expect(page.locator('.shot .name').first()).toHaveText('1.png');
});

test('格子里的图片能移动、缩放到整张可见，背景露出来', async ({ page }) => {
  await startCollage(page, 2);
  await flat(page);
  // 第一张往右拖，露出最左边的红色
  const board = (await page.locator('#board').boundingBox())!;
  await pull(page, await mid(page, '.cell >> nth=0'), board.width * 0.2, 0);
  await expect(page.locator('.cell').nth(0)).toHaveAttribute('aria-pressed', 'true');
  // 第二张缩到最小，上下填满后左右留空的地方是背景
  await page.locator('.cell').nth(1).click();
  await page.locator('#collage-bg [data-bg="#111111"]').click();
  const min = Number(await page.locator('#cell-zoom').getAttribute('min'));
  expect(min).toBe(100);
  await page.locator('.cell').nth(0).click();
  const min0 = Number(await page.locator('#cell-zoom').getAttribute('min'));
  expect(min0).toBe(31);
  await settle(page);
  await shot(page, '42-collage-pan');
  const moved = await finish(page);
  // 可见 250/800，中心从 0.5 移到 0.375 左右，原来绿色的地方变成红色
  close(moved.px(400, 10), RED, 12);
  await page.locator('#home').click();
  await page.locator('#open-collage').click();
  await expect(page.locator('.cell')).toHaveCount(2);
  await page.locator('.cell').nth(0).focus();
  if ((await page.locator('.cell').nth(0).getAttribute('aria-pressed')) !== 'true') await page.keyboard.press('Enter');
  await slide(page, '#cell-zoom', min0);
  const whole = await finish(page);
  // 左半边 1:2 的格子里放 800×500：宽占满，高度只占中间 31%，上下是背景
  const at = (x: number, y: number) => whole.px(Math.round(whole.w * x), Math.round(whole.h * y));
  expect([whole.w, whole.h]).toEqual([1600, 1600]);
  close(at(0.01, 0.01), [17, 17, 17, 255]);
  close(at(0.01, 0.99), [17, 17, 17, 255]);
  close(at(0.02, 0.36), RED, 12);
  close(at(0.48, 0.36), GREEN, 12);
  close(at(0.02, 0.64), BLUE, 12);
});

test('换布局、比例、间距、圆角和渐变背景', async ({ page }) => {
  await startCollage(page, 5);
  const count = await page.locator('#collage-layouts button').count();
  expect(count).toBe(10);
  for (let i = 0; i < count; i++) {
    await page.locator('#collage-layouts button').nth(i).click();
    await expect(page.locator('.cell')).toHaveCount(5);
    await expect(page.locator('.bar')).toHaveCount(4);
  }
  await page.locator('#collage-layouts button').nth(0).click();
  await page.locator('[data-collage-ratio="4:3"]').click();
  await slide(page, '#collage-gap', 20);
  await slide(page, '#collage-pad', 40);
  await slide(page, '#collage-radius', 40);
  await page.locator('#collage-bg [data-bg="sky"]').click();
  await settle(page);
  await shot(page, '43-collage-5');
  // 移除一张，布局跟着变成四张的
  await page.locator('.cell').nth(4).click();
  await page.locator('#cell-remove').click();
  await expect(page.locator('.cell')).toHaveCount(4);
  await settle(page);
  const out = await finish(page);
  expect(out.w / out.h).toBeCloseTo(4 / 3, 2);
  close(out.px(0, 0), [125, 211, 252, 255], 6);
  // 圆角外面是背景，不是图片
  const p = Math.round(out.w * 0.04);
  expect(out.px(p + 2, p + 2)[0]).toBeLessThan(160);
  close(out.px(p + Math.round(out.w * 0.06), p + Math.round(out.w * 0.06)), RED, 12);
});

test('键盘能调分隔线和图片', async ({ page }) => {
  await startCollage(page, 3);
  await page.locator('.bar').first().focus();
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight');
  await expect(page.locator('.bar').first()).toHaveAttribute('aria-valuenow', '60');
  await page.locator('.cell').nth(1).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.cell').nth(1)).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#cell-zoom')).toBeVisible();
  // 再点一次当前布局就恢复
  await page.locator('#collage-layouts button').first().click();
  await expect(page.locator('.bar').first()).toHaveAttribute('aria-valuenow', '50');
});

test('打不开的图片不影响拼图', async ({ page }) => {
  await startCollage(page, 2);
  await page.locator('#file').setInputFiles({ name: 'bad.png', mimeType: 'image/png', buffer: Buffer.from('x') });
  await expect(page.locator('#collage-bad')).toContainText('1 张');
  await expect(page.locator('.cell')).toHaveCount(2);
});

test('一屏放得下：拼图和完成按钮都看得见', async ({ page }) => {
  await startCollage(page, 9);
  await page.locator('[data-collage-ratio="9:16"]').click();
  await settle(page);
  const view = page.viewportSize()!;
  for (const sel of ['#board', '#cell-bar', '#collage-run']) {
    const b = (await page.locator(sel).boundingBox())!;
    expect(b.y, sel).toBeGreaterThanOrEqual(0);
    expect(b.y + b.height, sel).toBeLessThanOrEqual(view.height + 1);
    expect(b.x + b.width, sel).toBeLessThanOrEqual(view.width + 1);
  }
  const b = (await page.locator('#board').boundingBox())!;
  expect(b.height).toBeGreaterThan(220);
  await shot(page, '44-collage-9');
});

test('手机上双指缩放，单指移动', async ({ page }) => {
  test.skip(test.info().project.name !== 'android', '只有安卓环境能模拟多指触摸');
  await startCollage(page, 2);
  const c = await mid(page, '.cell >> nth=1');
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...xs: number[]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: xs.map((dx, id) => ({ x: c.x + dx, y: c.y, id })) });
  await touch('touchStart', -10);
  await touch('touchStart', -10, 10);
  for (let d = 12; d <= 20; d += 2) await touch('touchMove', -d, d);
  await touch('touchEnd');
  await settle(page);
  await expect(page.locator('.cell').nth(1)).toHaveAttribute('aria-pressed', 'true');
  const z = Number(await page.locator('#cell-zoom').inputValue());
  expect(z).toBeGreaterThan(170);
  expect(z).toBeLessThan(230);
  // 松手后还能正常点选和拖动
  await page.locator('.cell').nth(0).tap();
  await expect(page.locator('.cell').nth(0)).toHaveAttribute('aria-pressed', 'true');
});
