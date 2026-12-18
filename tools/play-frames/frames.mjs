// Raw captures for the HomeDesigner Play phone screenshot set (29 Nov 2026).
//
//   node tools/play-frames/frames.mjs            # all frames
//   ONLY=5 node tools/play-frames/frames.mjs     # one frame
//   node tools/play-frames/compose.mjs <out-dir> # captions + thumbnails
//
// Writes store/play-frames-raw/raw-<n>.png (900x1600, the app at 450x800 x2).
// Every frame is the real app, driven to a real state; nothing is drawn on top.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { startRig, newPhone, PROMO_ROOT, APP_VERSION, APP_ROOT, BASE, LANG_UI } from './rig.mjs';
import { openSample, to3d, setOrbit, assertClean, ownPro, tr, visibleText } from './lib.mjs';

const outDir = process.env.RAW_DIR || join(PROMO_ROOT, 'store', process.env.PRESET ? `play-frames-raw-${LANG_UI}` : 'play-frames-raw');
mkdirSync(outDir, { recursive: true });
const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
// Any tunable can be overridden from the environment as JSON, for trying variants.
const num = (name, def) => (process.env[name] !== undefined ? JSON.parse(process.env[name]) : def);

// PRESET=listing: the per-frame options of the approved 29 Nov set (free app,
// Pro chip framed out by a taller viewport + top crop, frame 6 light theme), so
// one run shoots all seven, in the language LANG_UI, into
// store/play-frames-raw-<lang>/. Env options still override. Without PRESET
// the script behaves as before.
const V = (h) => ({ width: 450, height: h });
const PRESETS = process.env.PRESET === 'listing' ? {
  1: { viewport: V(916), cropTop: 116, orbit: { target: [4.3, 1, 5.3], az: 38, el: 46, dist: 21, near: 3 } },
  // 2: 1.22.45 stacks the Import dialog buttons, so the dialog is taller than on
  // 1.22.44 and a 116 px top crop cut its title. Taller screen, cropped top and
  // bottom, keeps the centred dialog whole and the Pro chip out.
  2: { viewport: V(1040), cropTop: 120, cropBottom: 120 },
  3: { viewport: V(920), cropTop: 120, view: { pan: { x: 221, y: 340 }, zoom: 0.21 } },
  4: { viewport: V(910), cropTop: 110, chip: 'Free', stage: 2 },
  5: { viewport: V(916), cropTop: 116, orbit: { target: [6.2, 0.9, -0.5], az: 5, el: 54, dist: 12.6, near: 3 } },
  6: { viewport: V(800), theme: 'light' },
  7: { viewport: V(916), cropTop: 116 },
} : {};
let P = {};

const { browser, stop } = await startRig();
console.log(`shooting ${APP_VERSION} from ${APP_ROOT}`);

