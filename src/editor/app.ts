import { NO_ADJUST, PRESETS, applyEffect, effectOf, type Adjust } from '../core/adjust';
import { formatBytes, formatFor, outputName, type Format } from '../core/format';
import { GRADIENTS, START_FRAME, frameBox, type Frame } from '../core/frame';
import { crop, flip, isHom, perspective, quadAspect, quadSize, resize, rotate90, straighten } from '../core/geometry';
import { SCAN_MODES, type ScanMode } from '../core/scan';
import { $, all, press, toast } from '../dom';
import { onLang, t, translate, type Key } from '../i18n';
import { ctx2d, freeCanvas, makeCanvas } from '../io/canvas';
import { clearDraft, readExtra, saveExtra, saveSource, saveState, type DraftSource, type DraftState } from '../io/draft';
import { canShare, download, encode, share } from '../io/export';
import { MAX_PIXELS, MAX_SIDE } from '../io/limits';
import { UserError, loadImage, type Source } from '../io/load';
import { addUserImage, dropUserAssets, loadAssets, saveAssets, type SavedAsset } from './assets';
import { CropBox } from './crop';
import { QuadBox } from './quad';
import { Stage, kindOf, type Kind, type PreviewBase, type Props, type Snapshot, type Tool } from './stage';

const host = $('stage');
const stage = new Stage(host, $<HTMLCanvasElement>('canvas'));
const cropBox = new CropBox(host, stage);
const quadBox = new QuadBox(host, stage);
translate(host);

const num = (id: string) => $<HTMLInputElement>(id);

// ---------- 打开 ----------

/** 换图或离开前确认。改动已经导出过就不问。 */
export const mayLeave = (): boolean => !stage.dirty || exported || left || confirm(t('msg.discard'));

export async function open(file: File): Promise<boolean> {
  if (!mayLeave()) return false;
  try {
    return begin(await loadImage(file));
  } catch (e) {
    if (!(e instanceof UserError)) console.error(e);
    toast(t(e instanceof UserError ? e.key : 'msg.decode'), true);
    return false;
  }
}
export async function openSource(src: Source): Promise<boolean> {
  return mayLeave() && begin(src);
}

function begin(src: Source): boolean {
  leaveCrop(false);
  quadBox.hide();
  if (stage.source !== src) dropUserAssets();
  extraSaved = '';
  // 旧草稿等新图真的改动了再覆盖
  sourceSaved = left = false;
  clearTimeout(draftTimer);
  // 先切到编辑页再量画布大小，从多图页过来时两个页面不能同时占着位置
  document.body.classList.remove('multi');
  document.body.classList.add('editing');
  stage.open(src);
  stage.setTool('select');
  if (src.scaled) toast(t('msg.scaled', { w: src.w, h: src.h }));
  return true;
}

// ---------- 草稿 ----------

let exported = false;
/** 已回首页，改动在草稿里，或已确认不要 */
let left = false;
let sourceSaved = false;
let draftSaved = false;
let draftTimer = 0;
/** 已经存进草稿的用户图片 */
let extraSaved = '';

stage.onStep = () => {
  draftSaved = false;
  exported = false;
  clearTimeout(draftTimer);
  draftTimer = window.setTimeout(() => void saveDraft(), 700);
};

async function saveDraft(): Promise<void> {
  clearTimeout(draftTimer);
  const src = stage.source;
  if (!src || exported || left) return;
  if (!stage.dirty) {
    // 全部撤销了，没有东西可存；但别人的旧草稿不动
    if (sourceSaved) { sourceSaved = false; await clearDraft(); }
    return;
  }
  const state: DraftState = { at: Date.now(), thumb: stage.thumb(240), snapshot: stage.state };
  if (!sourceSaved) {
    const blob = src.file ?? (await new Promise<Blob | null>((ok) => src.canvas.toBlob(ok, 'image/png')));
    if (!blob || src !== stage.source) return;
    await clearDraft();
    const saved = await saveSource({ bytes: await blob.arrayBuffer(), name: src.name, type: blob.type, w: src.w, h: src.h });
    if (!saved || src !== stage.source) return;
    sourceSaved = true;
    extraSaved = '';
  }
  const extra = stage.userAssets;
  if (extra.join() !== extraSaved) {
    if (!(await saveExtra(await saveAssets(extra))) || src !== stage.source) return;
    extraSaved = extra.join();
  }
  draftSaved = !!(await saveState(state));
  // 存到一半时已经导出了，就不留草稿
  if (exported && src === stage.source) { sourceSaved = false; await clearDraft(); }
}

