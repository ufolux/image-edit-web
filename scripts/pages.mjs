/**
 * vite build 之后运行：从 dist/index.html 生成每种语言、每个功能自己的页面，让搜索引擎能直接读到。
 *
 *   dist/index.html                首页（英文；真人打开时仍按浏览器语言或上次的选择显示）
 *   dist/id-photo/index.html       证件照、拼图、批量处理（同上）
 *   dist/zh-cn/id-photo/index.html 固定用一种语言
 *   dist/sitemap.xml
 *
 * 网址和标题的规则在 src/pages.ts，文字都来自 src/i18n/locales/。
 * 直接读 .ts 文件，需要 Node 22.18 以上。
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LOCALES } from '../src/i18n/list.ts';
import { PAGES, pagePath, pageTitle } from '../src/pages.ts';

const SITE = process.env.SITE_URL || 'https://skyfly.xyz/image-edit-web/';
const dist = join(dirname(fileURLToPath(import.meta.url)), '../dist');
const template = readFileSync(join(dist, 'index.html'), 'utf8');

const HREFLANG = { 'zh-CN': 'zh-Hans', 'zh-TW': 'zh-Hant' };
const OG_LOCALE = { en: 'en_US', 'zh-CN': 'zh_CN', 'zh-TW': 'zh_TW', 'pt-BR': 'pt_BR' };
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** 替换一处，找不到就报错，免得 index.html 改了以后悄悄漏掉。 */
function swap(html, find, to) {
  if (typeof find === 'string' ? !html.includes(find) : !find.test(html)) throw new Error(`index.html 里找不到 ${find}`);
  return html.replace(find, to);
}

const messages = {};
for (const l of LOCALES) messages[l.code] = (await import(`../src/i18n/locales/${l.code}.ts`)).default;

/** 每种语言的文案是单独的文件，提前加载省一次往返。文件名对不上就不提前加载，不影响使用。 */
const assets = readdirSync(join(dist, 'assets'));
const localeFile = (code) => {
  const hits = assets.filter((f) => new RegExp(`^${code}-[\\w-]{8}\\.js$`).test(f));
  return hits.length === 1 ? `assets/${hits[0]}` : null;
};

/**
 * 不带语言前缀的页面里写的是英文。访客不看英文时先不显示，等文字换好，免得闪一下。
 * 判断规则和 src/i18n/index.ts 的 matchLocale 一致。
 */
const WAIT = `<script>(function(){var q=new URLSearchParams(location.search).get("lang"),s=null;try{s=localStorage.getItem("image-edit-web:lang")}catch(e){}var t=[q,s].concat(navigator.languages||[navigator.language]).filter(Boolean),k=${JSON.stringify(LOCALES.map((l) => l.code.split('-')[0]))};for(var i=0;i<t.length;i++){var b=t[i].toLowerCase().split("-")[0];if(k.indexOf(b)<0)continue;if(b!="en"){var c=document.documentElement.classList;c.add("wait");setTimeout(function(){c.remove("wait")},3000)}break}})()</script>`;

