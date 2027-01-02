import { LOCALES, getLang, rememberLang, t } from './i18n';
import { PAGES, pagePath, pageTitle, type Page } from './pages';

/**
 * 当前网址对应的页面，由 scripts/pages.mjs 写在 <html> 上：
 *   data-root  回到站点根目录的相对路径
 *   data-page  哪个功能，没有就是首页
 *   data-lang  网址固定的语言（/zh-cn/ 等），没有就跟着访客走
 */
const html = document.documentElement;
const ROOT = new URL(html.dataset.root || import.meta.env.BASE_URL, location.href);
const fromPath = (Object.keys(PAGES) as Page[]).find((p) => PAGES[p].path && location.pathname.endsWith('/' + PAGES[p].path));
/** 打开时的页面。开发服务器没有生成好的页面，看地址判断。 */
export const startPage: Page = (html.dataset.page as Page | undefined) ?? fromPath ?? 'home';
let page: Page = startPage;

const url = (lang: string, p: Page): string => new URL(pagePath(lang, p), ROOT).href;
/** 站内链接用的语言：固定语言的网址留在这种语言里，不带前缀的网址仍然不带。 */
const linkLang = (): string => (html.dataset.lang ? getLang() : 'en');

/** 首页和各功能的完整网址。切换语言会改地址栏，所以不能用相对路径。 */
export const pageUrl = (p: Page): string => url(linkLang(), p);

/** 更新标题、简介、站内链接和语言链接。换语言、换页面时都要调用。 */
export function describe(p: Page = page): void {
  page = p;
  document.title = pageTitle(t, p);
  document.querySelector('meta[name="description"]')?.setAttribute('content', t(PAGES[p].desc));
  document.querySelectorAll<HTMLAnchorElement>('a[data-page]').forEach((a) => (a.href = pageUrl(a.dataset.page as Page)));
  document.getElementById('langs')!.replaceChildren(
    ...LOCALES.map((l) => {
      const a = document.createElement('a');
      a.href = url(l.code, p);
      a.lang = a.hreflang = l.code;
      a.textContent = l.name;
      if (l.code === getLang()) a.setAttribute('aria-current', 'page');
      // 不带语言前缀的网址会跟着上次的选择走，所以点了要记住
      a.addEventListener('click', () => rememberLang(l.code));
      return a;
    }),
  );
}

/** 在固定语言的网址上换了语言：地址也换成那种语言的。 */
export function followLang(): void {
  if (html.dataset.lang && html.dataset.lang !== getLang()) {
    html.dataset.lang = getLang();
    history.replaceState(null, '', url(getLang(), page) + location.hash);
  }
  describe();
}
