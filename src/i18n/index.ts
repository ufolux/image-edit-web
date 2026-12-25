/** 界面多语言。每种语言是单独的 chunk，只下载当前这一种。 */
import type zh from './locales/zh-CN';

export type Key = keyof typeof zh;
export type Messages = Record<Key, string>;

export const LOCALES: readonly { code: string; name: string; rtl?: boolean }[] = [
  { code: 'en', name: 'English' },
  { code: 'zh-CN', name: '简体中文' },
  { code: 'zh-TW', name: '繁體中文' },
  { code: 'es', name: 'Español' },
  { code: 'fr', name: 'Français' },
  { code: 'de', name: 'Deutsch' },
  { code: 'pt-BR', name: 'Português (Brasil)' },
  { code: 'ru', name: 'Русский' },
  { code: 'ja', name: '日本語' },
  { code: 'ko', name: '한국어' },
  { code: 'ar', name: 'العربية', rtl: true },
  { code: 'hi', name: 'हिन्दी' },
];

const STORE = 'image-edit-web:lang';
const loaders = import.meta.glob<{ default: Messages }>('./locales/*.ts');
const listeners = new Set<() => void>();
let lang = 'zh-CN';
let dict = {} as Messages;

/** 把浏览器给的语言标签对应到支持的语言。 */
export function matchLocale(tags: readonly string[]): string {
  for (const raw of tags) {
    const tag = raw.toLowerCase();
    if (tag.startsWith('zh')) return /hant|tw|hk|mo/.test(tag) ? 'zh-TW' : 'zh-CN';
    if (tag.startsWith('pt')) return 'pt-BR';
    const hit = LOCALES.find((l) => l.code === tag.split('-')[0]);
    if (hit) return hit.code;
  }
  return 'en';
}

export const getLang = (): string => lang;
export const onLang = (fn: () => void): void => void listeners.add(fn);

export function t(key: Key, vars: Record<string, string | number> = {}): string {
  return (dict[key] ?? key).replace(/\{(\w+)\}/g, (all, k: string) => (k in vars ? String(vars[k]) : all));
}

/** data-i18n 换文字，data-i18n-label 换图标按钮的提示和读屏名称，data-i18n-hint 换输入框提示。 */
export function translate(root: ParentNode): void {
  root.querySelectorAll<HTMLElement>('[data-i18n]').forEach((el) => (el.textContent = t(el.dataset.i18n as Key)));
  root.querySelectorAll<HTMLElement>('[data-i18n-label]').forEach((el) => {
    const s = t(el.dataset.i18nLabel as Key);
    el.setAttribute('aria-label', s);
    if (el.tagName === 'BUTTON') el.title = s;
  });
  root.querySelectorAll<HTMLInputElement>('[data-i18n-hint]').forEach((el) => (el.placeholder = t(el.dataset.i18nHint as Key)));
}

export async function setLang(code: string, save = true): Promise<void> {
  const next = LOCALES.find((l) => l.code === code) ?? LOCALES[0];
  dict = (await loaders[`./locales/${next.code}.ts`]()).default;
  lang = next.code;
  if (save) {
    try { localStorage.setItem(STORE, lang); } catch { /* 隐私模式下存不了，不影响使用 */ }
  }
  const root = document.documentElement;
  root.lang = lang;
  root.dir = next.rtl ? 'rtl' : 'ltr';
  document.title = t('app.title');
  document.querySelector('meta[name="description"]')?.setAttribute('content', t('app.desc'));
  translate(document);
  root.classList.remove('wait');
  listeners.forEach((fn) => fn());
}

/** 选语言的顺序：地址栏 ?lang=、上次选的、浏览器语言、英文。 */
export async function initLang(): Promise<void> {
  let saved: string | null = null;
  try { saved = localStorage.getItem(STORE); } catch { /* 同上 */ }
  const url = new URLSearchParams(location.search).get('lang');
  await setLang(matchLocale([url, saved, ...(navigator.languages ?? [navigator.language])].filter((s): s is string => !!s)), false);
}