const frames = {
  // 1. Your home in 3D, room by room
  1: async (page) => {
    await openSample(page, 'Sunlit open-plan home');
    await to3d(page);
    await page.evaluate(() => {
      const s = window.useDesign.getState();
      s.setDollhouse(true);
      s.setStreet(false);
      s.setSunTime(13);
    });
    await setOrbit(page, num('ORBIT', P.orbit || { target: [4.3, 1, 5.3], az: 38, el: 46, dist: 21 }));
    await page.waitForTimeout(3000);
  },

  // 2. Import a plan. Walls traced for you
  2: async (page) => {
    await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.waitForSelector('.tpl-card', { timeout: 120000 });
    await page.waitForTimeout(800);
    await page.locator('.tpl-card', { hasText: await tr(page, 'Start from scratch') }).click();
    await page.waitForSelector('.toolbar');
    await ownPro(page);
    await page.locator('.import-btn').click();
    await page.waitForSelector('#import-title');
    await page.locator('input[type=file]').first().setInputFiles(join(PROMO_ROOT, 'tools', 'play-frames', 'own-plan.png'));
    await page.locator('.trace-status strong').first().waitFor({ timeout: 60000 }); // "<n> walls detected", any language
    await page.waitForTimeout(800);
  },

  // 3. Draw to scale. Room areas worked out
  3: async (page) => {
    await openSample(page, 'Maple family house');
    // Pan/zoom so the house itself fills the width (the default fit also
    // includes the lawn, which leaves the room labels too small to read).
    const v = num('VIEW', P.view || { pan: { x: 54, y: 215 }, zoom: 0.37 });
    await page.evaluate((view) => {
      const s = window.useDesign.getState();
      s.setShowDimensions(true);
      s.setViewport(view.pan, view.zoom);
    }, v);
    await page.waitForTimeout(1200);
  },

  // 4. Furnish every room
  4: async (page) => {
    await openSample(page, 'Sunlit open-plan home');
    const objects = await tr(page, 'Objects');
    await page.locator('.mobile-tabs button', { hasText: objects }).dispatchEvent('click');
    await page.waitForTimeout(900);
    console.log('chips', await page.locator('.cat-chips button').allTextContents());
    await page.locator('.cat-chips button', { hasText: await tr(page, num('CHIP', P.chip || 'Living')) }).first().click();
    await page.waitForTimeout(700);
    console.log('items', (await page.locator('.cat-item').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')))).join(' | '));
    const stage = num('STAGE', P.stage || 4);
    if (stage >= 1) {
      await page.locator(`.cat-item .cat-item-select[aria-label="${await tr(page, num('ITEM', 'Sofa'))}"]`).first().click();
      await page.waitForTimeout(1500);
    }
    if (stage >= 2) {
      await page.locator('.catalog-place').click();
      await page.waitForTimeout(1200);
    }
    if (stage >= 3) {
      await page.locator('.mobile-tabs button', { hasText: objects }).dispatchEvent('click');
      await page.waitForTimeout(1200);
    }
    if (stage >= 4) {
      // Close the big item preview so the catalog grid shows behind the
      // "Tap the plan to place" pill; the pending sofa stays highlighted.
      await page.locator('.catalog-preview-close').click();
      await page.waitForTimeout(900);
    }
    // Free app: the line under the search box reads "47 cloud objects (Pro)".
    // Scroll the sheet so that line is above the fold instead of hiding it.
    console.log('scrollers', await page.evaluate((dy) => {
      const el = document.querySelector('.catalog-cloud-status');
      const out = [];
      let done = false;
      for (let p = el; p; p = p.parentElement) {
        const st = getComputedStyle(p);
        const can = /(auto|scroll)/.test(st.overflowY) && p.scrollHeight > p.clientHeight + 4;
        out.push(p.className + ':' + st.overflowY + ':' + p.scrollHeight + '/' + p.clientHeight);
        if (can && !done && dy) { p.scrollTop = dy; done = true; out.push('scrolled ' + p.scrollTop); }
      }
      return out;
    }, num('SCROLL', 0)));
    await page.waitForTimeout(600);
    // 29 Nov: 1.22.56 changed fit-to-view (381c0e3, screen-px padding), so the
    // default fit no longer frames the plan as on 1.22.45/46. VIEW4 pins pan/zoom
    // (the values the old default fit gave); without it nothing changes.
    const view4 = num('VIEW4', null);
    if (view4) {
      await page.evaluate((v) => window.useDesign.getState().setViewport(v.pan, v.zoom), view4);
      await page.waitForTimeout(num('SETTLE4', 1500));
    }
    console.log('view', JSON.stringify(await page.evaluate(() => { const s = window.useDesign.getState(); return { pan: s.pan, zoom: s.zoom }; })));
  },

  // 5. Plan your kitchen
  5: async (page) => {
    await openSample(page, 'Suburban classic');
    await to3d(page);
    await page.evaluate(() => {
      const s = window.useDesign.getState();
      s.setDollhouse(true);
      s.setStreet(false);
      s.setSunTime(13);
    });
    await setOrbit(page, num('ORBIT', P.orbit || { target: [7.3, 0.9, 1.8], az: -22, el: 54, dist: 8.6 }));
    await page.waitForTimeout(3000);
  },

  // 6. Walk through it before you build
  6: async (page) => {
    await openSample(page, 'Maple family house');
    await to3d(page, 15000);
    await page.evaluate(() => {
      const s = window.useDesign.getState();
      s.setStreet(false);
      s.setSunTime(13);
      s.setWalkMode(true);
    });
    await page.waitForSelector('.walk-joystick');
    await page.waitForTimeout(1500);
    const pose = num('POSE', { x: 5.5, z: 0.6, yaw: 210, pitch: 45 });
    await page.evaluate((p) => {
      const s = window.__r3f();
      s.camera.position.x = p.x;
      s.camera.position.z = p.z;
      s.invalidate();
    }, pose);
    // Turn with real drags on the look area until the camera faces `yaw`
    // (degrees; 0 = north / -z, 90 = east / +x, 180 = south / +z).
    const heading = () =>
      page.evaluate(() => {
        const s = window.__r3f();
        const d = s.camera.getWorldDirection(s.camera.position.clone());
        return (Math.atan2(d.x, -d.z) * 180) / Math.PI;
      });
    const box = await page.locator('.walk-look').boundingBox();
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height * 0.4;
    for (let i = 0; i < 16; i++) {
      const diff = ((pose.yaw - (await heading()) + 540) % 360) - 180;
      if (Math.abs(diff) < 1.5) break;
      const step = Math.max(-120, Math.min(120, diff * num('GAIN', 1.5)));
      await page.mouse.move(cx, cy);
      await page.mouse.down();
      await page.mouse.move(cx + step, cy, { steps: 6 });
      await page.mouse.up();
      await page.waitForTimeout(350);
      console.log('heading', (await heading()).toFixed(1));
    }
    // Tilt down a little (drag on the look area): at eye level a portrait
    // frame is mostly bare wall, with the furniture under the tab bar.
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx, cy + pose.pitch, { steps: 6 });
    await page.mouse.up();
    await page.mouse.move(5, 300);
    await page.waitForTimeout(2500);
    console.log('cam', await page.evaluate(() => window.__r3f().camera.position.toArray().map((v) => +v.toFixed(2))));
  },

  // 7. A shopping list with every size
  7: async (page) => {
    await openSample(page, 'Sunlit open-plan home');
    await page.locator('.export-btn-wrap > button').click();
    await page.locator('.export-menu [role=menuitem]', { hasText: await tr(page, 'Shopping list') }).click();
    await page.waitForSelector('.shopping-list .bom-table');
    await page.waitForTimeout(900);
  },
};

let failed = 0;
for (const [n, body] of Object.entries(frames)) {
  if (only && !only.includes(n)) continue;
  P = PRESETS[n] || {};
  const { ctx, page, errors } = await newPhone(browser, process.env.VIEWPORT ? {} : { viewport: P.viewport, theme: P.theme });
  const tag = process.env.TAG ? `-${process.env.TAG}` : '';
  try {
    await body(page);
    await ownPro(page);
    await page.waitForTimeout(300);
    const crop = num('CROP_TOP', P.cropTop || 0); // CSS px cut off the top (with a taller VIEWPORT)
    const vp = page.viewportSize();
    const bad = await assertClean(page, crop);
    writeFileSync(join(outDir, `raw-${n}${tag}.txt`), (await visibleText(page, crop)).join('\n'));
    if (crop) await page.screenshot({ path: join(outDir, `raw-${n}${tag}-full.png`), timeout: 120000 });
    await page.screenshot({ path: join(outDir, `raw-${n}${tag}.png`), timeout: 120000, ...(crop ? { clip: { x: 0, y: crop, width: vp.width, height: vp.height - crop - num('CROP_BOTTOM', P.cropBottom || 0) } } : {}) });
    console.log(`frame ${n}: ${bad.length ? 'NOT CLEAN ' + JSON.stringify(bad) : 'clean'}${errors.length ? ' pageerrors ' + JSON.stringify(errors) : ''}`);
    if (bad.length) failed++;
  } catch (e) {
    failed++;
    console.log(`frame ${n}: FAILED ${String(e).split('\n')[0]}`);
    await page.screenshot({ path: join(outDir, `raw-${n}${tag}-FAILED.png`) }).catch(() => {});
  }
  await ctx.close();
}
await stop();
process.exit(failed ? 1 : 0);
