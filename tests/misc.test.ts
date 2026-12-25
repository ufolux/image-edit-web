import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { formatBytes, formatFor, outputName } from '../src/core/format';
import { History } from '../src/core/history';
import { arrowOutline, contrastColor, penPath } from '../src/core/shapes';
import { LOCALES, matchLocale, type Messages } from '../src/i18n';
import zh from '../src/i18n/locales/zh-CN';

describe('历史', () => {
  it('撤销、重做，新操作会丢掉重做', () => {
    const h = new History<number>();
    h.reset(0);
    h.push(1);
    h.push(2);
    expect(h.undo()).toBe(1);
    expect(h.redo()).toBe(2);
    h.undo();
    h.push(3);
    expect(h.canRedo).toBe(false);
    expect(h.undo()).toBe(1);
  });
  it('没变化不记，超出上限丢最旧的', () => {
    const h = new History<{ v: number }>(3);
    h.reset({ v: 0 });
    expect(h.push({ v: 0 })).toBe(false);
    for (let v = 1; v <= 5; v++) h.push({ v });
    let n = 0;
    while (h.undo()) n++;
    expect(n).toBe(2);
    expect(h.current).toEqual({ v: 3 });
  });
});

describe('文件名和大小', () => {
  it('换扩展名，去掉不能用的字符', () => {
    expect(outputName('照片.HEIC', 'jpeg', '已修')).toBe('照片-已修.jpg');
    expect(outputName('a/b:c.png', 'webp', 'fixed')).toBe('a_b_c-fixed.webp');
    expect(outputName('.png', 'png', 'x')).toBe('image-x.png');
  });
  it('默认格式跟原图走', () => {
    expect(['image/jpeg', 'image/webp', 'image/gif', ''].map(formatFor)).toEqual(['jpeg', 'webp', 'png', 'png']);
  });
  it('大小', () => expect([500, 2048, 3 * 1024 * 1024].map(formatBytes)).toEqual(['500 B', '2 KB', '3.00 MB']));
});

describe('形状', () => {
  it('箭头不超出两个端点', () => {
    for (const len of [3, 50, 800]) {
      const xs = arrowOutline(len, 10).map((p) => p.x);
      expect(Math.max(...xs)).toBeCloseTo(len / 2);
      expect(Math.min(...xs)).toBeGreaterThanOrEqual(-len / 2 - 5);
    }
  });
  it('画笔路径从第一点到最后一点，点一下也有痕迹', () => {
    expect(penPath([{ x: 1, y: 2 }, { x: 5, y: 6 }, { x: 9, y: 9 }])).toMatch(/^M 1 2 .* L 9 9$/);
    expect(penPath([{ x: 3, y: 3 }])).toContain('L');
  });
  it('描边用对比色', () => expect([contrastColor('#ffffff'), contrastColor('#e5342b')]).toEqual(['#111111', '#ffffff']));
});

describe('多语言', () => {
  const files = import.meta.glob<{ default: Messages }>('../src/i18n/locales/*.ts', { eager: true });
  const keys = Object.keys(zh).sort();
  // 像素上限有“万像素”和“百万像素”两种说法
  const vars = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => (m[1] === 'mp' ? 'max' : m[1])).sort();
  it.each(LOCALES.map((l) => l.code))('%s 的词条齐全，占位符一致', (code) => {
    const dict = files[`../src/i18n/locales/${code}.ts`].default;
    expect(Object.keys(dict).sort()).toEqual(keys);
    for (const k of keys as (keyof Messages)[]) {
      expect(dict[k].trim(), k).not.toBe('');
      expect(vars(dict[k]), k).toEqual(vars(zh[k]));
    }
  });
  it('页面里用到的键都存在', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    const used = [...html.matchAll(/data-i18n(?:-label|-hint)?="([^"]+)"/g)].map((m) => m[1]);
    expect(used.length).toBeGreaterThan(80);
    expect(used.filter((k) => !(k in zh))).toEqual([]);
  });
  it('浏览器语言对应到支持的语言', () => {
    expect(matchLocale(['zh-HK', 'en'])).toBe('zh-TW');
    expect(matchLocale(['zh-Hans-SG'])).toBe('zh-CN');
    expect(matchLocale(['pt-PT'])).toBe('pt-BR');
    expect(matchLocale(['nl-NL', 'fr-CA'])).toBe('fr');
    expect(matchLocale(['nl'])).toBe('en');
  });
});
