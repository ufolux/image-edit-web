import { expect, test, type Page } from '@playwright/test';
import { BLUE, GREEN, H, RED, W, close, drag, exportAs, makeTilted, noErrors, settle, shot, start, tool } from './helpers';

noErrors();

/** 一页正对着拍的纸：左边在阴影里，有几行字和一个红章。 */
async function makePage(page: Page): Promise<Buffer> {
  await page.goto('./');
  const b64 = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 900; c.height = 1200;
    const k = c.getContext('2d')!;
    k.fillStyle = '#e6dfcc'; k.fillRect(0, 0, 900, 1200);
    k.fillStyle = '#222';
    for (let y = 150; y < 1000; y += 50) k.fillRect(100, y, 600, 14);
    k.fillStyle = '#c0282c'; k.fillRect(600, 1040, 160, 100);
    const g = k.createLinearGradient(0, 0, 900, 0);
    g.addColorStop(0, 'rgba(0,0,0,.6)'); g.addColorStop(0.6, 'rgba(0,0,0,0)');
    k.fillStyle = g; k.fillRect(0, 0, 900, 1200);
    return c.toDataURL().split(',')[1];
  });
  return Buffer.from(b64, 'base64');
}

const slide = async (page: Page, id: string, v: number) => { await page.locator(id).fill(String(v)); await page.locator(id).dispatchEvent('change'); await settle(page); };

test('自动找到斜拍文件的四个角，直接拉正', async ({ page }) => {
  await page.goto('./');
  await start(page, await makeTilted(page));
  await tool(page, 'persp');
  await expect(page.locator('#scan-hint')).toContainText('已经找到');
  await shot(page, '50-found');
  await page.locator('#persp-apply').click();
  await settle(page);
  await expect(page.locator('#scan-look')).toBeVisible();
  await expect(page.locator('.quad-layer')).toBeHidden();
  const out = await exportAs(page);
  const YELLOW = [255, 255, 0, 255];
  for (const [fx, fy, color] of [[0.02, 0.02, RED], [0.47, 0.47, RED], [0.98, 0.02, GREEN], [0.53, 0.47, GREEN], [0.02, 0.98, BLUE], [0.47, 0.53, BLUE], [0.98, 0.98, YELLOW], [0.53, 0.53, YELLOW]] as const) {
    close(out.px(Math.round(out.w * fx), Math.round(out.h * fy)), [...color], 8);
  }
});

test('找不到边时给出提示，重置和重新找边都能用', async ({ page }) => {
  await page.goto('./');
  const plain = Buffer.from(await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 600; c.height = 400;
    const k = c.getContext('2d')!;
    k.fillStyle = '#9aa'; k.fillRect(0, 0, 600, 400);
    return c.toDataURL().split(',')[1];
  }), 'base64');
  await start(page, plain);
  await tool(page, 'persp');
  await expect(page.locator('#scan-hint')).toContainText('没找到');
  await page.locator('#persp-reset').click();
  await expect(page.locator('#scan-hint')).toHaveText('把四个角拖到文件或屏幕的四角。');
  await page.locator('#scan-find').click();
  await expect(page.locator('#scan-hint')).toContainText('没找到');
  await expect(page.locator('#persp-apply')).toBeEnabled();
});

test('扫描效果去掉阴影，写进导出的图片，能撤销', async ({ page }) => {
  await start(page, await makePage(page));
  await tool(page, 'persp');
  await page.locator('[data-scan-step="look"]').click();
  await page.locator('[data-scan="color"]').click();
  await settle(page);
  await shot(page, '51-color');
  let out = await exportAs(page);
  expect([out.w, out.h]).toEqual([900, 1200]);
  // 阴影里和亮处的纸都是白的，字是黑的，章还是红的
  for (const [x, y] of [[40, 600], [300, 185], [850, 600]] as const) expect(Math.min(...out.px(x, y))).toBeGreaterThan(235);
  for (const [x, y] of [[120, 607], [650, 607]] as const) expect(Math.max(...out.px(x, y).slice(0, 3))).toBeLessThan(60);
  const stamp = out.px(680, 1090);
  expect(stamp[0] - stamp[1]).toBeGreaterThan(120);

  await tool(page, 'persp');
  // 已经有扫描效果，再进来直接是效果这一步
  await expect(page.locator('#scan-look')).toBeVisible();
  await page.locator('[data-scan="bw"]').click();
  await slide(page, '#scan-strength', 80);
  await shot(page, '52-bw');
  out = await exportAs(page);
  for (const [x, y] of [[40, 600], [850, 600]] as const) expect(out.px(x, y)).toEqual([255, 255, 255, 255]);
  for (const [x, y] of [[120, 607], [650, 607], [680, 1090]] as const) expect(out.px(x, y)).toEqual([0, 0, 0, 255]);

  for (let i = 0; i < 3; i++) { await page.locator('#undo').click(); await settle(page); }
  await expect(page.locator('#undo')).toBeDisabled();
  close((await exportAs(page)).px(850, 600), [230, 223, 204, 255], 3);
});

