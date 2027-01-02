import { formatBytes } from '../core/format';
import type { Face } from '../core/face';
import type { Head } from '../core/head';
import { autoFrame, background, bgColor, fits, guessMarks, hairFills, inside, lightRatio, marksFrom, measure, sheet, squeeze, turn, withDpi, type State } from '../core/idphoto';
import { $, all, press, toast } from '../dom';
import { getLang, onLang, t, type Key } from '../i18n';
import { ctx2d, freeCanvas, makeCanvas } from '../io/canvas';
import { download, encode } from '../io/export';
import { UserError, loadImage } from '../io/load';
import { look, warm } from './find';
import { READ, REGIONS, SPECS, dpiOf, outputSize, ratioOf, type Spec } from './specs';
import { IdStage } from './stage';

type Step = 'head' | 'frame' | 'save';
const STORE = 'image-edit-web:id';
const stage = new IdStage($('id-stage'), $<HTMLCanvasElement>('id-canvas'));
const regionSelect = $<HTMLSelectElement>('id-region');
const docSelect = $<HTMLSelectElement>('id-doc');
const zoom = $<HTMLInputElement>('id-zoom');
const tilt = $<HTMLInputElement>('id-tilt');

let spec: Spec = SPECS[0];
let step: Step = 'head';
let file: File | null = null;
let faces: Face[] = [];
let head: Head | undefined;
/** 每换一次照片加一，慢的旧结果回来就丢掉 */
let turnNo = 0;

// ---------- 选国家和证件 ----------

function startSpec(): Spec {
  let saved: string | null = null;
  try { saved = localStorage.getItem(STORE); } catch { /* 隐私模式下读不了 */ }
  const byLang: Record<string, string> = { 'zh-CN': 'cn-visa-paper', 'zh-TW': 'tw-passport', ja: 'jp-passport', ko: 'kr-passport', hi: 'in-passport', es: 'es-id', fr: 'eu-visa', de: 'eu-visa' };
  const want = saved ?? (getLang() === 'zh-CN' ? 'cn-passport' : byLang[getLang()] ?? 'us-visa-online');
  return SPECS.find((s) => s.id === want) ?? SPECS[0];
}

function regionName(code: string): string {
  if (code === 'EU') return t('id.schengen');
  try { return new Intl.DisplayNames([getLang()], { type: 'region' }).of(code) ?? code; } catch { return code; }
}
const docName = (s: Spec): string => {
  const name = t(`id.doc.${s.doc}` as Key);
  return s.way === 'both' || s.mode === 'pro' ? name : `${name} · ${t(s.way === 'online' ? 'id.online' : 'id.paper')}`;
};

function fillSelects(): void {
  regionSelect.replaceChildren(...REGIONS.map((r) => new Option(regionName(r), r)));
  regionSelect.value = spec.region;
  docSelect.replaceChildren(...SPECS.filter((s) => s.region === spec.region).map((s) => new Option(docName(s), s.id)));
  docSelect.value = spec.id;
}

function choose(s: Spec): void {
  // 有的国家头顶算到头发，换过去时把线跟着挪，用户拖过的量保留
  if (head && stage.photo && !!s.hair !== !!spec.hair) {
    const by = hairTopY(head) - marksFrom(head, stage.photo.width, stage.photo.height, stage.deg).crown;
    stage.marks.crown += s.hair ? by : -by;
  }
  spec = s;
  try { localStorage.setItem(STORE, s.id); } catch { /* 存不了不影响使用 */ }
  fillSelects();
  if (stage.photo) reframe();
  render();
}

const num = (v: number, digits = 0) => v.toLocaleString(getLang(), { maximumFractionDigits: digits });
/** 占高度的比例 → 给人看的数。有毫米就说毫米，没有就说百分比 */
const tall = (v: number): string => (spec.mm ? `${num(v * spec.mm[1], 1)} mm` : `${num(v * 100)}%`);
const tallRange = (r: readonly [number, number]): string => {
  const f = (v: number) => (spec.mm ? num(Math.round(v * spec.mm[1] * 10) / 10, 1) : num(v * 100));
  return `${f(r[0])}–${f(r[1])}${spec.mm ? ' mm' : '%'}`;
};
const kbRange = (): string => {
  const [lo, hi] = spec.kb ?? [null, null];
  if (lo !== null && hi !== null) return `${formatBytes(lo * 1024)} – ${formatBytes(hi * 1024)}`;
  return hi !== null ? t('id.kbmax', { n: formatBytes(hi * 1024) }) : lo !== null ? t('id.kbmin', { n: formatBytes(lo * 1024) }) : '';
};
const bgName = () => (spec.bg ? t(`id.bg.${spec.bg}` as Key) : t('id.unset'));

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', cls = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.textContent = text;
  e.className = cls;
  return e;
}

