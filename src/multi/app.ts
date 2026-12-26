import { START_VIEW, type View } from '../core/collage';
import { outputNames, planStitch, type MarkPos, type SizeMode, type StitchDir } from '../core/batch';
import { formatBytes, type Format } from '../core/format';
import { $, all, press, toast } from '../dom';
import { onLang, t } from '../i18n';
import { ctx2d, freeCanvas, scaled } from '../io/canvas';
import { download } from '../io/export';
import { UserError, loadImage, type Source } from '../io/load';
import * as collage from './collage';
import { formatOf, processOne, stitch } from './process';

interface Item { id: number; file: File; w: number; h: number; thumb: HTMLCanvasElement | null; view: View; error?: string; result?: { blob: Blob; w: number; h: number; format: Format } }

/** 缩略图长边。张数少时用大一点的，拼图预览更清楚；几十张时省内存 */
const thumbSize = () => (items.length > 12 ? 360 : 900);
type Mode = 'batch' | 'collage' | 'stitch';
let items: Item[] = [];
let nextId = 1;
let mode: Mode = 'batch';
let dir: StitchDir = 'v';
let format: Format | 'keep' = 'keep';
let busy = false;
/** 拼好后交给编辑器 */
let onEdit: (src: Source) => Promise<void> = async () => {};
export const setOnEdit = (fn: typeof onEdit): void => { onEdit = fn; };

const list = $('multi-list');
const num = (id: string) => $<HTMLInputElement>(id);
const val = (id: string) => $<HTMLSelectElement>(id).value;

let adding: Promise<void> = Promise.resolve();
export function add(files: File[]): Promise<void> {
  const fresh = files.map((file): Item => ({ id: nextId++, file, w: 0, h: 0, thumb: null, view: START_VIEW }));
  items.push(...fresh);
  render();
  // 一张一张解码，免得几十张大图同时占满内存
  adding = adding.then(async () => {
    for (const it of fresh) {
      if (!items.includes(it)) continue;
      try {
        const src = await loadImage(it.file);
        it.w = src.w;
        it.h = src.h;
        const k = Math.min(1, thumbSize() / Math.max(src.w, src.h));
        it.thumb = scaled(src.canvas, src.w * k, src.h * k);
        freeCanvas(src.canvas);
      } catch (e) {
        it.error = t(e instanceof UserError ? e.key : 'msg.decode');
      }
      render();
    }
  });
  return adding;
}

export function clear(): void {
  items.forEach((i) => freeCanvas(i.thumb));
  items = [];
  render();
}
export const hasItems = (): boolean => items.length > 0;
export function setMode(m: Mode): void { mode = m; render(); }

const good = () => items.filter((i) => i.w && !i.error);
const loading = () => items.some((i) => !i.w && !i.error);

/** 选项变了，之前的结果就作废。 */
function stale(): void {
  if (busy) return;
  items.forEach((i) => { i.result = undefined; if (i.w) i.error = undefined; });
  render();
}

function icon(id: string, label: string, cls: string, off: boolean, go: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `icon ${cls}`;
  b.title = label;
  b.setAttribute('aria-label', label);
  b.disabled = off || busy;
  b.innerHTML = `<svg class="ico" aria-hidden="true"><use href="#i-${id}"/></svg>`;
  b.addEventListener('click', go);
  return b;
}

function move(i: number, by: -1 | 1): void {
  const j = i + by;
  [items[i], items[j]] = [items[j], items[i]];
  render();
  // 重画后把焦点放回同一个按钮，方便连续点
  const card = list.children[j];
  const b = card?.querySelector<HTMLButtonElement>(by < 0 ? '.up' : '.down');
  (b && !b.disabled ? b : card?.querySelector<HTMLButtonElement>('.icon:not(:disabled)'))?.focus();
}

