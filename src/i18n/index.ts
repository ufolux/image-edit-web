import { en } from './en';
import { zh, type Key } from './zh';

/** 新增语言：加一个和 zh.ts 同样键的文件，再在这里登记一行。 */
export const LANGS = {
  'zh-CN': { name: '简体中文', dict: zh as Record<Key, string> },
  en: { name: 'English', dict: en },
} as const;
export type Lang = keyof typeof LANGS;
export type { Key };

const STORE = 'image-edit-web:lang';

export function pickLang(saved: string | null, prefs: readonly string[]): Lang {
  if (saved && saved in LANGS) return saved as Lang;
  for (const p of prefs) {
    const tag = p.toLowerCase();
    if (tag.startsWith('zh')) return 'zh-CN';
    if (tag.startsWith('en')) return 'en';
  }
  return 'en';
}

let lang: Lang = 'zh-CN';
const listeners = new Set<() => void>();

export const getLang = (): Lang => lang;
export const onLang = (fn: () => void): void => void listeners.add(fn);

export function t(key: Key, vars: Record<string, string | number> = {}): string {
  return LANGS[lang].dict[key].replace(/\{(\w+)\}/g, (all, k: string) => (k in vars ? String(vars[k]) : all));
}

/** data-i18n 换文字，data-i18n-label 换图标按钮的提示和读屏名称。 */
export function translate(root: ParentNode): void {
  root.querySelectorAll<HTMLElement>('[data-i18n]').forEach((el) => (el.textContent = t(el.dataset.i18n as Key)));
  root.querySelectorAll<HTMLElement>('[data-i18n-label]').forEach((el) => {
    const s = t(el.dataset.i18nLabel as Key);
    el.setAttribute('aria-label', s);
    if (el.tagName === 'BUTTON') el.title = s;
  });
}

function show(): void {
  document.documentElement.lang = lang;
  document.title = t('app.title');
  document.querySelector('meta[name="description"]')?.setAttribute('content', t('app.desc'));
  translate(document);
  listeners.forEach((fn) => fn());
}

export function setLang(next: Lang): void {
  lang = next;
  try { localStorage.setItem(STORE, next); } catch { /* 隐私模式下存不了，不影响使用 */ }
  show();
}

export function initLang(): void {
  let saved: string | null = null;
  try { saved = localStorage.getItem(STORE); } catch { /* 同上 */ }
  lang = pickLang(saved, navigator.languages ?? [navigator.language]);
  show();
}