function renderCard(): void {
  const s = spec;
  const card = $('id-card');
  const parts: HTMLElement[] = [];
  if (s.mode !== 'pro') {
    const dl = el('dl');
    const row = (k: Key, v: string) => { const dd = el('dd', v); dd.dir = 'auto'; dl.append(el('dt', t(k)), dd); };
    const size = [s.mm && `${num(Math.round(s.mm[0]), 1)} × ${num(Math.round(s.mm[1]), 1)} mm`, s.px && (s.pxMax ? `${s.px.join(' × ')} – ${s.pxMax.join(' × ')} px` : `${s.px.join(' × ')} px`)].filter(Boolean).join(' · ');
    if (s.mode === 'make') row('id.size', size); else row('id.size', s.px ? `≥ ${s.px.join(' × ')} px` : t('id.unset'));
    if (s.mode === 'make') row('id.head', s.head ? tallRange(s.head) : t('id.unset'));
    row('id.bg', bgName());
    if (s.kb) row('id.file', s.mode === 'make' ? `JPG, ${kbRange()}` : kbRange());
    parts.push(dl);
  } else parts.push(el('strong', t('id.pro')));
  for (const n of s.notes ?? []) parts.push(el('p', t(n), 'note'));
  if (s.mode !== 'pro') parts.push(el('p', t(s.noEdit ? 'id.rule.no' : 'id.rule.none'), 'note'));
  const src = el('p', `${t('id.source')} `, 'hint');
  s.src.forEach((url, i) => {
    const a = el('a', new URL(url).hostname.replace(/^www\./, ''));
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    if (i) src.append(' · ');
    src.append(a);
  });
  src.append(` (${t('id.read', { date: new Date(`${READ}T12:00:00`).toLocaleDateString(getLang(), { dateStyle: 'medium' }) })})`);
  parts.push(src);
  card.replaceChildren(...parts);
}

// ---------- 照片 ----------

export async function open(f: File): Promise<void> {
  const no = ++turnNo;
  let src;
  try {
    src = await loadImage(f);
  } catch (e) {
    console.error(e);
    toast(t(e instanceof UserError ? e.key : 'msg.decode'), true);
    return;
  }
  file = f;
  stage.set(src.canvas);
  stage.marks = guessMarks(src.w, src.h);
  faces = [];
  head = undefined;
  tilt.value = '0';
  step = 'head';
  await find(no);
}

async function find(no = turnNo): Promise<void> {
  const photo = stage.photo;
  if (!photo) return;
  try {
    const got = await look(photo);
    if (no !== turnNo) return;
    faces = got.faces;
    head = got.head;
    if (head) stage.marks = marksFrom(head, photo.width, photo.height, stage.deg, spec.hair);
  } catch (e) {
    // 没下载成功也能用，只是要自己拖线
    console.error(e);
  }
  reframe();
  render();
}

function reframe(): void {
  const p = stage.photo;
  if (!p) return;
  stage.frame = autoFrame(spec, stage.marks, ratioOf(spec), p.width, p.height, stage.deg);
  base = stage.frame.w;
  zoom.value = '50';
}
/** 滑块在正中时的框宽 */
let base = 1;

// ---------- 画面 ----------

function render(): void {
  const has = !!stage.photo && spec.mode !== 'pro';
  document.body.classList.toggle('id-photo', has);
  $('id-drop').hidden = has || spec.mode === 'pro';
  $('id-stage').hidden = !has;
  $('id-work').hidden = !has;
  const upload = spec.mode === 'upload';
  $('id-steps').hidden = upload;
  press('[data-id-step]', (b) => b.dataset.idStep === step);
  all('[data-id-part]').forEach((p) => (p.hidden = p.dataset.idPart !== (upload ? 'upload' : step)));
  stage.mode = step === 'head' || upload ? 'head' : 'frame';
  $('id-stage').classList.toggle('plain', upload);
  renderCard();
  if (!has) return;
  $('id-found').textContent = t(head ? 'id.found' : 'id.notfound');
  $('id-linehint').textContent = t(spec.hair ? 'id.linehair' : 'id.linehint');
  update();
  if (upload) renderUpload();
}

