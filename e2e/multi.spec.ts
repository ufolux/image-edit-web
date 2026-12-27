import { expect, test, type Page } from '@playwright/test';
import { unzipSync } from 'fflate';
import { readFileSync } from 'node:fs';
import { BLUE, GREEN, H, RED, W, close, drag, exportAs, fillsStage, makeImage, nearby, noErrors, settle, shot, start, tool } from './helpers';

noErrors();

// 和 src/i18n/index.ts 的 LOCALES 一致
const LOCALES = ['en', 'zh-CN', 'zh-TW', 'es', 'fr', 'de', 'pt-BR', 'ru', 'ja', 'ko', 'ar', 'hi'];
const heic = readFileSync(new URL('../tests/fixtures/quad.heic', import.meta.url));

async function startMulti(page: Page, extra: { name: string; mimeType: string; buffer: Buffer }[] = []): Promise<void> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  (page as Page & { errors?: string[] }).errors = errors;
  await page.goto('./');
  await page.locator('#file').setInputFiles([
    { name: '横图.png', mimeType: 'image/png', buffer: await makeImage(page) },
    { name: '横图.jpg', mimeType: 'image/jpeg', buffer: await makeImage(page, 'image/jpeg', 300, 600) },
    ...extra,
  ]);
  await expect(page.locator('body')).toHaveClass(/multi/);
  await expect(page.locator('.shot .pic canvas')).toHaveCount(2 + extra.filter((f) => !f.name.startsWith('bad')).length);
}

/** 读出图片的宽高和某一点的颜色。 */
const inspect = (page: Page, bytes: Uint8Array, type: string, x: number, y: number) => page.evaluate(async ([b64, type, x, y]) => {
  const im = new Image();
  im.src = `data:${type};base64,${b64}`;
  await im.decode();
  const c = document.createElement('canvas');
  c.width = im.naturalWidth; c.height = im.naturalHeight;
  const k = c.getContext('2d')!;
  k.drawImage(im, 0, 0);
  return { w: c.width, h: c.height, px: [...k.getImageData(x, y, 1, 1).data] };
}, [Buffer.from(bytes).toString('base64'), type, x, y] as const);

test('键盘也能打开选图窗口', async ({ page }) => {
  await page.goto('./');
  for (const key of ['Enter', 'Space']) {
    await page.locator('#drop').focus();
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.keyboard.press(key)]);
    expect(chooser.isMultiple()).toBe(true);
    await chooser.setFiles([]);
  }
});

test('批量缩小、转 JPG、加水印，打包下载', async ({ page }) => {
  await startMulti(page, [{ name: 'IMG_1.HEIC', mimeType: '', buffer: heic }, { name: 'bad.png', mimeType: 'image/png', buffer: Buffer.from('x') }]);
  await expect(page.locator('.shot .error-text')).toContainText('打不开');
  await page.locator('#batch-size').selectOption('long');
  await page.locator('#batch-value').fill('200');
  await page.locator('[data-batch-format="jpeg"]').click();
  await page.locator('#mark').fill('水印');
  await page.locator('#mark-pos').selectOption('c');
  await page.locator('#mark-opacity').fill('100');
  await page.locator('#batch-run').click();
  await expect(page.locator('#batch-status')).toContainText('已完成 3 张');
  await shot(page, '20-batch');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#batch-zip').click()]);
  expect(dl.suggestedFilename()).toBe('图片.zip');
  const files = unzipSync(readFileSync(await dl.path()));
  expect(Object.keys(files)).toEqual(['横图.jpg', '横图 (2).jpg', 'IMG_1.jpg']);
  const a = await inspect(page, files['横图.jpg'], 'image/jpeg', 8, 8);
  expect([a.w, a.h]).toEqual([200, 125]);
  close(a.px, RED, 14);
  const b = await inspect(page, files['横图 (2).jpg'], 'image/jpeg', 92, 8);
  expect([b.w, b.h]).toEqual([100, 200]);
  close(b.px, GREEN, 14);
  const c = await inspect(page, files['IMG_1.jpg'], 'image/jpeg', 8, 117);
  expect([c.w, c.h]).toEqual([200, 125]);
  close(c.px, BLUE, 16);
  // 改了选项要重新处理
  await page.locator('#batch-value').fill('100');
  await expect(page.locator('#batch-zip')).toBeHidden();
  await expect(page.locator('#batch-run')).toBeEnabled();
});

