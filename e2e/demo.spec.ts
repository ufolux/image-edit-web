import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { settle, tool } from './helpers';

test('demo', async ({ page, browser, isMobile }) => {
  test.skip(!['chrome', 'iphone'].includes(test.info().project.name));
  mkdirSync('demo', { recursive: true });
  const n = test.info().project.name;
  const mk = async (html: string, w: number, h: number) => { const p = await browser.newPage({ viewport: { width: w, height: h }, locale: 'zh-CN', isMobile: false, deviceScaleFactor: 1, hasTouch: false }); await p.setContent(html); const b = await p.screenshot(); await p.close(); return b; };
  const rows = ['确认第二季度的产品目标', '整理用户反馈，列出前三项', '下周三前完成首页改版', '准备五月的发布说明'].map((t, i) => `<p>${i + 1}. ${t}</p>`).join('');
  const doc = await mk(`<body style="margin:0;height:750px;background:linear-gradient(120deg,#8a6a4c,#5f4630);perspective:900px;font-family:sans-serif;overflow:hidden"><div style="position:absolute;left:330px;top:70px;width:520px;height:600px;background:#fdfcf8;padding:46px;box-sizing:border-box;transform:rotateX(38deg) rotateZ(-14deg);box-shadow:0 30px 60px #0008;font-size:26px;color:#222"><h1 style="margin:0 0 20px;font-size:44px">会议纪要</h1>${rows}<hr><p style="color:#777">4 月 8 日 · 项目组</p></div></body>`, 1200, 750);
  const card = (c: string, a: string, b: string) => `<div style="flex:1;background:#fff;border:1px solid #e3e8ef;border-radius:12px;padding:20px"><div style="color:#64748b;font-size:18px">${a}</div><div style="font-size:40px;font-weight:700;color:${c}">${b}</div></div>`;
  const app = await mk(`<body style="margin:0;font-family:sans-serif;background:#f8fafc;color:#0f172a"><div style="background:#fff;border-bottom:1px solid #e3e8ef;padding:20px 32px;font-size:26px;font-weight:700">本周数据</div><div style="padding:32px;display:flex;gap:20px">${card('#0f766e', '访问', '12,480')}${card('#4f46e5', '新用户', '862')}${card('#b45309', '转化率', '6.9%')}</div><div style="margin:0 32px;height:300px;background:#fff;border:1px solid #e3e8ef;border-radius:12px;display:flex;align-items:flex-end;gap:26px;padding:24px;box-sizing:border-box">${[40, 55, 48, 70, 62, 88, 96].map((v) => `<div style="flex:1;height:${v}%;background:#5eead4;border-radius:8px 8px 0 0"></div>`).join('')}</div></body>`, 1100, 620);
  const open = async (buffer: Buffer) => { await page.goto('./'); await page.locator('#file').setInputFiles({ name: 'a.png', mimeType: 'image/png', buffer }); await expect(page.locator('body')).toHaveClass(/editing/); await settle(page); };
  const at = async (x: number, y: number, w: number, h: number) => { const b = (await page.locator('#stage').boundingBox())!; const pad = Math.min(b.width, b.height) < 500 ? 16 : 40; const z = Math.min((b.width - pad * 2) / w, (b.height - pad * 2) / h, 4); return { x: b.x + (b.width - w * z) / 2 + x * z, y: b.y + (b.height - h * z) / 2 + y * z }; };
  const mv = async (a: { x: number; y: number }, b: { x: number; y: number }) => { await page.mouse.move(a.x, a.y); await page.mouse.down(); for (let i = 1; i <= 6; i++) await page.mouse.move(a.x + (b.x - a.x) * i / 6, a.y + (b.y - a.y) * i / 6); await page.mouse.up(); await settle(page); };
  await open(doc);
  // 文件四角的位置从图里算：和上面的 CSS 变换一致
  const qp = await browser.newPage({ viewport: { width: 1200, height: 750 }, isMobile: false, deviceScaleFactor: 1, hasTouch: false });
  const q = await qp.evaluate(() => { const d = document.createElement('div'); d.innerHTML = '<div style="position:fixed;left:0;top:0;width:1200px;height:750px;perspective:900px;visibility:hidden"><div style="position:absolute;left:330px;top:70px;width:520px;height:600px;transform:rotateX(38deg) rotateZ(-14deg)">' + ['left:0;top:0', 'right:0;top:0', 'right:0;bottom:0', 'left:0;bottom:0'].map((s) => `<i style="position:absolute;width:1px;height:1px;${s}"></i>`).join('') + '</div></div>'; document.body.append(d); const r = [...d.querySelectorAll('i')].map((e) => { const b = e.getBoundingClientRect(); return [b.x, b.y]; }); d.remove(); return r; });
  await qp.close();
  await tool(page, 'persp');
  for (const [i, [x, y]] of q.entries()) { const b = (await page.locator(`[data-corner="${i}"]`).boundingBox())!; await mv({ x: b.x + b.width / 2, y: b.y + b.height / 2 }, await at(x, y, 1200, 750)); }
  await page.screenshot({ path: `demo/${n}-1.png` });
  await page.locator('#persp-apply').click(); await settle(page);
  await page.screenshot({ path: `demo/${n}-2.png` });
  await open(app);
  await tool(page, 'sticker');
  await page.locator('[data-sticker]').first().waitFor();
  const c = await at(550, 310 - 20, 1100, 620);
  for (const [k, x, y] of [['num', 330, 130], ['num', 680, 130], ['party-popper', 960, 330]] as const) {
    await page.locator(k === 'num' ? '#sticker-number' : `[data-sticker="${k}"]`).click(); await settle(page);
    await mv({ x: c.x, y: c.y + 14 }, await at(x, y, 1100, 620));
  }
  await page.screenshot({ path: `demo/${n}-3.png` });
  await tool(page, 'frame');
  await page.locator('[data-bg="sky"]').click(); await settle(page);
  await page.screenshot({ path: `demo/${n}-4.png` });
  void isMobile;
});
