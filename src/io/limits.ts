/**
 * 画布大小上限。旧版 iOS Safari 的单张画布不能超过 4096×4096（约 1678 万像素），
 * 超过后会画不出来，所以苹果移动设备按这个值限制，其他设备放宽到 5000 万像素。
 */
const ua = navigator.userAgent;
const appleMobile = /iP(hone|ad|od)/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
const smallDevice = appleMobile || matchMedia('(pointer: coarse)').matches;

export const MAX_PIXELS = appleMobile ? 4096 * 4096 : 50_000_000;
export const MAX_SIDE = appleMobile ? 8192 : 16_384;
/** 屏幕预览用的像素数。导出总是从原图重新算，和它无关。 */
export const PREVIEW_PIXELS = smallDevice ? 3_000_000 : 8_000_000;
export const DRAG_PIXELS = 1_200_000;