test('扫描后的打码只含处理过的颜色', async ({ page }) => {
  await start(page, await makePage(page));
  await tool(page, 'redact');
  await drag(page, [100, 400], [700, 700], 900, 1200);
  await tool(page, 'persp');
  await page.locator('[data-scan-step="look"]').click();
  await page.locator('[data-scan="gray"]').click();
  await settle(page);
  const out = await exportAs(page);
  // 打码格子里字和纸混成浅灰，看不出字的位置，也没有原来的黄色
  const [r, g, b] = out.px(400, 557);
  expect(Math.abs(r - g) + Math.abs(g - b)).toBeLessThan(4);
  expect(r).toBeGreaterThan(90);
});

test('滤镜有小图、强度和暗角', async ({ page }) => {
  await start(page);
  await tool(page, 'adjust');
  await expect(page.locator('#presets button')).toHaveCount(14);
  // 小图里真的有内容，各滤镜的小图也不一样
  const looks = await page.locator('#presets canvas').evaluateAll((all) => all.map((c) => (c as HTMLCanvasElement).toDataURL()));
  expect(new Set(looks).size).toBe(14);
  await expect(page.locator('#amount-row')).toBeHidden();
  await page.locator('[data-preset="sunset"]').click();
  await settle(page);
  await expect(page.locator('#amount-row')).toBeVisible();
  await shot(page, '53-filter');
  const full = (await exportAs(page)).px(780, 490);
  expect(full[0] - full[2]).toBeGreaterThan(25);
  await tool(page, 'adjust');
  await slide(page, '#amount', 50);
  const half = (await exportAs(page)).px(780, 490);
  expect(half[2]).toBeGreaterThan(full[2] + 10);
  await tool(page, 'adjust');
  await slide(page, '#amount', 0);
  await slide(page, '#vignette', 70);
  await shot(page, '54-vignette');
  const out = await exportAs(page);
  expect([out.w, out.h]).toEqual([W, H]);
  expect(out.px(2, 2)[0]).toBeLessThan(140);
  close(out.px(W / 2 - 20, H / 2 - 20), RED, 2);
  await page.locator('#adjust-reset').click();
  expect((await exportAs(page)).px(2, 2)).toEqual(RED);
});

test('拖角时出现放大镜，放开就收起，键盘移动也有', async ({ page }) => {
  await page.goto('./');
  await start(page, await makeTilted(page));
  await tool(page, 'persp');
  const loupe = page.locator('.loupe');
  await expect(loupe).toBeHidden();
  const stage = (await page.locator('#stage').boundingBox())!;
  /** 放大镜里离中心 (dx, dy) 处的颜色，单位是半径 */
  const look = (dx: number, dy: number) => loupe.evaluate((el, [dx, dy]) => {
    const c = el as HTMLCanvasElement;
    return [...c.getContext('2d')!.getImageData(Math.round((c.width / 2) * (1 + dx)), Math.round((c.height / 2) * (1 + dy)), 1, 1).data];
  }, [dx, dy] as const);
  for (const i of [0, 1, 2, 3]) {
    const b = (await page.locator(`[data-corner="${i}"]`).boundingBox())!;
    const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await expect(loupe).toBeVisible();
    // 角的里面是文件的颜色，外面是灰色桌面
    const inward = [[0.5, 0.5], [-0.5, 0.5], [-0.5, -0.5], [0.5, -0.5]][i];
    close(await look(inward[0], inward[1]), [RED, GREEN, [255, 255, 0, 255], BLUE][i], 10);
    close(await look(-inward[0], -inward[1]), [119, 119, 119, 255], 10);
    await page.mouse.move(x + 6, y + 6, { steps: 3 });
    const at = (await loupe.boundingBox())!;
    // 完整露在画面里，不盖住手指
    expect(at.x >= stage.x && at.y >= stage.y && at.x + at.width <= stage.x + stage.width + 1 && at.y + at.height <= stage.y + stage.height + 1).toBe(true);
    expect(Math.hypot(at.x + at.width / 2 - x - 6, at.y + at.height / 2 - y - 6)).toBeGreaterThan(at.width / 2 + 15);
    if (i === 0) await shot(page, '55-loupe');
    await page.mouse.up();
    await expect(loupe).toBeHidden();
  }
  await page.locator('[data-corner="1"]').focus();
  await page.keyboard.press('ArrowLeft');
  await expect(loupe).toBeVisible();
  await page.locator('#persp-apply').click();
  await expect(loupe).toBeHidden();
});