function card(it: Item, i: number): HTMLElement {
  const li = document.createElement('li');
  li.className = 'shot';
  const pic = document.createElement('div');
  pic.className = 'pic';
  if (it.thumb) pic.append(it.thumb);
  const name = document.createElement('div');
  name.className = 'name';
  name.dir = 'auto';
  name.textContent = it.file.name;
  const meta = document.createElement('div');
  meta.className = it.error ? 'meta error-text' : 'meta';
  if (it.error) meta.textContent = it.error;
  else if (it.w) {
    meta.dir = 'ltr';
    const r = it.result;
    meta.textContent = r
      ? `${r.w} × ${r.h} · ${formatBytes(it.file.size)} → ${formatBytes(r.blob.size)}`
      : `${it.w} × ${it.h} · ${formatBytes(it.file.size)}`;
  } else meta.textContent = '…';
  const bar = document.createElement('div');
  bar.className = 'group';
  bar.append(
    icon('up', t('multi.up'), 'up', i === 0, () => move(i, -1)),
    icon('down', t('multi.down'), 'down', i === items.length - 1, () => move(i, 1)),
    icon('trash', t('multi.remove'), 'remove', false, () => drop(it)),
  );
  li.append(pic, name, meta, bar);
  return li;
}

function drop(it: Item): void {
  freeCanvas(it.thumb);
  items = items.filter((x) => x !== it);
  render();
}

function render(): void {
  list.replaceChildren(...items.map(card));
  const n = good().length;
  $('multi-count').textContent = t('multi.count', { n: items.length });
  press('[data-multi]', (b) => b.dataset.multi === mode);
  all('[data-multi-panel]').forEach((el) => (el.hidden = el.dataset.multiPanel !== mode));
  press('[data-batch-format]', (b) => b.dataset.batchFormat === format);
  press('[data-dir]', (b) => b.dataset.dir === dir);
  const size = val('batch-size') as SizeMode;
  $('batch-value-row').hidden = size === 'keep';
  $('batch-unit').textContent = size === 'percent' ? '%' : 'px';
  $('batch-quality-row').hidden = format === 'png';
  $('batch-quality-out').textContent = num('batch-quality').value;
  $('mark-opts').hidden = !num('mark').value.trim();
  $('mark-opacity-out').textContent = `${num('mark-opacity').value}%`;
  const done = items.filter((i) => i.result).length;
  const all_ = n > 0 && done === n;
  $<HTMLButtonElement>('batch-run').disabled = busy || !n || loading();
  $('batch-run').hidden = all_ && !busy;
  $('batch-zip').hidden = !all_ || busy;
  $<HTMLButtonElement>('stitch-run').disabled = busy || n < 2 || loading();
  $('stitch-need').hidden = n >= 2 || loading();
  $<HTMLButtonElement>('multi-add').disabled = busy;
  $<HTMLButtonElement>('multi-clear').disabled = busy || !items.length;
  if (!busy) {
    $('batch-status').textContent = all_ ? t('multi.done', { n: done, size: formatBytes(items.reduce((s, i) => s + (i.result?.blob.size ?? 0), 0)) }) : '';
  }
  const board = mode === 'collage' && n >= 2 && !loading();
  document.body.classList.toggle('collage', board);
  // 拼图里直接看成品，不再列出每一张。打不开的用一行字说明
  const bad = items.filter((i) => i.error && !i.w).length;
  $('collage-bad').hidden = !board || !bad;
  $('collage-bad').textContent = t('multi.failed', { n: bad });
  list.hidden = board;
  $<HTMLButtonElement>('collage-run').disabled = busy || !board;
  $('collage-need').hidden = n >= 2 || loading();
  collage.render(board);
  preview();
}

/** 拼图预览，用缩略图画，改选项时马上能看到。 */
function preview(): void {
  const c = $<HTMLCanvasElement>('stitch-preview');
  const ok = good().filter((i) => i.thumb);
  c.hidden = mode !== 'stitch' || ok.length < 2;
  if (c.hidden) return;
  const plan = planStitch(ok.map(({ w, h }) => ({ w, h })), dir, Number(num('stitch-gap').value), 600_000, 1600);
  c.width = plan.w;
  c.height = plan.h;
  const ctx = ctx2d(c);
  ctx.fillStyle = num('stitch-color').value;
  ctx.fillRect(0, 0, plan.w, plan.h);
  plan.rects.forEach((r, i) => ctx.drawImage(ok[i].thumb!, r.x, r.y, r.w, r.h));
}