export async function openDraft(d: DraftSource, state: DraftState): Promise<boolean> {
  try {
    const src = await loadImage(new File([d.bytes], d.name, { type: d.type }));
    if (src.w !== d.w || src.h !== d.h) return false;
    const extra = ((await readExtra()) ?? []) as SavedAsset[];
    begin(src);
    sourceSaved = draftSaved = true;
    await loadAssets(extra);
    extraSaved = extra.map((a) => a.id).join();
    await stage.restore(state.snapshot as Snapshot);
    exported = false;
    return true;
  } catch (e) {
    console.error(e);
    return false;
  }
}

/** 回首页。草稿存好了就直接走，存不了才问。 */
export async function leave(): Promise<boolean> {
  setTool('select');
  if (stage.dirty && !exported) {
    await saveDraft();
    if (!draftSaved && !confirm(t('msg.discard'))) return false;
  }
  left = true;
  return true;
}

function markExported(): void {
  exported = true;
  clearTimeout(draftTimer);
  // 别的图片留下的旧草稿不动
  if (sourceSaved) void clearDraft();
  sourceSaved = false;
}

addEventListener('beforeunload', (e) => { if (document.body.classList.contains('editing') && stage.dirty && !exported && !left && !draftSaved) e.preventDefault(); });

// ---------- 工具切换 ----------

function setTool(tool: Tool): void {
  if (stage.tool === 'crop' && tool !== 'crop') leaveCrop(false);
  if (tool !== 'persp') quadBox.hide();
  stage.setTool(tool);
  if (tool === 'persp') enterScan();
  if (tool === 'sticker') void showStickers();
  if (tool === 'crop') enterCrop();
  if (tool === 'resize') syncResize();
}
all<HTMLButtonElement>('[data-tool]').forEach((b) => b.addEventListener('click', () => setTool(b.dataset.tool as Tool)));

// ---------- 裁剪 ----------

let base: PreviewBase | null = null;
let angle = 0;
const angleInput = num('angle');

function enterCrop(): void {
  base = null;
  angle = 0;
  cropBox.ratio = RATIOS[ratioKey]();
  cropBox.show();
}

/** 离开裁剪。没有点“应用”的拉直会还原。 */
function leaveCrop(applied: boolean): void {
  if (base && !applied) stage.restoreBase(base);
  base = null;
  angle = 0;
  cropBox.hide();
}

let frame = 0;
angleInput.addEventListener('input', () => {
  angle = Number(angleInput.value);
  $('angle-out').textContent = `${angle}°`;
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(() => {
    if (stage.tool !== 'crop') return;
    base ??= stage.previewBase();
    stage.previewFrom(base, straighten(base.geo.w, base.geo.h, angle));
    cropBox.reset();
  });
});

function cropStep(make: (w: number, h: number) => ReturnType<typeof flip>): void {
  settleAngle();
  stage.transform(make(stage.geo.w, stage.geo.h));
  cropBox.ratio = RATIOS[ratioKey]();
  cropBox.reset();
}
/** 把正在预览的拉直正式记下来。 */
function settleAngle(): void {
  cancelAnimationFrame(frame);
  if (base) {
    stage.restoreBase(base);
    if (angle) stage.transform(straighten(base.geo.w, base.geo.h, angle));
  }
  base = null;
  angle = 0;
}
$('rot-left').addEventListener('click', () => cropStep((w, h) => rotate90(w, h, -1)));
$('rot-right').addEventListener('click', () => cropStep((w, h) => rotate90(w, h, 1)));
$('flip-x').addEventListener('click', () => cropStep((w, h) => flip(w, h, 'x')));
$('flip-y').addEventListener('click', () => cropStep((w, h) => flip(w, h, 'y')));