/** lang 为空表示不带语言前缀、跟着访客走的页面。 */
function render(lang, page) {
  const code = lang ?? 'en';
  const path = pagePath(code, page);
  const root = '../'.repeat(path.split('/').length - 1);
  const t = (key) => {
    const s = messages[code][key];
    if (!s) throw new Error(`${code} 没有 ${key}`);
    return s;
  };
  const title = pageTitle(t, page);
  const description = t(PAGES[page].desc);
  const url = (c) => SITE + pagePath(c, page);
  let html = template;

  // 拼图和批量处理：首页换成自己的标题和说明；证件照：直接显示那个功能
  if (page === 'collage' || page === 'batch') {
    html = swap(html, /<h1 data-i18n="landing.title">[^<]*<\/h1>/, `<h1 data-i18n="${PAGES[page].title}"></h1>\n      <p class="lead" data-i18n="${PAGES[page].desc}"></p>`);
  } else if (page === 'id') {
    html = swap(html, '<body>', '<body class="idphoto">');
    html = swap(html, '<h2 data-i18n="landing.id"></h2>', `<h1 data-i18n="${PAGES.id.title}"></h1>\n          <p class="lead" data-i18n="${PAGES.id.desc}"></p>`);
    html = swap(html, /<h1 data-i18n="landing.title">[^<]*<\/h1>/, '<h2 data-i18n="landing.title"></h2>');
  }
  html = html.replace(/(<(\w+)\b[^>]*\bdata-i18n="([^"]+)"[^>]*>)[^<]*(?=<\/\2>)/g, (_, open, __, key) => open + esc(t(key)));

  const head = [
    `<link rel="canonical" href="${url(code)}" />`,
    ...LOCALES.map((l) => `<link rel="alternate" hreflang="${HREFLANG[l.code] ?? l.code}" href="${url(l.code)}" />`),
    `<link rel="alternate" hreflang="x-default" href="${url('en')}" />`,
    '<meta property="og:type" content="website" />',
    `<meta property="og:site_name" content="${esc(t('app.name'))}" />`,
    `<meta property="og:title" content="${esc(title)}" />`,
    `<meta property="og:description" content="${esc(description)}" />`,
    `<meta property="og:url" content="${url(code)}" />`,
    `<meta property="og:locale" content="${OG_LOCALE[code] ?? code}" />`,
    `<meta property="og:image" content="${SITE}share.png" />`,
    '<meta property="og:image:width" content="1200" />',
    '<meta property="og:image:height" content="630" />',
    '<meta name="twitter:card" content="summary_large_image" />',
  ].join('\n    ');

  const attrs = [
    `lang="${code}"`,
    `dir="${LOCALES.find((l) => l.code === code).rtl ? 'rtl' : 'ltr'}"`,
    root && `data-root="${root}"`,
    page !== 'home' && `data-page="${page}"`,
    lang && `data-lang="${lang}"`,
  ].filter(Boolean).join(' ');
  const preload = lang && localeFile(lang);
  html = swap(html, /<html[^>]*>/, `<html ${attrs}>`);
  html = swap(html, /<title>[^<]*<\/title>/, () => `<title>${esc(title)}</title>\n    ${head}`);
  html = swap(html, /(<meta name="description" content=")[^"]*"/, (_, a) => `${a}${esc(description)}"`);
  html = swap(html, /<!--(?:(?!-->).)*-->\s*<script data-wait>.*?<\/script>/, () => (lang ? (preload ? `<link rel="modulepreload" href="./${preload}" crossorigin />` : '') : WAIT));
  html = swap(html, /(<nav class="langs"[^>]*>)/, (a) =>
    a + LOCALES.map((l) => `<a href="${root || './'}${pagePath(l.code, page)}" lang="${l.code}" hreflang="${l.code}"${l.code === code ? ' aria-current="page"' : ''}>${esc(l.name)}</a>`).join(''));
  html = html.replace(/(<a class="ghost" id="[\w-]+" href=")[^"]*(" data-page="(\w+)")/g, (_, a, b, p) => a + (root || './') + pagePath(code, p) + b);

  // 没设置 BASE_PATH 时资源是相对路径，子目录里要往上找
  if (root) html = html.replace(/(\s(?:href|src)=")\.\/((?:assets\/|favicon)[^"]*")/g, (_, a, file) => a + root + file);

  mkdirSync(join(dist, path), { recursive: true });
  writeFileSync(join(dist, path, 'index.html'), html);
  return url(code);
}

const urls = [];
for (const l of LOCALES) for (const page of Object.keys(PAGES)) urls.push(render(l.code === 'en' ? null : l.code, page));

writeFileSync(
  join(dist, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${u}</loc></url>`).join('\n')}\n</urlset>\n`,
);
console.log(`生成了 ${urls.length} 个页面和 sitemap.xml`);
