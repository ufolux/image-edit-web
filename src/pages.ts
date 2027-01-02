/**
 * 每个功能、每种语言各有自己的网址，这里是网址和标题的规则。
 * 网页运行时和构建脚本 scripts/pages.mjs 共用，所以这个文件不引用别的模块。
 *
 * 英文不带语言前缀（/id-photo/），其他语言带（/zh-cn/id-photo/）。
 */
import type { Key } from './i18n';

export const PAGES = {
  home: { path: '', title: 'app.title', desc: 'app.desc' },
  id: { path: 'id-photo/', title: 'page.id.title', desc: 'page.id.desc' },
  collage: { path: 'collage/', title: 'page.collage.title', desc: 'page.collage.desc' },
  batch: { path: 'batch/', title: 'page.batch.title', desc: 'page.batch.desc' },
} as const satisfies Record<string, { path: string; title: Key; desc: Key }>;
export type Page = keyof typeof PAGES;

/** 相对站点根目录的路径。 */
export const pagePath = (lang: string, page: Page): string => (lang === 'en' ? '' : `${lang.toLowerCase()}/`) + PAGES[page].path;

/** 浏览器标签和搜索结果里的标题：首页的已经带了站名，别的页面在后面加上。 */
export const pageTitle = (t: (key: Key) => string, page: Page): string => t(PAGES[page].title) + (page === 'home' ? '' : ` | ${t('app.name')}`);
