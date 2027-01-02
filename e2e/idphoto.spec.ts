import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { close, makeImage, noErrors, settle, shot } from './helpers';

noErrors();

const LOCALES = ['en', 'zh-CN', 'zh-TW', 'es', 'fr', 'de', 'pt-BR', 'ru', 'ja', 'ko', 'ar', 'hi'];
// 这些人像是画出来的，不是真人：深浅肤色、短发、长发、蓬松头发、光头、侧光和有色背景
const face = (name: string) => readFileSync(new URL(`../tests/fixtures/faces/${name}.jpg`, import.meta.url));

async function openId(page: Page, query = ''): Promise<void> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  (page as Page & { errors?: string[] }).errors = errors;
  await page.goto(`./${query}`);
  await page.locator('#open-id').click();
  await expect(page.locator('body')).toHaveClass(/idphoto/);
}
const choose = async (page: Page, region: string, id: string) => {
  await page.locator('#id-region').selectOption(region);
  await page.locator('#id-doc').selectOption(id);
};
async function photo(page: Page, name: string): Promise<void> {
  await page.locator('#file').setInputFiles({ name: `${name}.jpg`, mimeType: 'image/jpeg', buffer: face(name) });
  await expect(page.locator('#id-stage')).toBeVisible();
  await expect(page.locator('#id-found')).toContainText('已经自动标好');
}
const goTo = (page: Page, step: string) => page.locator(`[data-id-step="${step}"]`).click();
async function save(page: Page): Promise<void> {
  await goTo(page, 'save');
  await expect(page.locator('#id-save')).toBeEnabled();
}
async function get(page: Page, button: string): Promise<{ bytes: Buffer; name: string; w: number; h: number; px: number[][] }> {
  const [dl] = await Promise.all([page.waitForEvent('download'), page.locator(button).click()]);
  const bytes = readFileSync(await dl.path());
  const img = await page.evaluate(async (b64) => {
    const im = new Image();
    im.src = `data:image/jpeg;base64,${b64}`;
    await im.decode();
    const c = document.createElement('canvas');
    c.width = im.naturalWidth; c.height = im.naturalHeight;
    const k = c.getContext('2d')!;
    k.drawImage(im, 0, 0);
    const at = (x: number, y: number) => [...k.getImageData(Math.round(x * (c.width - 1)), Math.round(y * (c.height - 1)), 1, 1).data];
    return { w: c.width, h: c.height, px: [at(0.03, 0.03), at(0.97, 0.03), at(0.35, 0.985)] };
  }, bytes.toString('base64'));
  return { bytes, name: dl.suggestedFilename(), ...img };
}

test('美国签证照：自动标线、检查，下载的尺寸、大小和颜色都对', async ({ page }) => {
  await openId(page);
  expect(new URL(page.url()).hash).toBe('#id-photo');
  await choose(page, 'US', 'us-visa-online');
  await expect(page.locator('#id-card')).toContainText('50–69%');
  await shot(page, '50-id-start');
  await photo(page, 'a-light');
  await settle(page);
  await shot(page, '51-id-head');
  await page.locator('#id-next').click();
  await expect(page.locator('#id-now')).toHaveClass(/good/);
  await settle(page);
  await shot(page, '52-id-frame');
  await page.locator('#id-next2').click();
  await expect(page.locator('#id-save')).toBeEnabled();
  await expect(page.locator('#id-checks .bad')).toHaveCount(0);
  await expect(page.locator('#id-checks .warn')).toHaveCount(0);
  await expect(page.locator('#id-look')).toContainText('不能戴眼镜');
  await shot(page, '53-id-save');
  const out = await get(page, '#id-save');
  expect([out.w, out.h]).toEqual([out.w, out.w]);
  expect(out.w).toBeGreaterThanOrEqual(600);
  expect(out.w).toBeLessThanOrEqual(1200);
  expect(out.bytes.length).toBeLessThanOrEqual(240 * 1024);
  expect(out.name).toBe(`us-visa-online_${out.w}x${out.w}.jpg`);
  // 背景和衣服的颜色没有被改
  close(out.px[0], [246, 246, 246, 255], 5);
  close(out.px[2], [60, 80, 110, 255], 12);
});