const RATIOS: Record<string, () => number | null> = {
  free: () => null,
  original: () => stage.geo.w / stage.geo.h,
  '1:1': () => 1, '4:3': () => 4 / 3, '3:4': () => 3 / 4, '16:9': () => 16 / 9, '9:16': () => 9 / 16,
};
let ratioKey = 'free';
all<HTMLButtonElement>('[data-ratio]').forEach((b) => b.addEventListener('click', () => {
  ratioKey = b.dataset.ratio!;
  cropBox.setRatio(RATIOS[ratioKey]());
  syncCrop();
}));

$('crop-reset').addEventListener('click', () => {
  leaveCrop(false);
  ratioKey = 'free';
  enterCrop();
});
$('crop-apply').addEventListener('click', () => {
  const r = cropBox.pixels;
  const full = cropBox.full;
  settleAngle();
  if (!full) stage.transform(crop(r));
  leaveCrop(true);
  setTool('select');
});

function syncCrop(): void {
  if (stage.tool !== 'crop') return;
  const r = cropBox.pixels;
  $('crop-size').textContent = `${r.w} × ${r.h}`;
  angleInput.value = String(angle);
  $('angle-out').textContent = `${angle}°`;
  press('[data-ratio]', (b) => b.dataset.ratio === ratioKey);
}
cropBox.onChange = syncCrop;
stage.onView = () => { cropBox.place(); quadBox.place(); $('zoom-out-label').textContent = `${Math.round(stage.zoom * 100)}%`; };

// ---------- 扫描 ----------

const QUAD_RATIOS: Record<string, number | null> = { auto: null, A4: Math.SQRT2, '4:3': 4 / 3, '16:9': 16 / 9, '1:1': 1 };
let quadRatio = 'auto';
function quadOut(): { w: number; h: number } {
  const auto = quadAspect(quadBox.quad, stage.lens, stage.lensLong);
  const r = QUAD_RATIOS[quadRatio];
  // 选了比例时，横放还是竖放按照片里的样子
  return quadSize(quadBox.quad, r ? (auto >= 1 ? r : 1 / r) : auto, MAX_PIXELS, MAX_SIDE);
}
function syncPersp(): void {
  if (stage.tool !== 'persp') return;
  const { w, h } = quadOut();
  $('persp-size').textContent = `${w} × ${h}`;
  press('[data-quad-ratio]', (b) => b.dataset.quadRatio === quadRatio);
  press('[data-scan-step]', (b) => (b.dataset.scanStep === 'corners') === quadBox.shown);
  $('scan-corners').hidden = !quadBox.shown;
  $('scan-look').hidden = quadBox.shown;
  $('scan-hint').textContent = t(quadBox.moved || found === null ? 'persp.hint' : found ? 'scan.found' : 'scan.missing');
  press('[data-scan]', (b) => b.dataset.scan === stage.scan.mode);
  $('scan-strength-row').hidden = stage.scan.mode === 'none';
  num('scan-strength').value = String(stage.scan.strength);
  $('scan-strength-out').textContent = String(stage.scan.strength);
}
/** 上一次自动找边有没有找到。null 是还没找过，或者用户点了重置 */
let found: boolean | null = null;
function findEdges(): void {
  const quad = stage.detect();
  found = !!quad;
  if (quad) quadBox.set(quad); else quadBox.reset();
}
/** 第一步定四个角，第二步调效果。 */
function scanStep(corners: boolean): void {
  if (corners) { quadBox.show(); findEdges(); } else quadBox.hide();
  syncPersp();
}
/** 已经拉正过或加过效果的，直接接着调效果。 */
const enterScan = () => scanStep(!isHom(stage.geo.m) && stage.scan.mode === 'none');
quadBox.onChange = syncPersp;
all<HTMLButtonElement>('[data-quad-ratio]').forEach((b) => b.addEventListener('click', () => { quadRatio = b.dataset.quadRatio!; syncPersp(); }));
$('persp-reset').addEventListener('click', () => { found = null; quadBox.reset(); });
$('scan-find').addEventListener('click', findEdges);
all<HTMLButtonElement>('[data-scan-step]').forEach((b) => b.addEventListener('click', () => scanStep(b.dataset.scanStep === 'corners')));
$('persp-apply').addEventListener('click', () => {
  const { w, h } = quadOut();
  stage.transform(perspective(quadBox.quad, w, h));
  scanStep(false);
});
const scanBox = $('scan-modes');
for (const mode of SCAN_MODES) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'chip';
  b.dataset.scan = mode;
  b.dataset.i18n = mode === 'none' ? 'adjust.none' : `scan.${mode}`;
  b.addEventListener('click', () => { stage.setScan({ ...stage.scan, mode: mode as ScanMode }); stage.commit(); });
  scanBox.append(b);
}
translate(scanBox);
let scanFrame = 0;
num('scan-strength').addEventListener('input', () => {
  const strength = Number(num('scan-strength').value);
  $('scan-strength-out').textContent = String(strength);
  cancelAnimationFrame(scanFrame);
  scanFrame = requestAnimationFrame(() => stage.setScan({ ...stage.scan, strength }));
});
num('scan-strength').addEventListener('change', () => {
  cancelAnimationFrame(scanFrame);
  stage.setScan({ ...stage.scan, strength: Number(num('scan-strength').value) });
  stage.commit();
});

