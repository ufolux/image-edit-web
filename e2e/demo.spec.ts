import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { settle } from './helpers';

test('demo', async ({ page, browser }) => {
  test.skip(!['chrome', 'iphone'].includes(test.info().project.name));
  mkdirSync('demo', { recursive: true });
  const n = test.info().project.name;
  const mk = async (svg: string, w: number, h: number) => { const p = await browser.newPage({ viewport: { width: w, height: h }, isMobile: false, deviceScaleFactor: 1, hasTouch: false }); await p.setContent(`<body style="margin:0"><svg width="${w}" height="${h}" viewBox="0 0 1000 700" preserveAspectRatio="xMidYMid slice">${svg}</svg></body>`); const b = await p.screenshot(); await p.close(); return b; };
  const sky = (id: string, a: string, b: string) => `<defs><linearGradient id="${id}" x2="0" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect x="-500" y="-700" width="2000" height="2100" fill="${a}"/><rect x="-500" width="2000" height="700" fill="url(#${id})"/>`;
  const art: [string, number, number][] = [
    [sky('a', '#fb923c', '#fde68a') + '<circle cx="640" cy="330" r="80" fill="#fff7ed"/><path d="M-500 700V480L150 300 330 440 520 260 800 470 1000 380 1500 560V1400H-500z" fill="#7c2d12"/><path d="M-500 1400V600Q300 480 700 590T1500 560V1400z" fill="#431407"/>', 1200, 840],
    [sky('b', '#38bdf8', '#e0f2fe') + '<rect x="-500" y="400" width="2000" height="1000" fill="#0369a1"/><path d="M-500 560q100-40 200 0t200 0 200 0 200 0 200 0 200 0 200 0 200 0V1400H-500z" fill="#075985"/><path d="M430 420h200l-40 60H470zM530 200v210h110z" fill="#fff"/><path d="M520 230v180h-80z" fill="#fda4af"/>', 900, 1200],
    [sky('c', '#bbf7d0', '#f0fdf4') + [[120, 1], [300, 1.4], [500, 1.1], [690, 1.5], [880, 1.2]].map(([x, k]) => `<path d="M${x} ${640 - 400 * k}l${110 * k} ${220 * k}h-${50 * k}l${90 * k} ${180 * k}h-${300 * k}l${90 * k}-${180 * k}h-${50 * k}z" fill="#15803d"/>`).join('') + '<rect x="-500" y="620" width="2000" height="800" fill="#14532d"/>', 1200, 900],
    [sky('d', '#1e1b4b', '#7c3aed') + '<circle cx="760" cy="150" r="60" fill="#fef9c3"/>' + [[40, 300], [170, 420], [310, 250], [450, 480], [600, 340], [740, 450], [880, 280]].map(([x, h]) => `<rect x="${x}" y="${700 - h}" width="120" height="${h + 700}" fill="#0f172a"/>` + [0, 1, 2].map((i) => `<rect x="${x + 18}" y="${730 - h + i * 60}" width="26" height="30" fill="#fde047"/><rect x="${x + 72}" y="${730 - h + i * 60}" width="26" height="30" fill="#fbbf24"/>`).join('')).join(''), 1000, 1000],
    [sky('e', '#fdf2f8', '#fbcfe8') + [[250, 330, '#ec4899'], [520, 240, '#f43f5e'], [760, 380, '#a855f7']].map(([x, y, c]) => `<rect x="${Number(x) - 6}" y="${y}" width="12" height="900" fill="#16a34a"/>` + [0, 60, 120, 180, 240, 300].map((r) => `<ellipse cx="${x}" cy="${Number(y) - 65}" rx="38" ry="65" fill="${c}" transform="rotate(${r} ${x} ${y})"/>`).join('') + `<circle cx="${x}" cy="${y}" r="34" fill="#fde047"/>`).join(''), 1200, 800],
  ];
  await page.goto('./');
  await page.locator('#open-collage').click();
  const files = [];
  for (const [i, [s, w, h]] of art.entries()) files.push({ name: `${i}.png`, mimeType: 'image/png', buffer: await mk(s, w, h) });
  await page.locator('#file').setInputFiles(files);
  await expect(page.locator('.cell')).toHaveCount(5);
  await settle(page);
  await page.screenshot({ path: `demo/${n}-1.png` });
  await page.locator('[data-collage-ratio="4:3"]').click();
  await page.locator('#collage-layouts button').nth(4).click();
  const b = (await page.locator('.bar.row').first().boundingBox())!;
  const c = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  await page.mouse.move(c.x, c.y); await page.mouse.down();
  await page.mouse.move(c.x - 20, c.y); await page.mouse.move(c.x - (n === 'chrome' ? 90 : 40), c.y); await page.mouse.up();
  await page.locator('.cell').nth(1).click(); await settle(page);
  await page.screenshot({ path: `demo/${n}-2.png` });
  await page.locator('.cell').nth(1).click();
  for (const [k, v] of [['gap', 22], ['pad', 40], ['radius', 24]] as const) await page.locator(`#collage-${k}`).fill(String(v));
  await page.locator('#collage-bg [data-bg="dusk"]').click(); await settle(page);
  await page.screenshot({ path: `demo/${n}-3.png` });
  await page.locator('#collage-run').click();
  await expect(page.locator('body')).toHaveClass(/editing/); await settle(page); await settle(page);
  await page.screenshot({ path: `demo/${n}-4.png` });
});
