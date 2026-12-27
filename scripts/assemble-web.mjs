import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const appDist = resolve(root, 'dist');
const landing = resolve(root, 'site');
const output = resolve(root, 'site-dist');

await rm(output, { recursive: true, force: true });
await mkdir(resolve(output, 'app'), { recursive: true });
await cp(landing, output, { recursive: true });

// The site's own pages send their page views to the same events server as the
// app (site/assets/site-menu.js). Its address is the app's VITE_CLOUD_SYNC_URL
// (.env.production, or the build's own environment), written into the copied
// script here so that it is kept in one place only. Without a usable address
// the placeholder becomes empty and the pages send nothing.
const SYNC_PLACEHOLDER = '__HD_SYNC_URL__';
let syncUrl = process.env.VITE_CLOUD_SYNC_URL ?? '';
if (!syncUrl) {
  try {
    const env = await readFile(resolve(root, '.env.production'), 'utf8');
    syncUrl = (env.match(/^VITE_CLOUD_SYNC_URL=(.*)$/m)?.[1] ?? '').trim().replace(/^["']|["']$/g, '');
  } catch {
    // no file: the site's page views stay off
  }
}
syncUrl = syncUrl.trim().replace(/\/$/, '');
if (!/^https:\/\/[a-z0-9.-]+$/i.test(syncUrl)) syncUrl = '';
const siteScript = resolve(output, 'assets', 'site-menu.js');
const siteScriptText = await readFile(siteScript, 'utf8');
if (!siteScriptText.includes(SYNC_PLACEHOLDER)) {
  throw new Error(`site/assets/site-menu.js has no ${SYNC_PLACEHOLDER} to fill in`);
}
await writeFile(siteScript, siteScriptText.replaceAll(SYNC_PLACEHOLDER, syncUrl));
if (!syncUrl) console.warn('No VITE_CLOUD_SYNC_URL: the site pages will not send page views');
await cp(appDist, resolve(output, 'app'), { recursive: true });
const studioDir = resolve(output, 'app', 'model-studio');
await mkdir(studioDir, { recursive: true });
const appHtml = await readFile(resolve(appDist, 'index.html'), 'utf8');

// The same app shell is served at three URLs. Search engines read three
// identical titles as duplicates and pick one at random, so each copy says
// which page it is: its own title and canonical, or noindex for the tool that
// is not meant to be found.
const ORIGIN = 'https://homedesignerapp.com';
const TITLE = /<title>[^<]*<\/title>/;
if (!TITLE.test(appHtml) || !appHtml.includes('</head>')) {
  throw new Error('App index.html has no <title> or </head> to specialise');
}
// A page that is not the app itself (the forum) gets its own search snippet;
// every other copy keeps the app's description untouched.
const DESCRIPTION = /<meta\s+name="description"\s+content="[^"]*"\s*\/>/;
const OG_DESCRIPTION = /<meta\s+property="og:description"\s+content="[^"]*"\s*\/>/;
if (!DESCRIPTION.test(appHtml) || !OG_DESCRIPTION.test(appHtml)) {
  throw new Error('App index.html has no description or og:description to specialise');
}
const withDescription = (html, description) =>
  description
    ? html
        .replace(DESCRIPTION, `<meta name="description" content="${description}" />`)
        .replace(OG_DESCRIPTION, `<meta property="og:description" content="${description}" />`)
    : html;
const forSearch = (html, { title, path, noindex, description }) =>
  withDescription(html, description)
    .replace(TITLE, `<title>${title}</title>`)
    .replace(
      '</head>',
      noindex
        ? '  <meta name="robots" content="noindex" />\n  </head>'
        : `  <link rel="canonical" href="${ORIGIN}${path}" />\n  </head>`,
    );
const underApp = (html) => html.replace('<head>', '<head>\n    <base href="/app/" />');

await writeFile(
  resolve(output, 'app', 'index.html'),
  forSearch(appHtml, {
    title: 'HomeDesigner Web App — Draw Floor Plans Online in 2D &amp; 3D',
    path: '/app/',
  }),
);
await writeFile(
  resolve(studioDir, 'index.html'),
  underApp(forSearch(appHtml, { title: 'HomeDesigner Model Studio', noindex: true })),
);
const communityDir = resolve(output, 'community');
await mkdir(communityDir, { recursive: true });
await writeFile(
  resolve(communityDir, 'index.html'),
  underApp(
    forSearch(appHtml, {
      title: 'HomeDesigner Community — Home Designs Shared by Users',
      path: '/community/',
      description:
        'The HomeDesigner forum: ask how-to questions, share your floor plans and renders, suggest features and report bugs to the team.',
    }),
  ),
);
await cp(resolve(appDist, 'privacy.html'), resolve(output, 'privacy.html'));
await cp(resolve(appDist, 'CNAME'), resolve(output, 'CNAME'));

// Fail the deployment build if Vite ever stops using a per-deployment asset
// namespace, or if the real 404 page disappears and Cloudflare Pages would
// resume its SPA fallback for missing JavaScript files.
const assetReferences = [...appHtml.matchAll(/(?:src|href)="\.\/assets\/([^/]+)\//g)];
const assetNamespaces = new Set(assetReferences.map((match) => match[1]));
if (assetReferences.length === 0 || assetNamespaces.size !== 1) {
  throw new Error('Expected every app entry asset to share one deployment namespace');
}
await readFile(resolve(output, '404.html'), 'utf8');

console.log(
  `Assembled web deployment at ${output} (asset namespace: ${[...assetNamespaces][0]})`,
);