// ---------- 贴纸 ----------

let stickersShown = false;
async function showStickers(): Promise<void> {
  if (stickersShown) return;
  stickersShown = true;
  try {
    const { STICKERS, stickerSvg } = await import('./stickers');
    $('stickers').replaceChildren(...STICKERS.map(([name, char]) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.sticker = name;
      b.setAttribute('aria-label', char);
      const img = document.createElement('img');
      img.alt = '';
      img.src = `data:image/svg+xml,${encodeURIComponent(stickerSvg(name)!)}`;
      b.append(img);
      b.addEventListener('click', () => place(`emoji:${name}`));
      return b;
    }));
  } catch (e) {
    stickersShown = false;
    console.error(e);
    toast(t('msg.loadfail'), true);
  }
}
const place = (asset: string): void => void stage.placeSticker(asset).catch((e) => { console.error(e); toast(t('msg.loadfail'), true); });

export const wantsImage = (): boolean => stage.tool === 'sticker';
export async function insertImage(file: File): Promise<void> {
  try {
    await stage.placeSticker(await addUserImage(file));
  } catch (e) {
    if (!(e instanceof UserError)) console.error(e);
    toast(t(e instanceof UserError ? e.key : 'msg.decode'), true);
  }
}
const stickerFile = num('sticker-file');
$('sticker-image').addEventListener('click', () => stickerFile.click());
stickerFile.addEventListener('change', () => {
  const file = stickerFile.files?.[0];
  stickerFile.value = '';
  if (file) void insertImage(file);
});
$('sticker-number').addEventListener('click', () => place('num'));
$('sticker-delete').addEventListener('click', () => stage.removeActive());

// ---------- 截图美化 ----------

