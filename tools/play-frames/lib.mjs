// Frame helpers shared by frames.mjs (and by ad-hoc exploration).
import { BASE } from './rig.mjs';

/** The app's own translation of an English source string, in the language the
 *  page is showing (src/lib/i18n.ts, the same module instance as the app: the
 *  dev server serves it at this URL). Unknown strings come back in English. */
export const tr = (page, s) => page.evaluate(async (s) => (await import('/src/lib/i18n.ts')).t(s), s);
export const uiLang = (page) => page.evaluate(async () => ({ lang: (await import('/src/lib/i18n.ts')).useLang.getState().lang, html: document.documentElement.lang }));

/** Visible text inside the captured area, one string per text node. */
export const visibleText = (page, cropTop = 0) => page.evaluate((cropTop) => {
  const out = [];
  const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = tw.nextNode(); n; n = tw.nextNode()) {
    const el = n.parentElement; const s = n.textContent.trim();
    if (!el || !s || el.closest('script,style')) continue;
    const r = el.getBoundingClientRect(); const st = getComputedStyle(el);
    if (r.width > 0 && r.height > 0 && st.display !== 'none' && st.visibility !== 'hidden' && r.bottom > cropTop && r.top < innerHeight && r.right > 0 && r.left < innerWidth) out.push(s);
  }
  return out;
}, cropTop);

export async function openSample(page, enTitle) {
  await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForSelector('.tpl-card', { timeout: 120000 });
  await page.waitForTimeout(800);
  const title = await tr(page, enTitle);
  console.log('ui', JSON.stringify(await uiLang(page)), 'sample', title);
  await page.locator('.tpl-card', { hasText: title }).first().click();
  await page.waitForSelector('.toolbar');
  await ownPro(page);
  console.log('free swap', JSON.stringify(await freeOnly(page)));
  await page.waitForTimeout(2500); // plan fit + sprites decode
  await clearSelection(page);
}

/** Entitlement cannot be faked in a production web build (by design), so the
 *  dev seam is the only way to show the app as a Pro owner sees it: no "Pro"
 *  chip on the canvas, no crowns, no PRO tags. Nothing else changes. */
// 23 Nov: the listing sells the FREE app, so the hook is off unless PRO=1.
export const PRO = process.env.PRO === "1";
export const ownPro = (page) => (PRO ? page.evaluate(() => window.useProStore.setState({ isPro: true })) : Promise.resolve());

/** Free frames: the bundled samples are furnished with Pro catalogue items.
 *  Swap each for a free item (or remove it) with the store's own add/delete
 *  actions, the same edits a free user makes by hand. Returns what was done. */