async function runBatch(): Promise<void> {
  if (busy) return;
  const todo = good();
  const raw = Number(num('batch-value').value);
  const size = val('batch-size') as SizeMode;
  const options = {
    size,
    value: Math.min(size === 'percent' ? 400 : 20_000, Math.max(1, raw || (size === 'percent' ? 100 : 2000))),
    format,
    quality: Number(num('batch-quality').value),
    mark: num('mark').value.trim(),
    pos: val('mark-pos') as MarkPos,
    opacity: Number(num('mark-opacity').value),
  };
  busy = true;
  setLocked(true);
  let failed = 0;
  try {
    for (const [i, it] of todo.entries()) {
      it.result = undefined;
      $('batch-status').textContent = t('multi.running', { i: i + 1, n: todo.length });
      try {
        it.result = { ...(await processOne(it.file, options)), format: formatOf(it.file, format) };
      } catch (e) {
        console.error(e);
        it.error = t('msg.exportfail');
        failed++;
      }
      render();
    }
  } finally {
    busy = false;
    setLocked(false);
    render();
  }
  if (failed) toast(t('multi.failed', { n: failed }), true);
}

function setLocked(on: boolean): void {
  all<HTMLInputElement>('.multi-panel input, .multi-panel select, .multi-panel [data-batch-format], .multi-tabs button').forEach((el) => (el.disabled = on));
}

$('batch-run').addEventListener('click', () => void runBatch());
$('batch-zip').addEventListener('click', async () => {
  const done = items.filter((i) => i.result);
  const names = outputNames(done.map((i) => ({ name: i.file.name, format: i.result!.format })));
  if (done.length === 1) download(done[0].result!.blob, names[0]);
  else {
    const { zipFiles } = await import('./zip');
    download(await zipFiles(done.map((i, k) => ({ name: names[k], blob: i.result!.blob }))), `${t('multi.zipname')}.zip`);
  }
  toast(t('export.done'));
});

/** 拼好一张新图，交给编辑器。 */
async function make(name: string, work: (ok: Item[]) => Promise<{ canvas: HTMLCanvasElement; scaled: boolean }>): Promise<void> {
  const ok = good();
  if (busy || ok.length < 2) return;
  busy = true;
  document.body.classList.add('loading');
  render();
  try {
    const out = await work(ok);
    // 全是照片时默认存 JPG，有截图时用 PNG 保清晰
    const type = ok.every((i) => formatOf(i.file, 'keep') === 'jpeg') ? 'image/jpeg' : 'image/png';
    await onEdit({ canvas: out.canvas, w: out.canvas.width, h: out.canvas.height, name: `${name}.png`, type, scaled: out.scaled });
  } catch (e) {
    console.error(e);
    toast(t('msg.exportfail'), true);
  } finally {
    busy = false;
    document.body.classList.remove('loading');
    render();
  }
}
$('stitch-run').addEventListener('click', () => void make(t('stitch.name'), (ok) =>
  stitch(ok.map((i) => i.file), ok, dir, Number(num('stitch-gap').value), num('stitch-color').value)));
$('collage-run').addEventListener('click', () => void make(t('collage.name'), async (ok) =>
  ({ canvas: await collage.produce(async (i) => (await loadImage(ok[i].file)).canvas), scaled: false })));

collage.setup({
  pics: good,
  swap: (a, b) => {
    const [i, j] = [items.findIndex((x) => x.id === a.id), items.findIndex((x) => x.id === b.id)];
    [items[i], items[j]] = [items[j], items[i]];
    render();
  },
  remove: (p) => drop(items.find((x) => x.id === p.id)!),
});

all<HTMLButtonElement>('[data-multi]').forEach((b) => b.addEventListener('click', () => { setMode(b.dataset.multi as Mode); }));
all<HTMLButtonElement>('[data-batch-format]').forEach((b) => b.addEventListener('click', () => { format = b.dataset.batchFormat as typeof format; stale(); }));
all<HTMLButtonElement>('[data-dir]').forEach((b) => b.addEventListener('click', () => { dir = b.dataset.dir as StitchDir; render(); }));
$('batch-size').addEventListener('change', () => {
  num('batch-value').value = val('batch-size') === 'percent' ? '50' : '2000';
  stale();
});
for (const id of ['batch-value', 'batch-quality', 'mark', 'mark-opacity']) num(id).addEventListener('input', stale);
$('mark-pos').addEventListener('change', stale);
for (const id of ['stitch-gap', 'stitch-color']) num(id).addEventListener('input', preview);
$('multi-clear').addEventListener('click', clear);
onLang(() => { collage.label(); render(); });
render();