const FRAME_RATIOS: Record<string, number | null> = { auto: null, '1:1': 1, '4:3': 4 / 3, '16:9': 16 / 9, '9:16': 9 / 16 };
const frameBg = $('frame-bg');
const gradients = Object.keys(GRADIENTS);
for (const bg of ['none', ...gradients, '#ffffff', '#111111']) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = bg === 'none' ? 'swatch none' : 'swatch';
  b.dataset.bg = bg;
  if (bg !== 'none') b.style.setProperty('--c', GRADIENTS[bg] ? `linear-gradient(135deg, ${GRADIENTS[bg].join(', ')})` : bg);
  b.addEventListener('click', () => { setFrame({ bg }); stage.commit(); });
  frameBg.append(b);
}
function labelFrame(): void {
  all<HTMLButtonElement>('[data-bg]').forEach((b) => {
    const bg = b.dataset.bg!;
    const i = gradients.indexOf(bg);
    b.title = bg === 'none' ? t('frame.none') : i >= 0 ? t('frame.gradient', { n: i + 1 }) : bg;
    b.setAttribute('aria-label', b.title);
  });
}
labelFrame();
/** 第一次改任何一项，就用默认样式把美化打开。 */
const setFrame = (patch: Partial<Frame>): void => stage.setFrame({ ...(stage.frame ?? START_FRAME), ...patch });
for (const k of ['pad', 'radius', 'shadow'] as const) {
  num(`frame-${k}`).addEventListener('input', () => setFrame({ [k]: Number(num(`frame-${k}`).value) }));
  num(`frame-${k}`).addEventListener('change', () => stage.commit());
}
num('frame-color').addEventListener('input', () => setFrame({ bg: num('frame-color').value }));
num('frame-color').addEventListener('change', () => stage.commit());
all<HTMLButtonElement>('[data-frame-ratio]').forEach((b) => b.addEventListener('click', () => {
  setFrame({ ratio: FRAME_RATIOS[b.dataset.frameRatio!] });
  stage.commit();
}));
$('frame-remove').addEventListener('click', () => { stage.setFrame(null); stage.commit(); });

function syncFrame(): void {
  const f = stage.frame;
  press('[data-bg]', (b) => !!f && b.dataset.bg === f.bg);
  press('[data-frame-ratio]', (b) => FRAME_RATIOS[b.dataset.frameRatio!] === (f?.ratio ?? null));
  for (const k of ['pad', 'radius', 'shadow'] as const) num(`frame-${k}`).value = String(f?.[k] ?? 0);
  if (f && /^#[0-9a-f]{6}$/i.test(f.bg)) num('frame-color').value = f.bg;
  $<HTMLButtonElement>('frame-remove').disabled = !f;
  const box = frameBox(stage.geo.w, stage.geo.h, f);
  $('frame-size').textContent = `${box.w} × ${box.h}`;
}

// ---------- 调色 ----------

const SLIDERS = ['amount', 'brightness', 'contrast', 'saturation', 'warmth', 'vignette'] as const;
let colorFrame = 0;
function liveAdjust(patch: Partial<Adjust>): void {
  stage.adjust = { ...stage.adjust, ...patch };
  cancelAnimationFrame(colorFrame);
  colorFrame = requestAnimationFrame(() => stage.setAdjust({}));
  syncAdjust();
}
for (const k of SLIDERS) {
  num(k).addEventListener('input', () => liveAdjust({ [k]: Number(num(k).value) }));
  num(k).addEventListener('change', () => stage.commit());
}
/** 滤镜小图的边长。屏幕上显示 64 像素宽，按两倍清晰度画 */
const THUMB = 128;
let thumbsOf: object | null = null;
/** 每个滤镜先用当前图片画一张小图看效果。 */
function drawThumbs(): void {
  if (thumbsOf === stage.look) return;
  thumbsOf = stage.look;
  const src = stage.swatch(THUMB);
  all<HTMLButtonElement>('[data-preset]').forEach((b) => {
    const out = new ImageData(src.width, src.height);
    applyEffect(src.data, out.data, effectOf({ ...NO_ADJUST, preset: b.dataset.preset as Adjust['preset'] }));
    const c = b.querySelector('canvas')!;
    c.width = src.width;
    c.height = src.height;
    ctx2d(c).putImageData(out, 0, 0);
  });
}
const presetBox = $('presets');
for (const p of PRESETS) {
  const b = document.createElement('button');
  b.type = 'button';
  b.dataset.preset = p;
  const name = document.createElement('span');
  name.dataset.i18n = `adjust.${p}`;
  b.append(makeCanvas(THUMB, THUMB), name);
  b.addEventListener('click', () => { liveAdjust({ preset: p, amount: 100 }); stage.commit(); });
  presetBox.append(b);
}
translate(presetBox);
$('adjust-reset').addEventListener('click', () => { liveAdjust(NO_ADJUST); stage.commit(); });

function syncAdjust(): void {
  for (const k of SLIDERS) {
    num(k).value = String(stage.adjust[k]);
    $(`${k}-out`).textContent = String(stage.adjust[k]);
  }
  $('amount-row').hidden = stage.adjust.preset === 'none';
  press('[data-preset]', (b) => b.dataset.preset === stage.adjust.preset);
  if (stage.tool === 'adjust' && stage.source) drawThumbs();
}

// ---------- 标注属性 ----------

const COLORS = ['#e5342b', '#f59e0b', '#16a34a', '#0ea5e9', '#7c3aed', '#111111', '#ffffff'];
const swatches = $('swatches');
for (const c of COLORS) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'swatch';
  b.dataset.color = c;
  b.style.setProperty('--c', c);
  b.setAttribute('aria-label', c);
  b.addEventListener('click', () => setColor(c, true));
  swatches.append(b);
}
const kindNow = (): Kind | null => kindOf(stage.active) ?? (['text', 'arrow', 'rect', 'pen', 'redact'].includes(stage.tool) ? (stage.tool as Kind) : null);