const FREE_SWAP = {
  modern_sofa: "sofa", round_coffee_table: "coffee_table", tea_table: "coffee_table", tall_side_table: "side_table",
  wooden_dining_chair: "dining_chair", round_dining_table: "dining_table", island: "counter",
  display_cabinet: "bookshelf", sideboard: "bookshelf", worn_bookshelf: "bookshelf", clay_planter: "large_plant",
  vanity: "sink", dishwasher: "cabinets", ...(process.env.SWAP ? JSON.parse(process.env.SWAP) : {}),
};
export async function freeOnly(page) {
  if (PRO) return [];
  const proTypes = (await import("node:fs")).readFileSync((await import("node:path")).join((await import("./rig.mjs")).APP_ROOT, "src/data/furnitureCatalog.ts"), "utf8")
    .split(/\r?\n/).map((l) => l.match(/\{ type: '([^']+)', pro: true/)).filter(Boolean).map((m) => m[1]);
  return page.evaluate(({ proTypes, swap }) => {
    const done = [];
    const s = () => window.useDesign.getState();
    for (const it of [...s().furniture]) {
      if (!proTypes.includes(it.type)) continue;
      const to = swap[it.type];
      if (to) s().addFurniture(to, { ...it.position }, { rotation: it.rotation, ...(it.elevation != null ? { elevation: it.elevation } : {}) });
      s().deleteById("furniture", it.id);
      done.push(it.type + (to ? ">" + to : ">removed"));
    }
    s().clearSelection();
    const left = s().furniture.filter((f) => proTypes.includes(f.type)).map((f) => f.type);
    const openings = (s().openings || s().walls.flatMap((w) => w.openings || [])).map((o) => o.type);
    return { done, left, proOpenings: openings.filter((t) => proTypes.includes(t)), openingTypes: [...new Set(openings)] };
  }, { proTypes, swap: FREE_SWAP });
}
export const clearSelection = (page) => page.evaluate(() => window.useDesign.getState().clearSelection());

export async function to3d(page, settleMs = 9000) {
  await page.click('.view-toggle button:nth-child(2)');
  await page.waitForFunction(() => !!window.__r3f && !!window.__r3f().controls, null, { timeout: 180000 });
  await ownPro(page);
  await page.waitForTimeout(settleMs); // models + textures stream in
  await clearSelection(page);
}

/** Orbit camera: target in metres, azimuth/elevation in degrees, distance in
 *  metres. Same result as dragging and pinching, but repeatable. az 0 = looking
 *  north (toward -z) from the south side; az 45 = from the south-west corner. */
export async function setOrbit(page, { target, az, el, dist, near }) {
  const info = await page.evaluate(({ target, az, el, dist, near }) => {
    const s = window.__r3f();
    const a = (az * Math.PI) / 180, e = (el * Math.PI) / 180;
    const off = [-Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)];
    const cam = target.map((t, i) => t + off[i] * dist);
    // `near`: same camera, same view, but the orbit target is slid along the
    // view ray to `near` metres from the camera. The app draws its camera
    // anchor puck on the floor under the target; a near target puts the puck
    // below the bottom edge of the screen (what dollying in by hand does).
    const tg = near ? cam.map((c, i) => c - off[i] * near) : target;
    s.controls.target.set(tg[0], tg[1], tg[2]);
    s.camera.position.set(cam[0], cam[1], cam[2]);
    s.controls.update();
    s.invalidate();
    const p = s.camera.position.clone().set(s.controls.target.x, 0, s.controls.target.z).project(s.camera);
    return { target: s.controls.target.toArray().map((v) => +v.toFixed(2)), cam: s.camera.position.toArray().map((v) => +v.toFixed(2)),
      puckPx: [Math.round(((p.x + 1) / 2) * innerWidth), Math.round(((1 - p.y) / 2) * innerHeight)], viewport: [innerWidth, innerHeight] };
  }, { target, az, el, dist, near });
  await page.waitForTimeout(1500);
  const after = await page.evaluate(() => { const s = window.__r3f(); return { target: s.controls.target.toArray().map((v) => +v.toFixed(2)), cam: s.camera.position.toArray().map((v) => +v.toFixed(2)) }; });
  console.log('orbit', JSON.stringify(info), 'after settle', JSON.stringify(after));
}

/** Fail the frame if anything the brief bans is on screen. */
export async function assertClean(page, cropTop = 0) {
  const found = await page.evaluate((cropTop) => {
    const vis = (el) => {
      const r = el.getBoundingClientRect();
      const st = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && st.display !== 'none' && st.visibility !== 'hidden' &&
        r.bottom > cropTop && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
    };
    const bad = [];
    for (const sel of ['.pro-chip', '.pro-tag', '.pro-tag-corner', '.pro-pill', '.toolbar-pro', '.ps-pro-btn',
      '.pro-upsell', '.update-banner', '.coach', '.coach-marks', '.welcome-tour', '.view3d-nudge', '.toast', '.selection-ring']) {
      for (const el of document.querySelectorAll(sel)) if (vis(el)) bad.push(sel);
    }
    let text = "";
    const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = tw.nextNode(); n; n = tw.nextNode()) if (n.parentElement && vis(n.parentElement) && !n.parentElement.closest("script,style")) text += " " + n.textContent;
    for (const re of [/\bPro\b/i, /\bpoints?\b/i, /[€$£]\s?\d/, /\bupgrade\b/i, /\bsign in\b/i, /@\w+\.\w+/]) {
      const m = text.match(re);
      if (m) bad.push(`text:${m[0]}`);
    }
    return bad;
  }, cropTop);
  return found;
}
