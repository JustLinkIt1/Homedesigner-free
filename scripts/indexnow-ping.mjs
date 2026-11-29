#!/usr/bin/env node
// IndexNow ping for homedesignerapp.com (Bing, Yandex, Seznam, Naver share it).
// The key is public by design: site/<key>.txt holds the key and is served at
// https://homedesignerapp.com/<key>.txt. To undo: delete that file and the
// "IndexNow" step in .github/workflows/deploy-pages.yml.
//
//   node scripts/indexnow-ping.mjs                 dry run, all sitemap URLs
//   node scripts/indexnow-ping.mjs --send          ping all sitemap URLs
//   node scripts/indexnow-ping.mjs --send --changed <base-sha>
//        ping only pages whose site/ files changed since <base-sha> (deploy step)
import { readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const HOST = 'homedesignerapp.com';
const ORIGIN = `https://${HOST}`;
const args = process.argv.slice(2);
const send = args.includes('--send');
const changedIdx = args.indexOf('--changed');
const base = changedIdx >= 0 ? args[changedIdx + 1] : null;

const keyFiles = readdirSync('site').filter((f) => /^[0-9a-f]{32}\.txt$/.test(f));
if (keyFiles.length !== 1) throw new Error(`expected one IndexNow key file in site/, found ${keyFiles.length}`);
const key = keyFiles[0].slice(0, -4);
if (readFileSync(`site/${keyFiles[0]}`, 'utf8').trim() !== key) throw new Error('key file content does not match its name');

const sitemap = readFileSync('site/sitemap.xml', 'utf8');
const all = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim());

let urls = all;
if (base) {
  let files = [];
  try {
    files = execFileSync('git', ['diff', '--name-only', base, 'HEAD', '--', 'site'], { encoding: 'utf8' })
      .split('\n').filter(Boolean);
  } catch {
    console.log(`indexnow: cannot diff against ${base}; nothing pinged`);
    process.exit(0);
  }
  // site/foo/bar/index.html -> /foo/bar/ ; site/index.html -> /
  const paths = new Set(files
    .filter((f) => f.endsWith('.html'))
    .map((f) => '/' + f.slice('site/'.length).replace(/index\.html$/, '').replace(/\.html$/, '')));
  urls = all.filter((u) => paths.has(new URL(u).pathname));
}

urls = urls.filter((u) => u.startsWith(ORIGIN + '/'));
console.log(`indexnow: ${urls.length} URL(s)${base ? ` changed since ${base.slice(0, 7)}` : ''}${send ? '' : ' (dry run)'}`);
if (!urls.length || !send) { urls.slice(0, 5).forEach((u) => console.log('  ' + u)); process.exit(0); }

const res = await fetch('https://api.indexnow.org/indexnow', {
  method: 'POST',
  headers: { 'content-type': 'application/json; charset=utf-8' },
  body: JSON.stringify({ host: HOST, key, keyLocation: `${ORIGIN}/${key}.txt`, urlList: urls }),
});
console.log(`indexnow: HTTP ${res.status}`);
if (res.status !== 200 && res.status !== 202) process.exit(1);
