import { expect, test } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { settle, tool } from './helpers';

test('demo', async ({ page }) => {
  test.skip(!['chrome', 'iphone'].includes(test.info().project.name));
  mkdirSync('demo', { recursive: true });
  const n = test.info().project.name;
  await page.goto('./'); await page.locator('#file').setInputFiles({ name: 'a.jpg', mimeType: 'image/jpeg', buffer: readFileSync('e2e/doc.jpg') }); await expect(page.locator('body')).toHaveClass(/editing/); await settle(page);
  await tool(page, 'persp');
  for (const [k, i, dx, dy] of [['1', 2, 0, 0], ['2', 0, 0, 0], ['3', 3, -14, 8]] as const) {
    const b = (await page.locator(`[data-corner="${i}"]`).boundingBox())!;
    const [x, y] = [b.x + b.width / 2, b.y + b.height / 2];
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + dx, y + dy, { steps: 3 });
    await page.waitForTimeout(300); await page.screenshot({ path: `demo/${n}-${k}.png` }); await page.mouse.up();
  }
});