test('不同肤色、发型、光线和背景，提醒给得准', async ({ page }) => {
  await openId(page);
  await choose(page, 'US', 'us-visa-online');
  const warns = page.locator('#id-checks');
  for (const name of ['a-light', 'b-deep', 'c-mid']) {
    await photo(page, name);
    await save(page);
    await expect(warns.locator('.bad'), name).toHaveCount(0);
    await expect(warns, name).toContainText('背景颜色看起来合适');
    await expect(warns, name).toContainText('背景干净');
    await expect(warns, name).toContainText('两边脸亮度均匀');
    if (name === 'b-deep') await shot(page, '54-id-deep');
    // 头发高，美国签证的头高要算到头发顶，眼睛只能低一些；另外两张都合适
    if (name === 'b-deep') await expect(warns).toContainText('两眼高度是');
    else await expect(warns.locator('.warn'), name).toHaveCount(0);
  }
  await photo(page, 'd-side');
  await save(page);
  await expect(warns).toContainText('背景里有阴影');
  await photo(page, 'e-bald');
  await save(page);
  await expect(warns).toContainText('背景颜色看起来不对');
  // 蓬松的头发占满上角时，不会当成深色背景
  await choose(page, 'CN', 'cn-passport');
  await photo(page, 'b-deep');
  await save(page);
  await expect(warns).toContainText('头发被照片边切掉');
  await expect(warns).toContainText('背景颜色看起来合适');
});

test('中国护照照片压在 30 到 80 KB，文件里写着 300 dpi', async ({ page }) => {
  await openId(page);
  await choose(page, 'CN', 'cn-passport');
  await photo(page, 'c-mid');
  await save(page);
  const out = await get(page, '#id-save');
  expect([out.w, out.h]).toEqual([390, 567]);
  expect(out.bytes.length).toBeLessThanOrEqual(80 * 1024);
  expect(out.bytes.subarray(6, 10).toString('latin1')).toBe('JFIF');
  expect([out.bytes[13], out.bytes.readUInt16BE(14), out.bytes.readUInt16BE(16)]).toEqual([1, 300, 300]);
});

test('拖线、方向键和滑块，头部大小跟着变；露出空白时不能下载', async ({ page }) => {
  await openId(page);
  await choose(page, 'JP', 'jp-passport');
  await photo(page, 'a-light');
  const line = page.locator('[data-line="chin"]');
  const before = (await line.boundingBox())!;
  const x = before.x + before.width * 0.3;
  const y = before.y + 8;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await expect(page.locator('#id-stage .loupe')).toBeVisible();
  await page.mouse.move(x, y + 20, { steps: 4 });
  await settle(page);
  await shot(page, '55-id-loupe');
  await page.mouse.up();
  await expect(page.locator('#id-stage .loupe')).toBeHidden();
  const after = (await line.boundingBox())!;
  expect(Math.abs(after.y - before.y - 20)).toBeLessThan(2);
  await line.press('ArrowUp');
  expect((await line.boundingBox())!.y).toBeLessThan(after.y);
  await goTo(page, 'frame');
  await expect(page.locator('#id-now')).toHaveClass(/good/);
  await page.locator('#id-zoom').fill('0');
  await expect(page.locator('#id-now')).not.toHaveClass(/good/);
  await goTo(page, 'save');
  await expect(page.locator('#id-checks')).toContainText('照片边上不够');
  await expect(page.locator('#id-save')).toBeDisabled();
  await expect(page.locator('#id-sheet')).toBeDisabled();
  await goTo(page, 'frame');
  await page.locator('#id-auto').click();
  await expect(page.locator('#id-now')).toHaveClass(/good/);
  await page.locator('#id-tilt').fill('3');
  await expect(page.locator('#id-tilt-out')).toHaveText('3°');
  await save(page);
});

test('排版打印：相纸大小和张数都对', async ({ page }) => {
  await openId(page);
  await choose(page, 'GB', 'gb-passport-paper');
  await photo(page, 'a-light');
  await save(page);
  await expect(page.locator('#id-sheet')).toContainText('6 张');
  const out = await get(page, '#id-sheet');
  expect([out.w, out.h].sort((a, b) => a - b)).toEqual([1200, 1800]);
  expect(out.bytes.readUInt16BE(14)).toBe(300);
  expect(out.name).toBe('gb-passport-paper_4x6.jpg');
  close(out.px[0], [255, 255, 255, 255], 2);
});

test('要交原图的只检查；只收照相馆照片的说明原因', async ({ page }) => {
  await openId(page);
  await choose(page, 'GB', 'gb-passport-online');
  await page.locator('#file').setInputFiles({ name: 'a.jpg', mimeType: 'image/jpeg', buffer: face('a-light') });
  await expect(page.locator('#id-upchecks')).toContainText('1200 × 1600');
  await expect(page.locator('#id-save')).toBeHidden();
  await expect(page.locator('#id-steps')).toBeHidden();
  await shot(page, '56-id-upload');
  await choose(page, 'CA', 'ca-passport');
  await expect(page.locator('#id-stage')).toBeHidden();
  await expect(page.locator('#id-drop')).toBeHidden();
  await expect(page.locator('#id-card')).toContainText('照相馆');
  await shot(page, '57-id-studio');
  // 换回能做的，照片还在
  await choose(page, 'EU', 'eu-visa');
  await expect(page.locator('#id-stage')).toBeVisible();
});