function setColor(c: string, done: boolean): void {
  stage.setProps(kindNow() === 'redact' ? { redactColor: c } : { color: c });
  if (done) stage.commit();
}
num('color').addEventListener('input', () => setColor(num('color').value, false));
num('color').addEventListener('change', () => stage.commit());

const bind = (id: string, make: (v: number) => Partial<Props>) => {
  num(id).addEventListener('input', () => stage.setProps(make(Number(num(id).value))));
  num(id).addEventListener('change', () => stage.commit());
};
bind('stroke', (stroke) => ({ stroke }));
bind('font', (font) => ({ font }));
bind('strength', (strength) => ({ strength }));
bind('opacity', (opacity) => ({ opacity }));
num('outline').addEventListener('change', () => { stage.setProps({ outline: num('outline').checked }); stage.commit(); });
all<HTMLButtonElement>('[data-mode]').forEach((b) => b.addEventListener('click', () => {
  stage.setProps({ mode: b.dataset.mode as Props['mode'] });
  stage.commit();
}));
const textInput = $<HTMLTextAreaElement>('text');
textInput.addEventListener('input', () => stage.setText(textInput.value));
textInput.addEventListener('change', () => stage.endText());
$('delete').addEventListener('click', () => stage.removeActive());
stage.placeholder = () => t('text.placeholder');
// 手机上直接在面板里打字，比画布上的隐藏输入框可靠
stage.onText = (touch) => { if (touch) { textInput.focus(); textInput.select(); } };

const FIELDS: Record<Kind, string[]> = {
  text: ['f-text', 'f-color', 'f-font', 'f-outline'],
  arrow: ['f-color', 'f-stroke'],
  rect: ['f-color', 'f-stroke'],
  pen: ['f-color', 'f-stroke'],
  redact: ['f-mode'],
  sticker: ['f-opacity'],
  number: ['f-color', 'f-opacity'],
};

