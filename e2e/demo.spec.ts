import { expect, test } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { settle, tool } from './helpers';

test('demo', async ({ page }) => {
  test.skip(!['chrome', 'iphone'].includes(test.info().project.name));
  mkdirSync('demo', { recursive: true });
  const n = test.info().project.name;
  const open = async (f: string) => { await page.goto('./'); await page.locator('#file').setInputFiles({ name: 'a.jpg', mimeType: 'image/jpeg', buffer: readFileSync(f) }); await expect(page.locator('body')).toHaveClass(/editing/); await settle(page); };
  const snap = async (k: string) => { await page.waitForTimeout(400); await page.screenshot({ path: `demo/${n}-${k}.png` }); };
  await open('e2e/doc.jpg');
  await snap('0');
  await tool(page, 'persp'); await snap('1');
  await page.locator('#persp-apply').click(); await snap('2');
  await page.locator('[data-scan="color"]').click(); await snap('3');
  await page.locator('[data-scan="bw"]').click(); await snap('4');
  await open('e2e/photo.jpg');
  await tool(page, 'adjust'); await snap('5');
  await page.locator('[data-preset="sunset"]').click(); await snap('6');
  await page.locator('[data-preset="film"]').click(); await page.locator('#vignette').fill('45'); await page.locator('.editor .panel').evaluate((e) => { e.scrollTop = 0; }); await snap('7');
});
