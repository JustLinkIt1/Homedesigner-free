// Promo-video captures of the real app in the FREE state (no Pro hook).
//
//   APP_ROOT=../hd-anchor LAYOUT=land node tools/promo/capture.mjs   # 16:9 footage
//   APP_ROOT=../hd-anchor LAYOUT=port node tools/promo/capture.mjs   # 9:16 footage
//   ONLY=b1,b4 ...                                                   # some beats
//
// Writes store/promo-work/<layout>/<beat>/ (JPEG frames + list.ffconcat +
// marks.json). tools/promo/compose.mjs cuts the videos from those.
//
// What is NOT the untouched app in these recordings (all listed in notes.md):
//   - `.pro-chip` (the floating "Pro" upsell button of the free app) and
//     `.catalog-cloud-status` (the catalogue line "47 cloud objects (Pro)") are
//     hidden with one CSS rule: the brief bans Pro chips/badges on screen.
//   - a grey dot is drawn where the script taps ("show taps").
//   - the 3D orbit is driven through the camera, not by a finger drag, because
//     the app shows its camera anchor while a finger is down.
import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { startRig, newPhone, record, WORK, BASE, LAYOUT, VIEWPORT, PROMO_ROOT, APP_VERSION, APP_ROOT } from './rigx.mjs';
import { openSample, to3d, setOrbit, assertClean } from '../play-frames/lib.mjs';

const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
const num = (name, def) => (process.env[name] !== undefined ? JSON.parse(process.env[name]) : def);
const port = LAYOUT === 'port';
const { browser, stop } = await startRig();
console.log(`promo capture ${LAYOUT} ${JSON.stringify(VIEWPORT)} of ${APP_VERSION} from ${APP_ROOT}`);

let warmed = false;
async function fresh() {
  const p = await newPhone(browser);
  await p.ctx.addInitScript(() => {
    const add = () => {
      if (document.getElementById('promo-style')) return;
      const st = document.createElement('style');
      st.id = 'promo-style';
      st.textContent = '.pro-chip,.catalog-cloud-status{visibility:hidden!important}' +
        '.promo-tap{position:fixed;z-index:99999;width:44px;height:44px;margin:-22px 0 0 -22px;border-radius:50%;' +
        'background:rgba(255,255,255,.38);border:2px solid rgba(255,255,255,.85);pointer-events:none;' +
        'animation:promo-tap .45s ease-out forwards}@keyframes promo-tap{from{transform:scale(.5);opacity:1}to{transform:scale(1.25);opacity:0}}';
      document.documentElement.appendChild(st);
    };
    if (document.documentElement) add();
    document.addEventListener('DOMContentLoaded', add);
  });
  if (!warmed) {
    // First load: vite may re-optimise deps and reload the page once.
    await p.page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 120000 });
    await p.page.waitForSelector('.tpl-card', { timeout: 120000 });
    await p.page.waitForTimeout(8000);
    warmed = true;
  }
  return p;
}
const dot = (page, x, y) => page.evaluate(([x, y]) => {
  const d = document.createElement('div');
  d.className = 'promo-tap';
  d.style.left = x + 'px';
  d.style.top = y + 'px';
  document.body.appendChild(d);
  setTimeout(() => d.remove(), 600);
}, [x, y]);
async function tap(page, x, y) {
  await dot(page, x, y);
  await page.waitForTimeout(90);
  await page.mouse.click(x, y);
}
async function tapEl(page, loc, { dispatch = false } = {}) {
  const b = await loc.boundingBox();
  if (b) { await dot(page, b.x + b.width / 2, b.y + b.height / 2); await page.waitForTimeout(90); }
  if (dispatch) await loc.dispatchEvent('click');
  else await loc.click();
}
async function scratch(page) {
  await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForSelector('.tpl-card', { timeout: 120000 });
  await page.waitForTimeout(800);
  await page.locator('.tpl-card', { hasText: 'Start from scratch' }).click();
  await page.waitForSelector('.toolbar');
  await page.waitForTimeout(1200);
}
const dollhouse = (page) => page.evaluate(() => {
  const s = window.useDesign.getState();
  s.setDollhouse(true);
  s.setStreet(false);
  s.setSunTime(13);
});
/** Orbit through the camera (see header), one 1/30 s frame per step: set the
 *  camera, let the app render, shoot. o.ms is the length of the move. */