function syncProps(): void {
  const kind = kindNow();
  const p = stage.current();
  const show = new Set(kind ? FIELDS[kind] : []);
  if (kind === 'text' && !stage.active) show.delete('f-text');
  if (kind === 'redact') show.add(p.mode === 'solid' ? 'f-color' : 'f-strength');
  all('[data-field]').forEach((el) => (el.hidden = !show.has(el.id)));
  const color = kind === 'redact' ? p.redactColor : p.color;
  press('#swatches .swatch', (b) => b.dataset.color === color);
  if (/^#[0-9a-f]{6}$/i.test(color)) num('color').value = color;
  num('stroke').value = String(Math.round(p.stroke));
  num('font').value = String(Math.round(p.font));
  num('strength').value = String(p.strength);
  num('opacity').value = String(p.opacity);
  $('opacity-out').textContent = `${p.opacity}%`;
  num('outline').checked = p.outline;
  press('[data-mode]', (b) => b.dataset.mode === p.mode);
  if (document.activeElement !== textInput) textInput.value = stage.text;
  $('delete').hidden = !stage.active;
  $<HTMLButtonElement>('sticker-delete').disabled = !stage.active;
  const hint = !stage.active && stage.tool in HINTS ? HINTS[stage.tool as keyof typeof HINTS] : null;
  $('hint').hidden = !hint;
  if (hint) $('hint').textContent = t(hint);
}
const HINTS = {
  select: 'hint.select', text: 'hint.text', arrow: 'hint.arrow', rect: 'hint.rect', pen: 'hint.pen', redact: 'hint.redact',
} satisfies Partial<Record<Tool, Key>>;

// ---------- 尺寸 ----------

const [wIn, hIn, lock] = [num('width'), num('height'), num('lock')];
function syncResize(): void {
  wIn.value = String(stage.geo.w);
  hIn.value = String(stage.geo.h);
  checkSize();
}
function checkSize(): { w: number; h: number } | null {
  const w = Math.round(Number(wIn.value));
  const h = Math.round(Number(hIn.value));
  const tooBig = w * h > MAX_PIXELS || Math.max(w, h) > MAX_SIDE;
  const ok = w >= 1 && h >= 1 && !tooBig;
  $('resize-error').hidden = !tooBig;
  $('resize-error').textContent = t('resize.too', { max: Math.floor(MAX_PIXELS / 10_000), mp: Math.floor(MAX_PIXELS / 1_000_000) });
  $<HTMLButtonElement>('resize-apply').disabled = !ok || (w === stage.geo.w && h === stage.geo.h);
  return ok ? { w, h } : null;
}
wIn.addEventListener('input', () => {
  if (lock.checked) hIn.value = String(Math.max(1, Math.round((Number(wIn.value) * stage.geo.h) / stage.geo.w)));
  checkSize();
});
hIn.addEventListener('input', () => {
  if (lock.checked) wIn.value = String(Math.max(1, Math.round((Number(hIn.value) * stage.geo.w) / stage.geo.h)));
  checkSize();
});
all<HTMLButtonElement>('[data-percent]').forEach((b) => b.addEventListener('click', () => {
  const k = Number(b.dataset.percent) / 100;
  wIn.value = String(Math.max(1, Math.round(stage.geo.w * k)));
  hIn.value = String(Math.max(1, Math.round(stage.geo.h * k)));
  checkSize();
}));
$<HTMLFormElement>('resize-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const size = checkSize();
  if (!size || (size.w === stage.geo.w && size.h === stage.geo.h)) return;
  stage.transform(resize(stage.geo.w, stage.geo.h, size.w, size.h));
  syncResize();
});

// ---------- 顶栏和快捷键 ----------

/** 撤销前先收起没应用的裁剪，免得两套状态打架。 */
async function travel(go: () => Promise<void>): Promise<void> {
  const cropping = stage.tool === 'crop';
  if (cropping) leaveCrop(false);
  const { geo } = stage;
  await go();
  if (cropping) enterCrop();
  if (stage.tool === 'persp' && JSON.stringify(geo) !== JSON.stringify(stage.geo)) enterScan();
  if (stage.tool === 'resize') syncResize();
}
const undo = () => travel(() => stage.undo());
const redo = () => travel(() => stage.redo());
$('undo').addEventListener('click', () => void undo());
$('redo').addEventListener('click', () => void redo());
$('zoom-in').addEventListener('click', () => stage.zoomBy(1.25));
$('zoom-out').addEventListener('click', () => stage.zoomBy(0.8));
$('zoom-out-label').addEventListener('click', () => stage.fit());

addEventListener('keydown', (e) => {
  if (!stage.source || dialog.open || !document.body.classList.contains('editing')) return;
  const el = document.activeElement;
  // Fabric 编辑文字时焦点在一个隐藏的 textarea 上
  const typing = el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && el.type === 'number');
  if (typing) return;
  const mod = e.ctrlKey || e.metaKey;
  const key = e.key.toLowerCase();
  if (mod && key === 'z') { e.preventDefault(); void (e.shiftKey ? redo() : undo()); }
  else if (mod && key === 'y') { e.preventDefault(); void redo(); }
  else if (mod && key === 's') { e.preventDefault(); void openExport(); }
  else if (mod && key === '0') { e.preventDefault(); stage.fit(); }
  else if (e.key === 'Delete' || e.key === 'Backspace') { if (stage.active) { e.preventDefault(); stage.removeActive(); } }
  else if (e.key === 'Escape') { if (stage.tool === 'crop' || stage.tool === 'persp') setTool('select'); else stage.deselect(); }
});