test('铺满水印写进图片', async ({ page }) => {
  await startMulti(page);
  await page.locator('.shot .remove').nth(1).click();
  await page.locator('#mark').fill('Sample');
  await page.locator('#mark-pos').selectOption('tile');
  await page.locator('#batch-run').click();
  await expect(page.locator('#batch-zip')).toBeVisible();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#batch-zip').click()]);
  expect(dl.suggestedFilename()).toBe('横图.png');
  const colors = await page.evaluate(async (b64) => {
    const im = new Image();
    im.src = `data:image/png;base64,${b64}`;
    await im.decode();
    const c = document.createElement('canvas');
    c.width = im.width; c.height = im.height;
    const k = c.getContext('2d')!;
    k.drawImage(im, 0, 0);
    // 四个角落附近都应该有水印
    return [[0, 0], [600, 0], [0, 350]].map(([x, y]) => new Set(new Uint32Array(k.getImageData(x, y, 200, 150).data.buffer)).size);
  }, readFileSync(await dl.path()).toString('base64'));
  for (const n of colors) expect(n).toBeGreaterThan(10);
});

test('调整顺序后拼长图，接着编辑和导出', async ({ page }) => {
  await startMulti(page);
  await page.locator('[data-multi="stitch"]').click();
  await expect(page.locator('#stitch-preview')).toBeVisible();
  await page.locator('.shot .down').first().click();
  await expect(page.locator('.shot .name').first()).toHaveText('横图.jpg');
  await shot(page, '21-stitch');
  await page.locator('#stitch-run').click();
  await expect(page.locator('body')).toHaveClass(/editing/);
  await settle(page);
  await fillsStage(page);
  await shot(page, '22-stitched');
  const out = await exportAs(page);
  // 统一到最宽的 800：300×600 → 800×1600，接着 800×500
  expect([out.w, out.h]).toEqual([800, 2100]);
  close(out.px(10, 10), RED, 12);
  close(out.px(10, 1590), BLUE, 12);
  close(out.px(10, 1610), RED, 12);
  close(out.px(10, 2090), BLUE, 12);
  expect(out.name).toBe('长图-已修.png');
});

test('打开 HEIC 照片', async ({ page }) => {
  await start(page, heic, 'IMG_0002.HEIC', '');
  const out = await exportAs(page, 'jpeg');
  expect([out.w, out.h]).toEqual([320, 200]);
  close(out.px(40, 40), RED, 16);
  close(out.px(280, 40), GREEN, 16);
  close(out.px(40, 160), BLUE, 16);
  expect(out.name).toBe('IMG_0002-已修.jpg');
});

test('没改完的图片能接着改，导出后草稿就删掉', async ({ page }) => {
  await start(page);
  await tool(page, 'rect');
  await page.locator('[data-color="#111111"]').click();
  await drag(page, [100, 60], [300, 200]);
  await page.locator('#home').click();
  await expect(page.locator('#draft')).toBeVisible();
  await shot(page, '23-draft');
  await page.reload();
  await page.locator('#draft-open').click();
  await expect(page.locator('body')).toHaveClass(/editing/);
  await settle(page);
  nearby(await exportAs(page), 100, 130, [17, 17, 17, 255]);
  await page.locator('#undo').click();
  await settle(page);
  expect((await exportAs(page)).px(100, 130)).toEqual(RED);
  await page.locator('#home').click();
  await expect(page.locator('h1')).toBeVisible();
  await page.waitForTimeout(300);
  await expect(page.locator('#draft')).toBeHidden();
});

test('意外刷新也不丢，草稿能删除，看别的图片不影响草稿', async ({ page }) => {
  await start(page);
  await tool(page, 'crop');
  await page.locator('#flip-x').click();
  // 等自动保存
  await page.waitForTimeout(1500);
  page.on('dialog', (d) => void d.accept());
  await page.reload();
  await expect(page.locator('#draft')).toBeVisible();
  // 打开另一张，不改就导出，旧草稿还在
  await page.locator('#file').setInputFiles({ name: 'b.png', mimeType: 'image/png', buffer: await makeImage(page, 'image/png', 200, 200) });
  await expect(page.locator('body')).toHaveClass(/editing/);
  await exportAs(page);
  await page.locator('#home').click();
  await expect(page.locator('#draft')).toBeVisible();
  await page.locator('#draft-delete').click();
  await expect(page.locator('#draft')).toBeHidden();
  await page.reload();
  await page.waitForTimeout(300);
  await expect(page.locator('#draft')).toBeHidden();
});

