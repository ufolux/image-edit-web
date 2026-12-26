import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';

export const W = 800;
export const H = 500;

/** 在页面里画一张测试图：左上红、右上绿、左下蓝、右下白，中间有几行字。 */
export async function makeImage(page: Page, type = 'image/png', w = W, h = H): Promise<Buffer> {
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

/** 一张斜着拍的“文件”：灰底上一个梯形，四块颜色按透视画出来。 */
export const DOC = [[200, 80], [600, 120], [700, 460], [80, 420]] as const;
export async function makeTilted(page: Page): Promise<Buffer> {
  const b64 = await page.evaluate(([w, h, q]) => {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const k = c.getContext('2d')!;
    k.fillStyle = '#777'; k.fillRect(0, 0, w, h);
    const poly = (color: string, p: number[][]) => { k.fillStyle = color; k.beginPath(); p.forEach(([x, y]) => k.lineTo(x, y)); k.fill(); };
    const [a, b, d, e] = q.map((p) => [...p]);
    // 对角线的交点就是文件的中心，过中心和灭点的线把它分成四块
    const cross = (p: number[], r: number[], s: number[], t: number[]) => {
      const n = (p[0] - r[0]) * (s[1] - t[1]) - (p[1] - r[1]) * (s[0] - t[0]);
      const m1 = p[0] * r[1] - p[1] * r[0], m2 = s[0] * t[1] - s[1] * t[0];
      return [(m1 * (s[0] - t[0]) - (p[0] - r[0]) * m2) / n, (m1 * (s[1] - t[1]) - (p[1] - r[1]) * m2) / n];
    };
    const mid = cross(a, d, b, e);
    const vx = cross(a, b, e, d), vy = cross(a, e, b, d);
    const top = cross(a, b, mid, vy), bottom = cross(e, d, mid, vy), left = cross(a, e, mid, vx), right = cross(b, d, mid, vx);
    poly('#ff0000', [a, top, mid, left]); poly('#00ff00', [top, b, right, mid]);
    poly('#0000ff', [left, mid, bottom, e]); poly('#ffff00', [mid, right, d, bottom]);
    return c.toDataURL().split(',')[1];
  }, [W, H, DOC as unknown as number[][]] as const);
  return Buffer.from(b64, 'base64');
}

/** 给 JPEG 塞一段 EXIF：方向 6（需要右转 90°），再加一个假的 GPS 标记串。 */
export function withExif(jpeg: Buffer): Buffer {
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

export const settle = (page: Page) => page.waitForTimeout(120);

export async function start(page: Page, buffer?: Buffer, name = '测试图.png', mimeType = 'image/png'): Promise<void> {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  (page as Page & { errors?: string[] }).errors = errors;
  await page.goto('./');
  await page.locator('#file').setInputFiles({ name, mimeType, buffer: buffer ?? (await makeImage(page, mimeType)) });
  await expect(page.locator('body')).toHaveClass(/editing/);
  await settle(page);
}

/** 图片坐标 → 屏幕坐标。画面按“适合窗口”居中显示。 */
export async function at(page: Page, x: number, y: number, w = W, h = H): Promise<{ x: number; y: number }> {
  const b = (await page.locator('#stage').boundingBox())!;
  const pad = Math.min(b.width, b.height) < 500 ? 16 : 40;
  const z = Math.min((b.width - pad * 2) / w, (b.height - pad * 2) / h, 4);
  return { x: b.x + (b.width - w * z) / 2 + x * z, y: b.y + (b.height - h * z) / 2 + y * z };
}

export async function drag(page: Page, from: [number, number], to: [number, number], w = W, h = H): Promise<void> {
  const a = await at(page, ...from, w, h);
  const b = await at(page, ...to, w, h);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  for (let i = 1; i <= 6; i++) await page.mouse.move(a.x + ((b.x - a.x) * i) / 6, a.y + ((b.y - a.y) * i) / 6);
  await page.mouse.up();
  await settle(page);
}

export const tool = async (page: Page, name: string) => { await page.locator(`[data-tool="${name}"]`).click(); await settle(page); };

export interface Out { w: number; h: number; bytes: Buffer; name: string; px: (x: number, y: number) => number[]; colors: (x: number, y: number, w: number, h: number) => number }

export async function exportAs(page: Page, format: 'png' | 'jpeg' | 'webp' = 'png'): Promise<Out> {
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

export const close = (a: number[], b: number[], tol = 6) => a.forEach((v, i) => expect(Math.abs(v - b[i]), `${a} 应接近 ${b}`).toBeLessThanOrEqual(tol));
/** 手机上画面缩小，手指落点取整会差一两个像素，所以在附近几个像素里找。 */
export function nearby(out: Out, x: number, y: number, color: number[], tol = 25): void {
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
export const RED = [255, 0, 0, 255], GREEN = [0, 255, 0, 255], BLUE = [0, 0, 255, 255];

export async function shot(page: Page, name: string): Promise<void> {
  mkdirSync('screenshots', { recursive: true });
  await page.screenshot({ path: `screenshots/${test.info().project.name}-${name}.png` });
}

/** 进编辑器后画布要铺满图片区，图片才会居中。 */
export async function fillsStage(page: Page): Promise<void> {
  const [a, b] = [(await page.locator('#stage').boundingBox())!, (await page.locator('#stage canvas').first().boundingBox())!];
  expect(Math.abs(a.width - b.width) + Math.abs(a.height - b.height), '画布没有铺满').toBeLessThan(2);
}

/** 每个测试结束时检查页面有没有报错。 */
export function noErrors(): void {
  test.afterEach(({ page }) => {
    expect((page as Page & { errors?: string[] }).errors ?? [], '页面不应有报错').toEqual([]);
  });
}