async function orbit(page, snap, o) {
  const n = Math.round((o.ms / 1000) * 30);
  for (let i = 0; i <= n; i++) {
    await page.evaluate(({ o, k }) => new Promise((res) => {
      const s = window.__r3f();
      const az = ((o.az0 + (o.az1 - o.az0) * k) * Math.PI) / 180;
      const el = ((o.el0 + ((o.el1 ?? o.el0) - o.el0) * k) * Math.PI) / 180;
      const dist = o.dist0 + ((o.dist1 ?? o.dist0) - o.dist0) * k;
      const off = [-Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)];
      s.controls.target.set(o.target[0], o.target[1], o.target[2]);
      s.camera.position.set(o.target[0] + off[0] * dist, o.target[1] + off[1] * dist, o.target[2] + off[2] * dist);
      s.controls.update();
      s.invalidate();
      requestAnimationFrame(() => requestAnimationFrame(res));
    }), { o, k: i / n });
    await snap();
  }
}
/** Is the 2D canvas the top element at this point (no sheet over it)? */
const canvasAt = (page, x, y) => page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.tagName === 'CANVAS', [x, y]);
const clean = async (page, beat) => {
  const bad = await assertClean(page);
  console.log(`${beat} assertClean: ${bad.length ? 'NOT CLEAN ' + JSON.stringify(bad) : 'clean'}`);
};
const shot = (page, n) => page.screenshot({ path: join(WORK, `x-${n}.png`) });
const SUNLIT = port ? { target: [4.3, 1, 5.3], el: 46, dist: 18 } : { target: [4.3, 1, 5.3], el: 40, dist: 13.5 };

