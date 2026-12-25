import './style.css';
import { $, toast } from './dom';
import { LANGS, getLang, initLang, setLang, t, type Lang } from './i18n';

initLang();

const langSelect = $<HTMLSelectElement>('lang');
for (const [code, { name }] of Object.entries(LANGS)) langSelect.append(new Option(name, code));
langSelect.value = getLang();
langSelect.addEventListener('change', () => setLang(langSelect.value as Lang));

/** 编辑器（含画布库）在选了图片之后才下载，首页保持很小。 */
let app: Promise<typeof import('./editor/app')> | undefined;
const loadApp = () => (app ??= import('./editor/app').catch((e) => { app = undefined; throw e; }));

let opening = false;
async function openFile(file: File | undefined): Promise<void> {
  if (!file || opening) return;
  opening = true;
  document.body.classList.add('loading');
  try {
    const { open } = await loadApp().catch((e) => {
      console.error(e);
      toast(t('msg.loadfail'), true);
      return { open: null };
    });
    await open?.(file);
  } finally {
    opening = false;
    document.body.classList.remove('loading');
  }
}

const input = $<HTMLInputElement>('file');
const pick = (files: Iterable<File> | null | undefined) => {
  const list = [...(files ?? [])];
  void openFile(list.find((f) => f.type.startsWith('image/')) ?? list[0]);
};
input.addEventListener('change', () => { pick(input.files); input.value = ''; });
$('new').addEventListener('click', () => input.click());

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
$('drop').addEventListener('pointerenter', () => void loadApp().catch(() => {}), { once: true });
