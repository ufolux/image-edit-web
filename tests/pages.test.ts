import { describe, expect, it } from 'vitest';
import { LOCALES, type Messages } from '../src/i18n';
import { PAGES, pagePath, pageTitle, type Page } from '../src/pages';

const files = import.meta.glob<{ default: Messages }>('../src/i18n/locales/*.ts', { eager: true });
const pages = Object.keys(PAGES) as Page[];

describe('每个页面的网址、标题和简介', () => {
  it('英文不带语言前缀，其他语言带', () => {
    expect([pagePath('en', 'home'), pagePath('en', 'id'), pagePath('zh-CN', 'home'), pagePath('pt-BR', 'collage')]).toEqual(['', 'id-photo/', 'zh-cn/', 'pt-br/collage/']);
  });
  it.each(LOCALES.map((l) => l.code))('%s 的标题和简介不重复，标题里有站名', (code) => {
    const m = files[`../src/i18n/locales/${code}.ts`].default;
    const titles = pages.map((p) => pageTitle((k) => m[k], p));
    expect(new Set(titles).size).toBe(pages.length);
    expect(new Set(pages.map((p) => m[PAGES[p].desc])).size).toBe(pages.length);
    for (const s of titles) expect(s.endsWith(` | ${m['app.name']}`)).toBe(true);
  });
});
