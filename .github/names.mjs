// names.mjs <engine> <dist folder> <tag> : are room names cut? Traced sample PDF and the Spanish courtyard home, at four widths and 24 zoom steps.
// The build must expose useDesign and Konva (main.tsx: if (true)). Our server is answered here.
import { createRequire } from 'node:module'; import { createServer } from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const pw = createRequire(process.env.PW_ROOT ?? 'C:/Projects/DeepBlue/squid-work/hd-12315/package.json')('playwright');
const [,, eng, DIST, tag] = process.argv, out = process.env.OUT ?? 'C:/Projects/DeepBlue/squid-work/_tmp/rn/shots'; fs.mkdirSync(out, { recursive: true });
const T = { html: 'text/html', css: 'text/css', js: 'text/javascript', mjs: 'text/javascript', json: 'application/json', svg: 'image/svg+xml', png: 'image/png', webp: 'image/webp', pdf: 'application/pdf', wasm: 'application/wasm', woff2: 'font/woff2' };
const srv = createServer((q, r) => { let f = path.join(DIST, decodeURIComponent(q.url.split('?')[0])); if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html'); if (!fs.existsSync(f)) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', T[f.split('.').pop()] ?? 'application/octet-stream'); r.end(fs.readFileSync(f)); });
await new Promise((ok) => srv.listen(0, ok)); const B = `http://localhost:${srv.address().port}`;
const b = await pw[eng].launch(); let total = 0, totalN = 0;
for (const [w, h] of (process.env.SIZES ?? '390x844,820x1180,1180x820,1366x768').split(',').map((x) => x.split('x').map(Number))) {
  const touch = w < 1300, ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: touch ? 2 : 1, hasTouch: touch, isMobile: touch && eng !== 'firefox', reducedMotion: 'reduce', serviceWorkers: 'block' });
  await ctx.route((u) => u.hostname !== 'localhost', (r) => (/workers\.dev/.test(r.request().url()) ? r.fulfill({ status: 202, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, body: '{}' }) : r.abort()));
  await ctx.addInitScript(() => { navigator.sendBeacon = () => true; for (const [k, v] of Object.entries({ 'homedesigner.tour.v1': 'done', 'homedesigner.tips.v1': 'dismissed', 'homedesigner.seen3d.v1': '1', 'hd-intro-first-played': '1', 'homedesigner.lang.v1': 'en' })) localStorage.setItem(k, v); });
  const p = await ctx.newPage(); p.setDefaultTimeout(60000);
  const shot = (n) => p.screenshot({ path: path.join(out, `${tag}-${eng}-${w}-${n}.png`) });
  const look = () => p.evaluate(() => { const r = []; for (const s of window.Konva.stages) for (const t of s.find('Text')) { if (!t.ellipsis()) continue; const shown = t.textArr.map((x) => x.text).join(' '), bold = t.fontStyle() === 'bold'; r.push({ bold, text: t.text(), shown, lines: t.textArr.length, empty: bold && Math.round(t.height() / t.fontSize() / t.lineHeight()) > t.textArr.length, y: Math.round(t.y() * 100) }); } return r; });
  const sweep = async (what) => {
    const cut = {}; let n = 0, c = 0, e = 0; const z0 = await p.evaluate(() => window.useDesign.getState().zoom);
    for (let i = 0; i < 24; i++) {
      await p.evaluate(([z, W, H]) => { const s = window.useDesign.getState(), all = s.rooms.flatMap((r) => r.points), x = all.map((q) => q.x), y = all.map((q) => q.y); s.setViewport({ x: W / 2 - ((Math.min(...x) + Math.max(...x)) / 2) * z, y: H / 2 - ((Math.min(...y) + Math.max(...y)) / 2) * z }, z); }, [z0 * 0.6 * 1.055 ** i, w, h]);
      await p.waitForTimeout(160); for (const t of await look()) { n++; if (t.empty) e++; if (t.shown !== t.text) { c++; cut[`${t.text} -> ${t.shown}`] = (cut[`${t.text} -> ${t.shown}`] ?? 0) + 1; } }
    }
    total += c; totalN += n; console.log(`${tag} ${eng} ${w}x${h} ${what}: ${c} of ${n} names and areas cut, ${e} plates with an empty line`, JSON.stringify(Object.entries(cut).sort((a, d) => d[1] - a[1]).slice(0, 8)));
    await p.evaluate((z) => window.useDesign.getState().requestFit(), z0); await p.waitForTimeout(900);
  };
  try {
    await p.goto(`${B}/?tab=projects`); await p.locator('.ps-hero-new').click(); await p.locator('.import-btn').first().click(); await p.locator('.modal-body .dropzone').waitFor();
    await p.locator('input[type=file][accept*=pdf]').first().setInputFiles({ name: 'plan.pdf', mimeType: 'application/pdf', buffer: fs.readFileSync(path.join(DIST, 'sample-floor-plan.pdf')) });
    await p.waitForFunction(() => /\d/.test(document.querySelector('.import-foot .btn.primary')?.textContent ?? '')); await p.locator('.import-foot .btn.primary').click(); await p.waitForTimeout(3500);
    await p.evaluate(() => window.useDesign.getState().setView('2d')); await p.waitForTimeout(1500); await shot('traced'); console.log('  as it opens:', JSON.stringify((await look()).map((t) => t.shown))); await sweep('traced plan');
    await p.evaluate(() => { const s = window.useDesign.getState(); ['Kitchen & Dining Room', 'Master Bedroom', 'Wohnzimmer'].forEach((name, i) => s.rooms[i] && s.updateRoom(s.rooms[i].id, { name })); }); await sweep('traced plan, other names');
    await p.evaluate(() => { const s = window.useDesign.getState(); ['寝室', '主卧室', 'Гостиная'].forEach((name, i) => s.rooms[i] && s.updateRoom(s.rooms[i].id, { name })); }); await sweep('traced plan, Japanese, Chinese, Russian');
    await p.goto(`${B}/?home=courtyard`); await p.waitForFunction(() => window.useDesign?.getState().rooms.length > 8); await p.waitForTimeout(2500); await p.evaluate(() => window.useDesign.getState().setView('2d')); await p.waitForTimeout(2500); await shot('courtyard'); await sweep('courtyard home');
  } catch (e) { console.log(`${tag} ${eng} ${w} ERROR`, String(e).slice(0, 300)); await shot('error').catch(() => {}); total += 1000; }
  await ctx.close();
}
console.log(`${tag} ${eng} TOTAL ${total} of ${totalN} cut`); await b.close(); srv.close(); process.exit(process.env.MUST && total ? 1 : 0);