test('没有脸的图也能用，只是要自己拖线；不联网也不上传', async ({ page }) => {
  const sent: string[] = [];
  page.on('request', (r) => { if (r.method() !== 'GET' || !new URL(r.url()).hostname.includes('localhost')) if (!/^(data|blob):/.test(r.url())) sent.push(`${r.method()} ${r.url()}`); });
  await openId(page);
  await choose(page, 'JP', 'jp-passport');
  await page.locator('#file').setInputFiles({ name: 'x.png', mimeType: 'image/png', buffer: await makeImage(page, 'image/png', 900, 1200) });
  await expect(page.locator('#id-found')).toContainText('没找到脸');
  await goTo(page, 'save');
  await expect(page.locator('#id-checks')).toContainText('没自动找到脸');
  expect(sent).toEqual([]);
});

test('网址能直接打开，回首页后照片不留着', async ({ page }) => {
  await page.goto('./#id-photo');
  await expect(page.locator('body')).toHaveClass(/idphoto/);
  await photo(page, 'a-light');
  await page.locator('#home').click();
  await expect(page.locator('.landing')).toBeVisible();
  expect(new URL(page.url()).hash).toBe('');
  await expect(page.locator('#draft')).toBeHidden();
  await page.locator('#open-id').click();
  await expect(page.locator('#id-stage')).toBeHidden();
  await expect(page.locator('#id-drop')).toBeVisible();
});

test('手机上双指缩放取景', async ({ page }) => {
  test.skip(test.info().project.name !== 'android', '只有安卓环境能模拟多指触摸');
  await openId(page);
  await choose(page, 'JP', 'jp-passport');
  await photo(page, 'a-light');
  await goTo(page, 'frame');
  const b = (await page.locator('#id-canvas').boundingBox())!;
  const c = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...xs: number[]) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: xs.map((dx, id) => ({ x: c.x + dx, y: c.y, id })) });
  await touch('touchStart', -20);
  await touch('touchStart', -20, 20);
  for (let d = 22; d <= 30; d += 2) await touch('touchMove', -d, d);
  await touch('touchEnd');
  await settle(page);
  expect(Number(await page.locator('#id-zoom').inputValue())).toBeGreaterThan(65);
  await expect(page.locator('#id-now')).not.toHaveClass(/good/);
});

test('12 种语言的证件照页面都不溢出', async ({ page }) => {
  test.setTimeout(150_000);
  const problems: string[] = [];
  const check = async (where: string) => {
    const bad = await page.evaluate(() => {
      const out: string[] = [];
      if (document.documentElement.scrollWidth > innerWidth) out.push('页面横向溢出');
      const panel = document.querySelector<HTMLElement>('.id-panel')!;
      if (panel.scrollWidth > panel.clientWidth + 1) out.push('面板横向溢出');
      for (const e of document.querySelectorAll<HTMLElement>('.id-view button:not(.id-line), .id-view select')) {
        const r = e.getBoundingClientRect();
        if (!r.width) continue;
        if (r.left < -1 || r.right > innerWidth + 1) out.push(`${e.id || e.textContent} 超出屏幕`);
        if (e.tagName === 'BUTTON' && e.scrollWidth > e.clientWidth + 1) out.push(`${e.id || e.textContent} 文字溢出`);
      }
      return out;
    });
    problems.push(...bad.map((b) => `${where}: ${b}`));
  };
  for (const code of LOCALES) {
    await openId(page, `?lang=${code}`);
    await choose(page, 'DE', 'de-passport-abroad');
    await check(`${code} 开始`);
    await page.locator('#file').setInputFiles({ name: 'a.jpg', mimeType: 'image/jpeg', buffer: face('a-light') });
    await expect(page.locator('#id-stage')).toBeVisible();
    for (const step of ['head', 'frame', 'save']) {
      await goTo(page, step);
      if (step === 'save') await expect(page.locator('#id-save')).toBeEnabled();
      await check(`${code} ${step}`);
      if (['ar', 'de'].includes(code)) { await settle(page); await shot(page, `58-${code}-${step}`); }
    }
  }
  expect(problems).toEqual([]);
});