// ---------- 导出 ----------

const dialog = $<HTMLDialogElement>('export-dialog');
const quality = num('quality');
let format: Format = 'png';
let full: HTMLCanvasElement | null = null;
let result: { blob: Blob; name: string } | null = null;
let job = 0;

async function openExport(): Promise<void> {
  if (!stage.source) return;
  if (stage.tool === 'crop' || stage.tool === 'persp') setTool('select');
  // 透明背景要用能存透明度的格式
  format = stage.frame?.bg === 'none' ? 'png' : formatFor(stage.source.type);
  dialog.showModal();
  freeCanvas(full);
  full = null;
  syncExport();
  $('export-info').textContent = t('export.working');
  // 先让弹窗画出来，再做重活
  await new Promise((ok) => setTimeout(ok, 30));
  try {
    full = stage.renderFull();
  } catch (e) {
    fail(e);
    return;
  }
  await build();
}

async function build(): Promise<void> {
  if (!full || !stage.source) return;
  const mine = ++job;
  result = null;
  syncExport();
  $('export-info').textContent = t('export.working');
  try {
    const blob = await encode(full, format, Number(quality.value));
    if (mine !== job) return;
    result = { blob, name: outputName(stage.source.name, format, t('export.suffix')) };
    $('export-info').textContent = `${full.width} × ${full.height} · ${formatBytes(blob.size)}`;
  } catch (e) {
    if (mine === job) fail(e);
  }
  syncExport();
}
function fail(e: unknown): void {
  console.error(e);
  $('export-info').textContent = t('msg.exportfail');
}
function syncExport(): void {
  press('[data-format]', (b) => b.dataset.format === format);
  $('quality-row').hidden = format === 'png';
  $('quality-out').textContent = quality.value;
  $<HTMLButtonElement>('download').disabled = !result;
  $('share').hidden = !result || !canShare(result.blob, result.name);
}
let wait = 0;
quality.addEventListener('input', () => {
  $('quality-out').textContent = quality.value;
  clearTimeout(wait);
  wait = window.setTimeout(() => void build(), 200);
});
all<HTMLButtonElement>('[data-format]').forEach((b) => b.addEventListener('click', () => { format = b.dataset.format as Format; void build(); }));
$('export').addEventListener('click', () => void openExport());
$('download').addEventListener('click', () => {
  if (!result) return;
  download(result.blob, result.name);
  markExported();
  dialog.close();
  toast(t('export.done'));
});
$('share').addEventListener('click', async () => {
  if (!result) return;
  try {
    await share(result.blob, result.name);
    markExported();
    dialog.close();
  } catch (e) {
    if ((e as Error).name !== 'AbortError') { console.error(e); toast(t('msg.exportfail'), true); }
  }
});
$('export-close').addEventListener('click', () => dialog.close());
dialog.addEventListener('close', () => { job++; clearTimeout(wait); freeCanvas(full); full = null; result = null; });

// ---------- 刷新界面 ----------

const PANEL: Record<Tool, string> = {
  select: 'props', text: 'props', arrow: 'props', rect: 'props', pen: 'props', redact: 'props', crop: 'crop', adjust: 'adjust', resize: 'resize',
  persp: 'persp', sticker: 'sticker', frame: 'frame',
};
function sync(): void {
  press('[data-tool]', (b) => b.dataset.tool === stage.tool);
  all('[data-panel]').forEach((el) => (el.hidden = el.dataset.panel !== PANEL[stage.tool]));
  $<HTMLButtonElement>('undo').disabled = !stage.canUndo;
  $<HTMLButtonElement>('redo').disabled = !stage.canRedo;
  syncAdjust();
  syncProps();
  syncFrame();
  syncPersp();
}
stage.onChange = sync;
onLang(() => { stage.layout(); labelFrame(); quadBox.label(); sync(); syncCrop(); checkSize(); });
sync();
