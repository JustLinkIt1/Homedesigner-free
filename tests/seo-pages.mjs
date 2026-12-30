// Run after npm run build:web to check the assembled app and marketing site.
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { KITCHEN_LAYOUTS, KITCHEN_CODES } from '../scripts/kitchen-layouts-data.mjs';

const root = resolve(import.meta.dirname, '../site-dist');
const origin = 'https://homedesignerapp.com';
const read = file => readFileSync(resolve(root, file), 'utf8');
const entries = [...read('sitemap.xml').matchAll(/<loc>(.*?)<\/loc>/g)].map(m => m[1]);
const urls = new Set(entries);
assert.equal(urls.size, entries.length, 'duplicate sitemap URL');
const titles = new Set();
const descriptions = new Set();
const pages = new Map();
for (const url of urls) {
  const { pathname } = new URL(url);
  assert.equal(url, origin + pathname);
  const html = read(pathname.slice(1) + 'index.html');
  pages.set(url, html);
  assert(html.includes(`rel="canonical" href="${url}"`), `wrong canonical ${url}`);
  assert(!/<meta [^>]*noindex/i.test(html), `noindex ${url}`);
  const title = html.match(/<title>(.+?)<\/title>/)?.[1];
  const description = html.match(/name="description"\s+content="([^"]+)"/)?.[1];
  assert(title && !titles.has(title), `missing or duplicate title ${url}`);
  assert(description && !descriptions.has(description), `missing or duplicate description ${url}`);
  titles.add(title);
  descriptions.add(description);
  for (const [, json] of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) JSON.parse(json);
}
const linked = new Set();
for (const [url, html] of pages) {
  const base = new URL(html.match(/<base href="([^"]+)"/)?.[1] ?? url, url);
  for (const [, target] of html.matchAll(/rel="alternate" hreflang="[^"]+" href="([^"]+)"/g)) {
    const reverse = pages.get(target)?.matchAll(/rel="alternate" hreflang="[^"]+" href="([^"]+)"/g);
    assert(reverse && Array.from(reverse).some(m => m[1] === url), `missing return link ${target} to ${url}`);
  }
  for (const [, href] of html.matchAll(/<(?:a|img|script|video)\b[^>]*?\s(?:href|src)="([^"]+)"/g)) {
    const link = new URL(href.replaceAll('&amp;', '&'), base);
    if (link.origin !== origin) continue;
    const dest = link.pathname.slice(1);
    const file = link.pathname.endsWith('/') ? dest + 'index.html' : dest;
    assert(existsSync(resolve(root, file)) || existsSync(resolve(root, file + '.html')), `${url} missing ${href}`);
    if (url !== origin + link.pathname) linked.add(link.pathname);
  }
}
for (const path of ['/bedroom-planner/', '/living-room-layout/', '/dwg-to-3d/']) {
  assert(linked.has(path) && urls.has(origin + path), `unlisted guide ${path}`);
}
for (const path of ['/room-planner/', '/de/raumplaner/', '/fr/amenagement-interieur/', '/es/planificador-de-habitaciones/']) {
  const html = pages.get(origin + path);
  assert(html.includes('data-open') && html.includes('/assets/room-starter.js'), `missing planner on ${path}`);
}
const kitchenHero = pages.get(origin + '/kitchen-planner/').split('</section>')[0];
const featuredKitchen = KITCHEN_LAYOUTS.find(layout => kitchenHero.includes(layout.images.view3d.src));
assert(featuredKitchen, 'show a real starter kitchen in the hero');
const kitchenLinks = [...kitchenHero.matchAll(/href="(\/app\/[^"]+#kitchen=[^"]+)"/g)].map(match => match[1]);
assert.equal(kitchenLinks.length, 2, 'link both the kitchen button and preview');
assert(kitchenLinks.every(link => link.endsWith('#kitchen=' + featuredKitchen.slug)), 'open the kitchen pictured');
for (const layout of KITCHEN_LAYOUTS) {
  for (const language of KITCHEN_CODES) {
    const { path, buttons } = layout[language];
    const html = pages.get(origin + path);
    assert(html.includes('#kitchen=' + layout.slug), `missing furnished kitchen on ${path}`);
    for (const { href } of buttons) assert(html.includes(href), `missing empty kitchen on ${path}`);
  }
}
assert(read('app/sample-floor-plan.pdf').startsWith('%PDF-'));
assert(pages.get(origin + '/pdf-floor-plan-to-3d/').includes('/app/sample-floor-plan.pdf'));
const home = pages.get(origin + '/');
assert.equal(home.match(/utm_campaign=home-hero"/g)?.length, 1);
for (const path of ['/upload-floor-plan-free/', '/pdf-floor-plan-to-3d/', '/dxf-to-3d/', '/dwg-to-3d/', '/floor-plan-maker/']) {
  assert(home.split('id="see-it"')[0].includes(`href="${path}"`), `missing hero link ${path}`);
}
// Apple's app banner: once on every site page, never in the app, on the card
// payment page or on another app's page.
const banner = '<meta name="apple-itunes-app" content="app-id=6845379900" />';
const noBanner = path => /^\/(?:app|community|buy|rainbow-unicorn)\//.test(path);
for (const [url, html] of pages) {
  const { pathname } = new URL(url);
  const head = html.split('</head>')[0];
  assert.equal(head.split(banner).length - 1, noBanner(pathname) ? 0 : 1, `App Store banner on ${pathname}`);
}
for (const file of ['app/index.html', 'community/index.html', 'buy/index.html', 'rainbow-unicorn/index.html', '404.html', 'privacy.html']) {
  assert(!read(file).includes('apple-itunes-app'), `no App Store banner in ${file}`);
}
console.log(`Checked ${urls.size} sitemap pages, metadata, structured data and local links.`);
