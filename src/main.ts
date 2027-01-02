import './style.css';
import { $, toast } from './dom';
import { LOCALES, getLang, initLang, onLang, setLang, t } from './i18n';
import { clearDraft, readSource, readState } from './io/draft';

const langSelect = $<HTMLSelectElement>('lang');
for (const { code, name } of LOCALES) langSelect.append(new Option(name, code));
await initLang().catch((e) => console.error(e));
langSelect.value = getLang();
langSelect.addEventListener('change', () => {
  setLang(langSelect.value).catch((e) => {
    console.error(e);
    langSelect.value = getLang();
    toast(t('msg.loadfail'), true);
  });
});

// ---------- 四个页面：首页、编辑器、多图、证件照 ----------

type View = 'home' | 'editing' | 'multi' | 'idphoto';
/** 证件照有自己的网址，可以直接分享和收藏 */
const ID_HASH = '#id-photo';
let view: View = 'home';
function show(next: View): void {
  view = next;
  document.body.classList.toggle('editing', next === 'editing');
  document.body.classList.toggle('multi', next === 'multi');
  document.body.classList.toggle('idphoto', next === 'idphoto');
  if ((location.hash === ID_HASH) !== (next === 'idphoto')) history.replaceState(null, '', next === 'idphoto' ? ID_HASH : location.pathname + location.search);
  if (next === 'home') void showDraft();
}

/** 编辑器（含画布库）和多图处理都在用到时才下载，首页保持很小。 */
let editor: Promise<typeof import('./editor/app')> | undefined;
const loadEditor = () => (editor ??= import('./editor/app').catch((e) => { editor = undefined; throw e; }));
let multi: Promise<typeof import('./multi/app')> | undefined;
const loadMulti = () => (multi ??= import('./multi/app').then((m) => {
  m.setOnEdit(async (src) => {
    const app = await loadEditor();
    if (await app.openSource(src)) show('editing');
  });
  return m;
}).catch((e) => { multi = undefined; throw e; }));

let idphoto: Promise<typeof import('./idphoto/app')> | undefined;
const loadId = () => (idphoto ??= import('./idphoto/app').catch((e) => { idphoto = undefined; throw e; }));

let busy = false;
async function task(work: () => Promise<void>): Promise<void> {
  if (busy) return;
  busy = true;
  document.body.classList.add('loading');
  try {
    await work();
  } catch (e) {
    console.error(e);
    toast(t('msg.loadfail'), true);
  } finally {
    busy = false;
    document.body.classList.remove('loading');
  }
}

/** 一张进编辑器，多张进多图页。 */
function pick(input: Iterable<File> | null | undefined): void {
  const files = [...(input ?? [])];
  if (!files.length) return;
  const images = files.filter((f) => f.type.startsWith('image/') || /\.hei[cf]$/i.test(f.name));
  if (view === 'multi') {
    if (images.length) void loadMulti().then((m) => m.add(images)); else toast(t('msg.notimage'), true);
    return;
  }
  if (view === 'idphoto') {
    if (images.length) void task(async () => (await loadId()).open(images[0])); else toast(t('msg.notimage'), true);
    return;
  }
  void task(async () => {
    if (view === 'editing' && images.length) {
      // 正在用贴纸工具时，拖入或粘贴的图片当作贴纸放上去
      const app = await loadEditor();
      if (app.wantsImage()) {
        for (const f of images) await app.insertImage(f);
        return;
      }
    }
    if (images.length > 1) {
      if (view === 'editing' && !(await loadEditor()).mayLeave()) return;
      const m = await loadMulti();
      m.clear();
      show('multi');
      void m.add(images);
    } else if (await (await loadEditor()).open(images[0] ?? files[0])) {
      show('editing');
    }
  });
}

const input = $<HTMLInputElement>('file');
input.addEventListener('change', () => { pick(input.files); input.value = ''; });
for (const id of ['drop', 'new', 'multi-add', 'id-drop', 'id-change']) $(id).addEventListener('click', () => input.click());
const openMulti = (mode: 'batch' | 'collage') => task(async () => { (await loadMulti()).setMode(mode); show('multi'); });
$('open-multi').addEventListener('click', () => void openMulti('batch'));
$('open-collage').addEventListener('click', () => void openMulti('collage'));
const openId = () => task(async () => { (await loadId()).start(); show('idphoto'); });
$('open-id').addEventListener('click', () => void openId());
if (location.hash === ID_HASH) void openId();
$('home').addEventListener('click', () => {
  if (view === 'home') return;
  void (async () => {
    if (view === 'editing' && !(await (await loadEditor()).leave())) return;
    if (view === 'idphoto') (await loadId()).close();
    show('home');
  })();
});

// 整个页面都能接住拖入和粘贴的图片
addEventListener('dragover', (e) => {
  e.preventDefault();
  document.body.classList.toggle('dragging', !!e.dataTransfer?.types.includes('Files'));
});
addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('dragging'); });
addEventListener('drop', (e) => {
  e.preventDefault();
  document.body.classList.remove('dragging');
  if (e.dataTransfer?.files.length) pick(e.dataTransfer.files);
});
addEventListener('paste', (e) => {
  const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'));
  if (files.length) { e.preventDefault(); pick(files); }
});

// 鼠标移到上传区时提前下载，点开就能用
$('drop').addEventListener('pointerenter', () => void loadEditor().catch(() => {}), { once: true });

// ---------- 草稿 ----------

async function showDraft(): Promise<void> {
  const state = await readState();
  $('draft').hidden = !state;
  if (!state) return;
  $<HTMLImageElement>('draft-thumb').src = state.thumb;
  $('draft-time').textContent = new Date(state.at).toLocaleString(getLang(), { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}
$('draft-open').addEventListener('click', () => void task(async () => {
  const [state, source] = [await readState(), await readSource()];
  const ok = !!state && !!source && (await (await loadEditor()).openDraft(source, state));
  if (ok) show('editing');
  else {
    await clearDraft();
    await showDraft();
    toast(t('draft.lost'), true);
  }
}));
$('draft-delete').addEventListener('click', () => void clearDraft().then(showDraft));
onLang(() => void showDraft());
void showDraft();