/** 头发最高处，转正后的坐标 */
const hairTopY = (h: Head) => marksFrom(h, stage.photo!.width, stage.photo!.height, stage.deg, true).crown;
const value = () => measure(stage.frame, stage.marks);
const roll = () => (head ? head.roll + stage.deg : 0);

function update(): void {
  const v = value();
  stage.good = fits(v, spec);
  stage.band = spec.head ? [spec.head[0], spec.head[1]] : null;
  stage.draw();
  const now = $('id-now');
  now.textContent = spec.head ? t('id.headnow', { v: tall(v.head), r: tallRange(spec.head) }) : t('id.headfree', { v: tall(v.head) });
  now.classList.toggle('good', stage.good);
  $('id-tilt-out').textContent = `${num(stage.deg, 1)}°`;
  if (step === 'save' && spec.mode === 'make') void renderSave();
}

interface Check { state: State; text: string }

function checks(px: ImageData): Check[] {
  const p = stage.photo!;
  const f = stage.frame;
  const v = value();
  const list: Check[] = [];
  const add = (state: State, key: Key, vars: Record<string, string | number> = {}) => void list.push({ state, text: t(key, vars) });
  if (!inside(f, p.width, p.height, stage.deg, Math.max(1, f.w * 0.004))) add('bad', 'id.c.edge');
  const sized = fits({ ...v, top: 0.1, bottom: 0.1, eyes: undefined }, { head: spec.head });
  if (spec.head) add(sized ? 'ok' : 'bad', sized ? 'id.c.head' : 'id.c.headbad', { v: tall(v.head), r: tallRange(spec.head) });
  const placed = (strict: boolean) => fits({ ...v, head: 0 }, { ...spec, head: undefined }, strict) && v.top > 0.01 && v.bottom > 0.02;
  if (!placed(true) && placed(false)) add('warn', 'id.c.eyes', { v: tall(v.eyes!), r: tallRange(spec.eyes!) });
  else add(placed(true) ? 'ok' : 'bad', placed(true) ? 'id.c.pos' : 'id.c.posbad');
  if (Math.abs(v.side) > (spec.center ?? 0.05)) add(spec.center ? 'bad' : 'warn', 'id.c.center');
  if (!head) add('warn', 'id.c.noface');
  else {
    if (faces.length > 1) add('warn', 'id.c.many');
    const r = Math.abs(roll());
    add(r > 4 ? 'warn' : 'ok', r > 4 ? 'id.c.tilt' : 'id.c.level', { n: num(r) });
    if (Math.abs(head.turn) > 0.25) add('warn', 'id.c.turn');
  }
  const need = spec.px?.[0] ?? outputSize(spec, 0).w;
  const k = need / f.w;
  add(k > 1.5 ? 'bad' : k > 1.02 ? 'warn' : 'ok', k > 1.5 ? 'id.c.tiny' : k > 1.02 ? 'id.c.small' : 'id.c.sharp');
  let bg = background(px, v.top + v.head * 0.45);
  // 头发占满上面两个角时，到照片更靠外的地方去看背景
  const [x0, y0] = [Math.max(-p.width / 2, f.x - f.w * 0.3), Math.max(-p.height / 2, f.y - f.h * 0.12)];
  const wide = { x: x0, y: y0, w: Math.min(p.width / 2, f.x + f.w * 1.3) - x0, h: f.y + f.h - y0 };
  const c = stage.render(Math.round((wide.w / wide.h) * 320), 320, wide);
  const around = background(ctx2d(c, true).getImageData(0, 0, c.width, c.height), (f.y - y0 + (v.top + v.head * 0.45) * f.h) / wide.h);
  freeCanvas(c);
  const fills = hairFills(px, v.top, around.rgb);
  if (fills) bg = around;
  if (fills || (head && hairTopY(head) < f.y - f.h * 0.01)) add('warn', 'id.c.hair');
  if (spec.bg) {
    const look = bgColor(bg.rgb, spec.bg);
    add(look === 'bad' ? 'warn' : look, look === 'ok' ? 'id.c.bg' : look === 'warn' ? 'id.c.bgdull' : 'id.c.bgbad', { r: bgName() });
  }
  const messy = bg.mess > 0.04 || bg.uneven > 32;
  add(messy ? 'warn' : 'ok', messy ? 'id.c.mess' : 'id.c.plain');
  if (faces[0]) {
    const s = px.width / f.w;
    const pts = faces[0].pts.map((q) => { const o = turn(q, p.width, p.height, stage.deg); return { x: (o.x - f.x) * s, y: (o.y - f.y) * s }; }) as Face['pts'];
    const uneven = lightRatio(px, pts) > 1.5;
    add(uneven ? 'warn' : 'ok', uneven ? 'id.c.light' : 'id.c.even');
  }
  return list;
}

