// Free-state probe: which Pro catalogue items each sample contains, and what a free user sees.
import { readFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { startRig, newPhone, PROMO_ROOT, APP_ROOT, APP_VERSION, BASE } from './rig.mjs';
const cat = readFileSync(join(APP_ROOT, 'src/data/furnitureCatalog.ts'), 'utf8').split('\n');
const pro = {}; const all = {};
cat.forEach((l, i) => { const m = l.match(/\{ type: '([^']+)',( pro: true,)? name: '([^']+)'/); if (m) { all[m[1]] = { name: m[3], line: i + 1, pro: !!m[2] }; } });
const out = join(PROMO_ROOT, 'store', 'play-frames-raw', 'free-probe'); mkdirSync(out, { recursive: true });
const { browser, stop } = await startRig();
console.log('version', APP_VERSION);
for (const title of ['Sunlit open-plan home', 'Maple family house', 'Suburban classic']) {
  const { ctx, page } = await newPhone(browser);
  await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForSelector('.tpl-card', { timeout: 120000 });
  await page.waitForTimeout(800);
  if (title.startsWith('Sunlit')) await page.screenshot({ path: join(out, 'home.png') });
  await page.locator('.tpl-card', { hasText: title }).first().click();
  await page.waitForSelector('.toolbar');
  await page.waitForTimeout(2500);
  const st = await page.evaluate(() => {
    const s = window.useDesign.getState();
    const keys = Object.keys(s).filter((k) => typeof s[k] !== 'function');
    const f = s.furniture || [];
    return { isPro: window.useProStore.getState().isPro, keys, theme: document.documentElement.getAttribute('data-theme'),
      items: f.map((x) => ({ type: x.type, floor: x.floorId, x: Math.round(x.x), y: Math.round(x.y) })), floors: s.floors, active: s.activeFloorId };
  });
  console.log('==', title, 'isPro', st.isPro, 'theme', st.theme, 'active', st.active, JSON.stringify((st.floors||[]).map(f=>[f.id,f.name])));
  if (!st.items.length) console.log('keys', st.keys.join(','));
  const by = {};
  for (const it of st.items) { const k = it.type + '@' + it.floor; (by[k] ||= []).push(`${it.x},${it.y}`); }
  for (const [k, v] of Object.entries(by)) { const t = k.split('@')[0]; const c = all[t]; console.log(c?.pro ? 'PRO ' : 'free', k, c ? `${c.name} L${c.line}` : '??', v.join(' ')); }
  await page.screenshot({ path: join(out, `${title.split(' ')[0]}-2d.png`) });
  await ctx.close();
}
await stop();
