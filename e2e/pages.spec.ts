import { expect, test } from '@playwright/test';
import { makeImage, noErrors, shot } from './helpers';

noErrors();

const meta = (sel: string, attr: string) => `document.querySelector('${sel}')?.getAttribute('${attr}')`;

test('固定语言的网址不跟浏览器语言走，换语言时地址跟着换', async ({ page }) => {
  await page.goto('./ja/');
  await expect(page).toHaveTitle(/かんたん画像編集/);
  expect(await page.evaluate(() => document.documentElement.lang)).toBe('ja');
  expect(await page.evaluate(meta('link[rel=canonical]', 'href'))).toBe('https://skyfly.xyz/image-edit-web/ja/');
  await page.locator('#lang').selectOption('de');
  await expect(page).toHaveURL(/\/image-edit-web\/de\/$/);
  await page.reload();
  await expect(page).toHaveTitle(/Bild-Schnellkorrektur/);
  await page.locator('#langs a[lang="en"]').click();
  await expect(page).toHaveURL(/\/image-edit-web\/$/);
  await expect(page).toHaveTitle(/Quick Image Fix/);
});

test('不带语言前缀的网址：内容是英文写的，真人看到自己的语言', async ({ page, request }) => {
  const html = await (await request.get('./')).text();
  expect(html).toContain('<html lang="en"');
  expect(html).toContain('Fix one image and send it');
  await page.goto('./');
  await expect(page.locator('h1')).toHaveText('改一张图，马上发出去');
  await expect(page).toHaveTitle(/图片快修/);
});

test('证件照有自己的网址，回首页后地址也回首页', async ({ page }) => {
  await page.goto('./zh-cn/id-photo/');
  await expect(page.locator('#id-region option')).not.toHaveCount(0);
  await expect(page).toHaveTitle(/证件照在线制作/);
  await shot(page, '80-id-page');
  await page.locator('#home').click();
  await expect(page.locator('.landing')).toBeVisible();
  await expect(page).toHaveURL(/\/image-edit-web\/zh-cn\/$/);
  await expect(page).toHaveTitle(/在线图片编辑/);
});

test('拼图的网址：有自己的标题，选图后直接进拼图', async ({ page }) => {
  await page.goto('./collage/');
  await expect(page.locator('h1')).toHaveText('在线拼图：多张照片拼成一张');
  await shot(page, '81-collage-page');
  const buffer = await makeImage(page);
  await page.locator('#file').setInputFiles(['a', 'b'].map((n) => ({ name: `${n}.png`, mimeType: 'image/png', buffer })));
  await expect(page.locator('body')).toHaveClass(/multi/);
  await expect(page.locator('#board-wrap')).toBeVisible();
});