const ICON: Record<State, string> = { ok: '✓', warn: '!', bad: '×' };
function fill(id: string, list: Check[]): void {
  const order: State[] = ['bad', 'warn', 'ok'];
  $(id).replaceChildren(...[...list].sort((a, b) => order.indexOf(a.state) - order.indexOf(b.state)).map((c) => {
    const li = el('li', '', c.state);
    const mark = el('b', ICON[c.state]);
    mark.setAttribute('aria-hidden', 'true');
    li.append(mark, el('span', c.text));
    return li;
  }));
}
function fillLook(id: string): void {
  const keys: [Key, Record<string, string>?][] = [
    ['id.l.face'], ['id.l.shadow'],
    [spec.glasses === 'no' ? 'id.l.noglasses' : spec.glasses === 'avoid' ? 'id.l.avoidglasses' : 'id.l.glasses'],
    ['id.l.hat'], ['id.l.recent', { n: num(spec.months ?? 6) }],
  ];
  $(id).replaceChildren(...keys.map(([k, v]) => el('li', t(k, v ?? {}))));
}

let made: { blob: Blob; w: number; h: number } | undefined;
let job = 0;
async function renderSave(): Promise<void> {
  const no = ++job;
  made = undefined;
  const save = $<HTMLButtonElement>('id-save');
  const size = outputSize(spec, stage.frame.w);
  save.textContent = `${t('id.save')} (${size.w} × ${size.h})`;
  save.disabled = true;
  $('id-print').hidden = !spec.mm;
  if (spec.mm) $('id-sheet').textContent = t('id.sheet', { n: num(plan().spots.length) });
  fillLook('id-look');
  // 拖动时不停重算会卡，停下来再算
  await new Promise((ok) => setTimeout(ok, 160));
  if (no !== job || !stage.photo) return;
  const view = stage.render(Math.round(320 * ratioOf(spec)), 320);
  const list = checks(ctx2d(view, true).getImageData(0, 0, view.width, view.height));
  const preview = $<HTMLCanvasElement>('id-preview');
  preview.width = view.width;
  preview.height = view.height;
  ctx2d(preview).drawImage(view, 0, 0);
  freeCanvas(view);
  const blank = !inside(stage.frame, stage.photo.width, stage.photo.height, stage.deg, Math.max(1, stage.frame.w * 0.004));
  $<HTMLButtonElement>('id-sheet').disabled = blank;
  const show = (extra: Check[]) => {
    const every = [...list, ...extra];
    fill('id-checks', every);
    const bad = every.filter((c) => c.state === 'bad').length;
    $('id-problems').hidden = !bad;
    $('id-problems').textContent = t('id.problems', { n: num(bad) });
  };
  show([]);
  if (blank) return;
  try {
    const canvas = stage.render(size.w, size.h);
    const [min, max] = spec.kb ?? [null, null];
    const out = await squeeze((q) => encode(canvas, 'jpeg', q), min, max);
    freeCanvas(canvas);
    const bytes = withDpi(new Uint8Array(await out.blob.arrayBuffer()), dpiOf(spec, size.w));
    if (no !== job) return;
    made = { blob: new Blob([bytes], { type: 'image/jpeg' }), ...size };
    show([{ state: out.ok ? 'ok' : 'bad', text: t(out.ok ? 'id.c.kb' : 'id.c.kbbad', { v: formatBytes(made.blob.size), r: kbRange() }) }]);
    save.disabled = false;
  } catch (e) {
    console.error(e);
    toast(t('msg.exportfail'), true);
  }
}