test('12 种语言的首页、编辑器和多图页都不溢出', async ({ page }) => {
  test.setTimeout(180_000);
  const buffer = await (async () => { await page.goto('./'); return makeImage(page); })();
  const file = (name: string) => ({ name, mimeType: 'image/png', buffer });
  const problems: string[] = [];
  const check = async (code: string, where: string) => {
    const bad = await page.evaluate(() => {
      const out: string[] = [];
      if (document.documentElement.scrollWidth > innerWidth) out.push('页面横向溢出');
      for (const el of document.querySelectorAll<HTMLElement>('button, h1, .panel, .top')) {
        const r = el.getBoundingClientRect();
        if (!r.width || el.closest('.scroll, .tools')) continue;
        if (r.left < -1 || r.right > innerWidth + 1) out.push(`${el.id || el.className || el.tagName} 超出屏幕`);
        if (el.tagName === 'BUTTON' && el.scrollWidth > el.clientWidth + 1) out.push(`${el.id || el.textContent} 文字溢出`);
      }
      for (const el of document.querySelectorAll<HTMLElement>('.tools button')) {
        if (el.getBoundingClientRect().width && el.scrollWidth > el.clientWidth + 1) out.push(`${el.textContent} 文字溢出`);
      }
      return out;
    });
    problems.push(...bad.map((b) => `${code} ${where}: ${b}`));
  };
  for (const code of LOCALES) {
    await page.goto(`./?lang=${code}`);
    expect(await page.evaluate(() => [document.documentElement.lang, document.documentElement.dir])).toEqual([code, code === 'ar' ? 'rtl' : 'ltr']);
    await check(code, '首页');
    if (['ar', 'de'].includes(code)) await shot(page, `30-${code}-home`);
    await page.locator('#file').setInputFiles(file('a.png'));
    await expect(page.locator('body')).toHaveClass(/editing/);
    for (const name of ['select', 'crop', 'persp', 'adjust', 'sticker', 'redact', 'frame', 'resize']) {
      await page.locator(`[data-tool="${name}"]`).click();
      await check(code, name);
      if (name === 'persp') {
        await page.locator('[data-scan-step="look"]').click();
        await page.locator('[data-scan="gray"]').click();
        await check(code, '扫描效果');
        if (['ar', 'de'].includes(code)) { await settle(page); await shot(page, `31-${code}-scan-look`); }
      }
      if (name === 'adjust') {
        await page.locator('[data-preset="teal"]').click();
        await check(code, '滤镜');
        const cut = await page.locator('#presets span').evaluateAll((all) => all.filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline').map((e) => e.textContent));
        problems.push(...cut.map((c) => `${code} 滤镜名 ${c} 溢出`));
      }
      if (['ar', 'de'].includes(code) && ['persp', 'adjust', 'sticker', 'frame'].includes(name)) { await settle(page); await shot(page, `31-${code}-${name}`); }
    }
    await page.locator('#home').click();
    // 有改动时先存草稿再回首页，要等它走完
    await expect(page.locator('body')).not.toHaveClass(/editing/);
    await page.locator('#file').setInputFiles([file('a.png'), file('b.png')]);
    await expect(page.locator('.shot .pic canvas')).toHaveCount(2);
    await page.locator('#mark').fill('x');
    await check(code, '批量');
    if (code === 'ar') await shot(page, '32-ar-multi');
    await page.locator('[data-multi="stitch"]').click();
    await check(code, '拼长图');
    await page.locator('[data-multi="collage"]').click();
    await check(code, '拼图');
    await page.locator('.cell').first().click();
    await check(code, '拼图选中');
    if (['ar', 'de'].includes(code)) { await settle(page); await shot(page, `33-${code}-collage`); }
  }
  expect(problems).toEqual([]);
});

test('从右到左的语言里，裁剪和画图位置不变', async ({ page }) => {
  await start(page);
  await page.evaluate(() => { const s = document.querySelector<HTMLSelectElement>('#lang')!; s.value = 'ar'; s.dispatchEvent(new Event('change')); });
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await settle(page);
  await tool(page, 'rect');
  await page.locator('[data-color="#111111"]').click();
  await drag(page, [100, 60], [300, 200]);
  await tool(page, 'crop');
  await drag(page, [W, H], [W / 2, H / 2]);
  await page.locator('#crop-apply').click();
  await settle(page);
  const out = await exportAs(page);
  expect(Math.abs(out.w - W / 2)).toBeLessThanOrEqual(3);
  nearby(out, 100, 130, [17, 17, 17, 255]);
});