const beats = {
  // Beat 1: furnished sample in 2D, one tap on the 3D toggle, dollhouse.
  b1: async (page) => {
    await openSample(page, 'Sunlit open-plan home');
    await to3d(page, 12000); // warm: models and textures cached
    await dollhouse(page);
    const o = { ...SUNLIT, ...num('ORBIT', {}) };
    await setOrbit(page, { target: o.target, az: 30, el: o.el, dist: o.dist });
    await page.waitForTimeout(2500);
    await page.click('.view-toggle button:nth-child(1)');
    await page.waitForTimeout(2500);
    await clean(page, 'b1-2d');
    await record(page, 'b1', async (mark, still) => {
      await page.waitForTimeout(900);
      mark('tap');
      await tapEl(page, page.locator('.view-toggle button:nth-child(2)'));
      await page.waitForFunction(() => !!window.__r3f && !!window.__r3f().controls, null, { timeout: 60000 });
      mark('in3d');
      await setOrbit(page, { target: o.target, az: 30, el: o.el, dist: o.dist }); // waits 1.5 s
      mark('orbit');
      await still((snap) => orbit(page, snap, { target: o.target, az0: 30, az1: 46, el0: o.el, dist0: o.dist, dist1: o.dist * 0.92, ms: 3000 }));
    });
    await clean(page, 'b1-3d');
  },

  // Beat 2a: walls drawn corner by corner on the empty grid, lengths live.
  b2a: async (page) => {
    await scratch(page);
    const build = page.locator('.mobile-tabs button').first();
    await build.dispatchEvent('click');
    await page.waitForTimeout(800);
    await page.locator('.dock-btn[aria-label="Draw walls"]').dispatchEvent('click');
    await page.waitForTimeout(400);
    const { width: W, height: H } = VIEWPORT;
    for (let i = 0; i < 2 && !(await canvasAt(page, W / 2, H / 2)); i++) {
      await build.dispatchEvent('click'); // the tool sheet stays open on a phone: close it
      await page.waitForTimeout(800);
    }
    console.log('b2a armed', await page.evaluate(() => window.useDesign.getState().tool), 'canvas free', await canvasAt(page, W / 2, H / 2));
    await shot(page, 'b2a-armed');
    const pts = port
      ? [[90, 190], [360, 190], [360, 430], [90, 430], [90, 190]]
      : [[410, 192], [630, 192], [630, 268], [410, 268], [410, 192]]; // between the hint pill (y < 170) and the dock's touch area (y > 277 swallows taps: the 23 Nov take got one wall only)
    await record(page, 'b2a', async (mark, still) => {
      await page.mouse.move(pts[0][0] - 30, pts[0][1] + 40);
      await page.waitForTimeout(400);
      mark('start');
      await still(async (snap) => {
        let [px, py] = [pts[0][0] - 30, pts[0][1] + 40];
        for (const [x, y] of pts) {
          const n = Math.max(6, Math.round(Math.hypot(x - px, y - py) / 9)); // 9 CSS px per frame
          for (let i = 1; i <= n; i++) {
            await page.mouse.move(px + ((x - px) * i) / n, py + ((y - py) * i) / n);
            await snap();
          }
          await dot(page, x, y);
          await page.mouse.click(x, y);
          for (let i = 0; i < 8; i++) await snap();
          [px, py] = [x, y];
        }
      });
      mark('closed');
      await page.waitForTimeout(500);
      const fin = page.locator('button', { hasText: 'Finish' }).first();
      if (await fin.isVisible().catch(() => false)) { mark('finish'); await tapEl(page, fin); }
      await page.waitForTimeout(1600);
    });
    await shot(page, 'b2a-end');
    console.log('b2a walls', await page.evaluate(() => window.useDesign.getState().walls.length));
  },

  // Beat 2b + 3: import a plan image, auto-trace, then furnish the traced plan
  // with free catalogue items only. One page, two recordings.
  b2b: async (page) => {
    await scratch(page);
    await record(page, 'b2b', async (mark) => {
      await page.waitForTimeout(500);
      mark('tapImport');
      await tapEl(page, page.locator('.import-btn'));
      await page.waitForSelector('#import-title');
      await page.waitForTimeout(700);
      mark('dialog');
      await page.locator('input[type=file]').first().setInputFiles(join(PROMO_ROOT, 'tools', 'play-frames', process.env.PLAN || 'own-plan.png'));
      await page.locator('.trace-status', { hasText: 'walls detected' }).waitFor({ timeout: 60000 });
      mark('detected');
      await page.waitForTimeout(1400);
      const btn = page.locator('button.btn.primary', { hasText: /^Trace \d+ walls$/ });
      console.log('b2b button:', await btn.innerText(), '| status:', await page.locator('.trace-status').innerText());
      await btn.scrollIntoViewIfNeeded();
      await page.waitForTimeout(500);
      mark('tapTrace');
      await tapEl(page, btn);
      await page.waitForSelector('#import-title', { state: 'detached', timeout: 20000 }).catch(() => console.log('b2b: dialog still open'));
      mark('traced');
      await page.waitForTimeout(1100);
      // In landscape the traced plan runs under the tab bar. Tried and no help: the app's "Fit to view" button (kept, it is
      // after the part the cut uses) and a lower plan image (PLAN=..., 1200x620: the app zooms in further and it overflows the same).
      const fit = page.locator('.zoom-buttons button[aria-label="Fit to view"]');
      if (!port && await fit.isVisible().catch(() => false)) { mark('tapFit'); await tapEl(page, fit); }
      await page.waitForTimeout(2200);
    });
    await clean(page, 'b2b');
    await shot(page, 'b2b-end');
    const info = await page.evaluate(() => {
      const s = window.useDesign.getState();
      const w = s.walls;
      const xs = w.flatMap((x) => [x.start?.x ?? x.x1, x.end?.x ?? x.x2]);
      const ys = w.flatMap((x) => [x.start?.y ?? x.y1, x.end?.y ?? x.y2]);
      const c = document.querySelector('canvas');
      const r = c.getBoundingClientRect();
      return { n: w.length, sample: w[0], bbox: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], pan: s.pan, zoom: s.zoom,
        canvas: [r.left, r.top, r.width, r.height], rooms: (s.rooms || []).map((r) => r.name), bg: Object.keys(s).filter((k) => /background|underlay|trace|image/i.test(k)) };
    });
    console.log('b2b info', JSON.stringify(info));
    writeFileSync(join(WORK, 'b2b-info.json'), JSON.stringify(info, null, 1));

    // ---- beat 3, first half: furnish from the catalogue (FREE items) ----
    if (!port && process.env.LAND_B3 !== '1') return; // the catalogue sheet is cramped in landscape; LAND_B3=1 tries it anyway
    const [x0, y0, x1, y1] = info.bbox;
    const scr = (fx, fy) => page.evaluate(([wx, wy]) => {
      const s = window.useDesign.getState();
      const r = document.querySelector('canvas').getBoundingClientRect();
      return [r.left + s.pan.x + wx * s.zoom, r.top + s.pan.y + wy * s.zoom];
    }, [x0 + (x1 - x0) * fx, y0 + (y1 - y0) * fy]);
    // Living room of own-plan.png = plan fractions 0-.52 x 0-.54.
    const items = num('ITEMS', [['Sofa', 0.2, 0.1], ['Coffee Table', 0.2, 0.3]]);
    const objects = page.locator('.mobile-tabs button', { hasText: 'Objects' });
    const sheetOpen = () => page.locator('.cat-chips').isVisible().catch(() => false);
    const count = () => page.evaluate(() => window.useDesign.getState().furniture.length);
    await record(page, 'b3', async (mark) => {
      let i = 0;
      for (const [label, fx, fy] of items) {
        await page.evaluate(() => window.useDesign.getState().clearSelection());
        await page.waitForTimeout(300);
        mark(`open${i}`);
        for (let k = 0; k < 2 && !(await sheetOpen()); k++) {
          await tapEl(page, objects, { dispatch: true });
          await page.waitForTimeout(800);
        }
        if (i === 0) {
          await tapEl(page, page.locator('.cat-chips button', { hasText: 'Free' }).first());
          await page.waitForTimeout(700);
        }
        mark(`pick${i}`);
        await tapEl(page, page.locator(`.cat-item .cat-item-select[aria-label="${label}"]`).first());
        await page.waitForTimeout(1000);
        mark(`place${i}`);
        await tapEl(page, page.locator('.catalog-place'));
        await page.waitForTimeout(700);
        const [sx, sy] = await scr(fx, fy);
        for (let k = 0; k < 2 && ((await sheetOpen()) || !(await canvasAt(page, sx, sy))); k++) {
          await objects.dispatchEvent('click'); // close the sheet: the plan is under it
          await page.waitForTimeout(800);
        }
        const before = await count();
        mark(`tap${i}`);
        await tap(page, sx, sy);
        await page.waitForTimeout(1100);
        mark(`done${i}`);
        console.log('b3', i, label, 'placed', (await count()) - before, 'at', [Math.round(sx), Math.round(sy)], 'canvas', await canvasAt(page, sx, sy));
        i++;
      }
      await page.evaluate(() => window.useDesign.getState().clearSelection());
      await page.waitForTimeout(1500);
      mark('end');
    });
    console.log('b3 furniture', JSON.stringify(await page.evaluate(() => window.useDesign.getState().furniture.map((f) => [f.type, Math.round(f.position.x), Math.round(f.position.y), f.rotation]))));
    await clean(page, 'b3');
    await shot(page, 'b3-end');
  },

  // Beat 3, second half: the kitchen of the "Suburban classic" sample in 3D,
  // FREE items only (lib.mjs freeOnly swaps or removes every Pro item). Same
  // scene as the accepted Play screenshot "Plan your kitchen".
  b3k: async (page) => {
    await openSample(page, 'Suburban classic');
    await to3d(page, 12000);
    await dollhouse(page);
    const o = { target: [7.3, 0.9, 1.8], el: port ? 54 : 44, dist: port ? 8.6 : 6.4, ...num('KORBIT', {}) };
    await setOrbit(page, { target: o.target, az: -26, el: o.el, dist: o.dist });
    await page.waitForTimeout(2500);
    await clean(page, 'b3k');
    console.log('b3k furniture', JSON.stringify(await page.evaluate(() => [...new Set(window.useDesign.getState().furniture.map((f) => f.type))])));
    await record(page, 'b3k', async (mark, still) => {
      mark('start');
      await still((snap) => orbit(page, snap, { target: o.target, az0: -26, az1: -8, el0: o.el, dist0: o.dist, dist1: o.dist * 0.94, ms: num('KMS', 3000) }));
    });
  },

  // Beat 3, first half for the 16:9 cut: a close orbit over the furnished living
  // area of the sample home (FREE items only, same freeOnly swap as b3k).
  b3r: async (page) => {
    await openSample(page, 'Sunlit open-plan home');
    await to3d(page, 12000);
    await dollhouse(page);
    const o = { target: [3.2, 0.8, 4.8], el: 48, dist: 7.5, az0: 14, az1: 34, ...num('RORBIT', {}) };
    await setOrbit(page, { target: o.target, az: o.az0, el: o.el, dist: o.dist });
    await page.waitForTimeout(2500);
    await clean(page, 'b3r');
    console.log('b3r furniture', JSON.stringify(await page.evaluate(() => [...new Set(window.useDesign.getState().furniture.map((f) => f.type))])));
    await record(page, 'b3r', async (mark, still) => {
      mark('start');
      await still((snap) => orbit(page, snap, { target: o.target, az0: o.az0, az1: o.az1, el0: o.el, dist0: o.dist, dist1: o.dist * 0.94, ms: num('RMS', 3500) }));
    });
  },

  // Beat 4a: slow orbit of the finished home.
  b4: async (page) => {
    await openSample(page, 'Sunlit open-plan home');
    await to3d(page, 12000);
    await dollhouse(page);
    const o = { ...SUNLIT, ...num('ORBIT', {}) };
    await setOrbit(page, { target: o.target, az: 44, el: o.el, dist: o.dist });
    await page.waitForTimeout(2500);
    await clean(page, 'b4');
    await record(page, 'b4', async (mark, still) => {
      mark('start');
      await still((snap) => orbit(page, snap, { target: o.target, az0: 44, az1: 100, el0: o.el, el1: o.el - 8, dist0: o.dist, dist1: o.dist * 0.82, ms: 4500 }));
    });
  },

  // Beat 4b: walking through at eye level (walk mode, real joystick drag).
  b4w: async (page) => {
    await openSample(page, 'Sunlit open-plan home');
    await to3d(page, 12000);
    await page.evaluate(() => { const s = window.useDesign.getState(); s.setStreet(false); s.setSunTime(13); s.setWalkMode(true); });
    await page.waitForSelector('.walk-joystick');
    await page.waitForTimeout(1500);
    const pose = num('POSE', { x: 0.9, z: 5.2, yaw: 75 });
    await page.evaluate((p) => { const s = window.__r3f(); s.camera.position.x = p.x; s.camera.position.z = p.z; s.invalidate(); }, pose);
    const heading = () => page.evaluate(() => {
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
      const step = Math.max(-120, Math.min(120, diff * 1.5));
      await page.mouse.move(cx, cy);
      await page.mouse.down();
      await page.mouse.move(cx + step, cy, { steps: 6 });
      await page.mouse.up();
      await page.waitForTimeout(350);
    }
    const tilt = num('TILT', port ? 30 : 10);
    await page.mouse.move(cx, cy); await page.mouse.down(); await page.mouse.move(cx, cy + tilt, { steps: 4 }); await page.mouse.up();
    await page.mouse.move(5, box.y + 40);
    await page.waitForTimeout(2500);
    await clean(page, 'b4w');
    await shot(page, 'b4w-start');
    // The walk itself is stepped through the camera along the line the joystick
    // walk took in a trial run (same speed, no collision on it): true 30 fps.
    const to = num('WALKTO', { x: 3.5, z: 4.5 });
    const secs = num('WALKS', 3.2);
    await record(page, 'b4w', async (mark, still) => {
      mark('start');
      await still(async (snap) => {
        const n = Math.round(secs * 30);
        for (let i = 0; i <= n; i++) {
          const k = i / n;
          const e = k * k * (3 - 2 * k) * 0.35 + k * 0.65; // gentle ease in and out
          await page.evaluate(({ p, to, e }) => new Promise((res) => {
            const s = window.__r3f();
            s.camera.position.x = p.x + (to.x - p.x) * e;
            s.camera.position.z = p.z + (to.z - p.z) * e;
            s.invalidate();
            requestAnimationFrame(() => requestAnimationFrame(res));
          }), { p: pose, to, e });
          await snap();
        }
      });
      mark('stop');
    });
    await shot(page, 'b4w-end');
    console.log('b4w cam', await page.evaluate(() => window.__r3f().camera.position.toArray().map((v) => +v.toFixed(2))), 'heading', await heading());
  },

  // Beat 5 (app part): tap "Render image" in 3D; the AI render dialog opens with
  // the current view. Not signed in, so no points, price or balance on screen.
  b5: async (page) => {
    await openSample(page, 'Sunlit open-plan home');
    await to3d(page, 12000);
    await dollhouse(page);
    const o = { ...SUNLIT, ...num('ORBIT', {}) };
    await setOrbit(page, { target: o.target, az: 100, el: o.el - 8, dist: o.dist * 0.82 });
    await page.waitForTimeout(2500);
    await record(page, 'b5', async (mark) => {
      await page.waitForTimeout(600);
      mark('tapRender');
      await tapEl(page, page.locator('button', { hasText: 'Render image' }).first());
      await page.waitForTimeout(900);
      await shot(page, 'b5-menu');
      console.log('b5 after tap:', (await page.locator('[role=menuitem]:visible, .modal-head:visible').allInnerTexts()).join(' | '));
      const ai = page.locator('[role=menuitem]', { hasText: /AI/ }).first();
      if (await ai.isVisible().catch(() => false)) {
        mark('tapAi');
        await tapEl(page, ai);
      }
      await page.waitForSelector('.ai-render-dialog', { timeout: 15000 });
      mark('dialog');
      await page.waitForTimeout(2200);
    });
    await shot(page, 'b5-dialog');
    console.log('b5 dialog text:', (await page.locator('.ai-render-dialog').innerText()).replace(/\n+/g, ' / '));
    // The app's own free-account stamp on the existing AI render (site asset).
    const marked = await page.evaluate(async () => {
      const { applyWatermark } = await import('/src/lib/watermark.ts');
      await document.fonts.ready;
      const res = await fetch('/site/assets/ai-after.webp');
      if (!res.ok || !/image/.test(res.headers.get('content-type') || '')) throw new Error('ai-after.webp not served: ' + res.status);
      const blob = await res.blob();
      const url = await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(blob); });
      return applyWatermark(url);
    }).catch((e) => { console.log('watermark failed', String(e).split('\n')[0]); return null; });
    if (marked) {
      const m = marked.match(/^data:image\/(\w+);base64,(.*)$/);
      writeFileSync(join(WORK, '..', `ai-after-marked.${m[1] === 'jpeg' ? 'jpg' : m[1]}`), Buffer.from(m[2], 'base64'));
      console.log('b5: wrote ai-after-marked', m[1]);
    }
  },
};

let failed = 0;
for (const [name, body] of Object.entries(beats)) {
  if (only && !only.includes(name)) continue;
  const { ctx, page, errors } = await fresh();
  try {
    await body(page);
    console.log(`${name}: ok${errors.length ? ' pageerrors ' + JSON.stringify(errors) : ''}`);
  } catch (e) {
    failed++;
    console.log(`${name}: FAILED ${String(e).split('\n').slice(0, 2).join(' ')}`);
    await page.screenshot({ path: join(WORK, `x-${name}-FAILED.png`) }).catch(() => {});
  }
  await ctx.close();
}
await stop();
process.exit(failed ? 1 : 0);