function renderUpload(): void {
  const p = stage.photo;
  if (!p || !file) return;
  const list: Check[] = [];
  const size = `${p.width} × ${p.height} px`;
  if (spec.px) {
    const ok = p.width >= spec.px[0] && p.height >= spec.px[1];
    list.push({ state: ok ? 'ok' : 'bad', text: t(ok ? 'id.up.px' : 'id.up.pxbad', { v: size, r: `${spec.px.join(' × ')} px` }) });
  }
  const kb = file.size / 1024;
  const [lo, hi] = spec.kb ?? [null, null];
  const ok = (lo === null || kb >= lo) && (hi === null || kb <= hi);
  list.push({ state: ok ? 'ok' : 'bad', text: t(ok ? 'id.c.kb' : 'id.c.kbbad', { v: formatBytes(file.size), r: kbRange() }) });
  if (!head) list.push({ state: 'warn', text: t('id.c.noface') });
  else {
    if (faces.length > 1) list.push({ state: 'warn', text: t('id.c.many') });
    const r = Math.abs(head.roll);
    list.push({ state: r > 4 ? 'warn' : 'ok', text: t(r > 4 ? 'id.c.tilt' : 'id.c.level', { n: num(r) }) });
    if (Math.abs(head.turn) > 0.25) list.push({ state: 'warn', text: t('id.c.turn') });
  }
  fill('id-upchecks', list);
  fillLook('id-uplook');
}

// ---------- 打印 ----------

const PAPERS: Record<string, [number, number]> = { '4x6': [101.6, 152.4], a4: [210, 297], letter: [215.9, 279.4] };
const plan = () => sheet(...PAPERS[$<HTMLSelectElement>('id-paper').value], ...(spec.mm as [number, number]));

async function saveSheet(): Promise<void> {
  const s = plan();
  const dot = (mm: number) => Math.round((mm / 25.4) * 300);
  const page = makeCanvas(dot(s.w), dot(s.h));
  const ctx = ctx2d(page);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, page.width, page.height);
  const [w, h] = spec.mm!.map(dot);
  const one = stage.render(w, h);
  // 裁切线画在照片外面一圈，不压住照片
  ctx.fillStyle = '#b8b8b8';
  for (const { x, y } of s.spots) {
    ctx.fillRect(dot(x) - 1, dot(y) - 1, w + 2, h + 2);
    ctx.drawImage(one, dot(x), dot(y));
  }
  freeCanvas(one);
  const blob = await encode(page, 'jpeg', 95);
  freeCanvas(page);
  download(new Blob([withDpi(new Uint8Array(await blob.arrayBuffer()), 300)], { type: 'image/jpeg' }), `${spec.id}_${$<HTMLSelectElement>('id-paper').value}.jpg`);
  toast(t('export.done'));
}

// ---------- 事件 ----------

const go = (s: Step) => { step = s; render(); $('id-steps').scrollIntoView({ block: 'nearest' }); };
all<HTMLButtonElement>('[data-id-step]').forEach((b) => b.addEventListener('click', () => go(b.dataset.idStep as Step)));
$('id-next').addEventListener('click', () => go('frame'));
$('id-next2').addEventListener('click', () => go('save'));
$('id-again').addEventListener('click', () => void find());
$('id-auto').addEventListener('click', () => { reframe(); update(); });
regionSelect.addEventListener('change', () => choose(SPECS.find((s) => s.region === regionSelect.value)!));
docSelect.addEventListener('change', () => choose(SPECS.find((s) => s.id === docSelect.value)!));
zoom.addEventListener('input', () => stage.zoomBy(stage.frame.w / (base * 2 ** ((50 - Number(zoom.value)) / 50))));
tilt.addEventListener('input', () => { stage.rotate(Number(tilt.value)); update(); });
stage.onMarks = () => { reframe(); update(); };
stage.onFrame = () => {
  zoom.value = String(Math.round(50 - 50 * Math.log2(stage.frame.w / base)));
  update();
};
$('id-save').addEventListener('click', () => {
  if (!made) return;
  download(made.blob, `${spec.id}_${made.w}x${made.h}.jpg`);
  toast(t('export.done'));
});
$('id-sheet').addEventListener('click', () => void saveSheet().catch((e) => { console.error(e); toast(t('msg.exportfail'), true); }));
$('id-paper').addEventListener('change', () => update());

function label(): void {
  stage.label('crown', t('id.crown'));
  stage.label('chin', t('id.chin'));
  stage.label('mid', t('id.mid'));
}
onLang(() => { label(); fillSelects(); render(); });

export function start(): void {
  warm();
  spec = startSpec();
  label();
  fillSelects();
  render();
}
/** 离开时放掉照片，不留在内存里。 */
export function close(): void {
  turnNo++;
  job++;
  stage.set(null);
  file = null;
  head = undefined;
  faces = [];
  render();
}
