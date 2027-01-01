// Selecting several pieces and moving them together, in the running app:
// Shift with a mouse in 2D and 3D, "Select more" on a phone, and what a
// dragged chair and sofa do near a table and a wall.
//
//   node tests/group-move.mjs            (GROUP_PORT, SHOTS and PART=2d|3d|phone|swap are optional)
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';

const root = process.cwd();
const PORT = Number(process.env.GROUP_PORT) || 4611;
const SHOTS = process.env.SHOTS;
const part = (name) => !process.env.PART || process.env.PART === name;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const BASE = `http://localhost:${PORT}/?tab=projects`;
let fails = 0;
const check = (name, ok, detail) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || detail === undefined ? '' : ` — ${JSON.stringify(detail)}`}`);
  if (!ok) fails++;
};
const dev = spawn(process.execPath, [join(root, 'node_modules/vite/bin/vite.js'), '--port', String(PORT), '--strictPort'], { cwd: root, stdio: 'ignore' });
let browser;
try {
  for (let i = 0; ; i++) {
    if (await fetch(BASE).then((r) => r.ok).catch(() => false)) break;
    if (i > 240) throw new Error('vite did not start');
    await new Promise((r) => setTimeout(r, 250));
  }
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader'],
  });
  const errors = [];
  const open = async (options) => {
    const context = await browser.newContext({ reducedMotion: 'reduce', ...options });
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.useDesign, null, { timeout: 60000 });
    await page.locator('.ps-nav button', { hasText: 'Templates' }).first().click();
    await page.getByRole('button', { name: /Sunlit open-plan home/ }).first().click();
    await page.waitForSelector('.toolbar', { timeout: 30000 });
    await page.evaluate(() => window.useDesign.getState().setView('2d'));
    await page.waitForSelector('.konvajs-content', { timeout: 30000 });
    await page.locator('.coach-skip').click({ timeout: 2000 }).catch(() => {});
    return page;
  };
  const S = (page, fn, arg) => page.evaluate(fn, arg);
  /** One room with a table, four chairs and a sofa, framed at a known scale. */
  const furnish = (page, zoom, pan) => S(page, ({ zoom, pan }) => {
    const st = window.useDesign.getState();
    const w = (id, x1, y1, x2, y2) => ({ id, start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: 10, height: 270, color: '#eeeeee' });
    const f = (id, type, x, y, rotation, width, depth, height) => ({ id, type, name: id, position: { x, y }, rotation, width, depth, height, color: '#8a5a30' });
    const walls = [w('n', 0, 0, 700, 0), w('e', 700, 0, 700, 500), w('s', 700, 500, 0, 500), w('w', 0, 500, 0, 0)];
    const rooms = [{ id: 'r', name: 'Dining', points: [{ x: 0, y: 0 }, { x: 700, y: 0 }, { x: 700, y: 500 }, { x: 0, y: 500 }], floorMaterial: 'oak', color: '#d9c3a0' }];
    const furniture = [
      f('t', 'dining_table', 400, 250, 0, 160, 90, 75), f('c1', 'dining_chair', 360, 190, 0, 45, 50, 90), f('c2', 'dining_chair', 440, 190, 0, 45, 50, 90),
      f('c3', 'dining_chair', 360, 310, 180, 45, 50, 90), f('c4', 'dining_chair', 100, 400, 0, 45, 50, 90), f('so', 'sofa', 140, 130, 0, 200, 90, 80),
    ];
    const geom = { walls, rooms, furniture, openings: [], background: null };
    window.useDesign.setState({
      ...geom, floorGeom: { [st.activeFloorId]: geom }, _past: [], _future: [], selection: { kind: null, id: null }, selectedIds: [], tool: 'select', showGrid: false,
    });
    window.useDesign.getState().setViewport(pan, zoom);
  }, { zoom, pan });
  const pos = (page) => S(page, () => Object.fromEntries(window.useDesign.getState().furniture.map((f) => [f.id, [Math.round(f.position.x * 10) / 10, Math.round(f.position.y * 10) / 10, f.rotation]])));
  const picked = (page) => S(page, () => [...window.useDesign.getState().selectedIds].sort().join());
  const undoSteps = (page) => S(page, () => window.useDesign.getState()._past.length);
  const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: join(SHOTS, `${name}.png`), timeout: 20000 }).catch(() => console.log(`(no picture of ${name}: too slow)`)); };
  const near = (a, x, y, r) => Math.abs(a[0] - x) < 1 && Math.abs(a[1] - y) < 1 && (r === undefined || a[2] === r);

  let p;
  // ---- mouse, 2D ----
  if (part('2d')) {
  const page = await open({ viewport: { width: 1280, height: 800 } });
  await furnish(page, 0.8, { x: 120, y: 120 });
  await page.waitForTimeout(500);
  const at = async (x, y) => {
    const b = await page.locator('.konvajs-content').boundingBox();
    const v = await S(page, () => { const st = window.useDesign.getState(); return { ...st.pan, z: st.zoom }; });
    return [b.x + v.x + x * v.z, b.y + v.y + y * v.z];
  };
  const drag = async (from, to, mid) => {
    await page.mouse.move(...(await at(...from))); await page.mouse.down();
    await page.mouse.move(...(await at((from[0] + to[0]) / 2, (from[1] + to[1]) / 2)), { steps: 4 });
    await page.mouse.move(...(await at(...to)), { steps: 4 });
    if (mid) await mid();
    await page.mouse.up(); await page.waitForTimeout(80);
  };
  await page.mouse.click(...(await at(360, 180)));
  await page.keyboard.down('Shift');
  await page.mouse.click(...(await at(440, 180)));
  await page.mouse.click(...(await at(360, 320)));
  check('Shift-click adds chairs in 2D', (await picked(page)) === 'c1,c2,c3', await picked(page));
  await page.mouse.click(...(await at(600, 430)));
  check('a Shift-click that misses keeps them', (await picked(page)) === 'c1,c2,c3', await picked(page));
  await page.mouse.click(...(await at(360, 320)));
  check('Shift-click takes one out again', (await picked(page)) === 'c1,c2', await picked(page));
  await page.keyboard.up('Shift');
  let live;
  const steps = await undoSteps(page);
  await drag([360, 180], [420, 100], async () => {
    live = await S(page, () => window.Konva?.stages?.[0]?.findOne('#furn-c2')?.position() ?? null);
    await shot(page, '2d-group-drag');
  });
  p = await pos(page);
  check('dragging one moves the group', near(p.c1, 420, 110, 0) && near(p.c2, 500, 110, 0), p);
  if (live) check('...and the others move during the drag', Math.abs(live.x - 500) < 2, live);
  check('...as one undo step', (await undoSteps(page)) === steps + 1);
  await S(page, () => window.useDesign.getState().undo());
  p = await pos(page);
  check('undo puts both back', near(p.c1, 360, 190) && near(p.c2, 440, 190), p);
  await page.mouse.move(...(await at(270, 150))); await page.keyboard.down('Shift'); await page.mouse.down();
  await page.mouse.move(...(await at(520, 360)), { steps: 5 }); await shot(page, '2d-box'); await page.mouse.up(); await page.keyboard.up('Shift');
  await page.waitForTimeout(80);
  check('a box drawn with Shift takes the table and its chairs', (await picked(page)) === 'c1,c2,c3,t', await picked(page));
  await page.mouse.click(...(await at(440, 180)));
  check('a plain click goes back to one', (await picked(page)) === 'c2', await picked(page));
  await drag([100, 400], [435, 325], () => shot(page, '2d-chair-table'));
  p = await pos(page);
  check('a chair dropped by the table takes its place and faces it', near(p.c4, 440, 310, 180), p.c4);
  await drag([140, 130], [115, 65], () => shot(page, '2d-sofa-wall'));
  p = await pos(page);
  check('a sofa dropped near the corner sits in it', near(p.so, 105, 50, 0), p.so);
  await S(page, () => window.useDesign.getState().select({ kind: 'furniture', id: 'c4' }));
  await page.keyboard.press('Control+d');
  const copies = await S(page, () => window.useDesign.getState().furniture.slice(-1)[0].position);
  check('a copy stands clear of its original', Math.abs(copies.x - 440) + Math.abs(copies.y - 310) > 45, copies);

  await page.context().close();
  }

  // ---- mouse, 3D ----
  if (part('3d')) {
  const page = await open({ viewport: { width: 1000, height: 640 } });
  await furnish(page, 0.8, { x: 120, y: 120 });
  await S(page, () => window.useDesign.getState().setView('3d'));
  await page.waitForFunction(() => !!window.__r3f || document.querySelector('.stage-wrap canvas'), null, { timeout: 60000 });
  await page.waitForTimeout(6000);
  await page.locator('.coach-skip').click({ timeout: 1500 }).catch(() => {});
  /** Where a piece shows on screen: the camera's own projection. */
  const spots = await S(page, async () => {
    const canvas = document.querySelector('.stage-wrap canvas');
    // The copy of the library that the page itself loaded.
    const code = await fetch('/src/components/Viewer3D/Scene3D.tsx').then((r) => r.text());
    const url = code.match(/["'](\/[^"']*@react-three_fiber\.js[^"']*)["']/)[1];
    const { _roots } = await import(url);
    const { camera, scene } = _roots.get(canvas).store.getState();
    const box = canvas.getBoundingClientRect();
    const out = {};
    scene.traverse((o) => {
      const id = o.userData?.furnitureId;
      if (!id) return;
      const f = window.useDesign.getState().furniture.find((x) => x.id === id);
      const v = o.getWorldPosition(camera.position.clone());
      v.y += f.type === 'dining_chair' ? 0.42 : f.height * 0.0045;
      v.project(camera);
      out[id] = [box.left + ((v.x + 1) / 2) * box.width, box.top + ((1 - v.y) / 2) * box.height];
    });
    return out;
  });
  console.log('3D: found', Object.keys(spots).join());
  const [a, b] = ['c4', 'so'].every((k) => spots[k]) ? ['c4', 'so'] : Object.keys(spots);
  check('two pieces can be reached in 3D', !!a && !!b, spots);
  if (a && b) {
    await page.mouse.click(...spots[a]);
    await page.keyboard.down('Shift'); await page.mouse.click(...spots[b]); await page.keyboard.up('Shift');
    check('Shift-click adds a piece in 3D', (await picked(page)) === [a, b].sort().join(), await picked(page));
    await shot(page, '3d-two');
    const before = await pos(page);
    const n = await undoSteps(page);
    await page.mouse.move(...spots[a]); await page.mouse.down();
    await page.mouse.move(spots[a][0] + 40, spots[a][1] - 20, { steps: 5 }); await shot(page, '3d-drag'); await page.mouse.up();
    await page.waitForTimeout(200);
    const after = await pos(page);
    const d = (k) => [after[k][0] - before[k][0], after[k][1] - before[k][1]];
    check('dragging one moves both in 3D, equally', Math.hypot(...d(a)) > 5 && Math.abs(d(a)[0] - d(b)[0]) < 0.3 && Math.abs(d(a)[1] - d(b)[1]) < 0.3, { a: d(a), b: d(b) });
    check('...as one undo step', (await undoSteps(page)) === n + 1);
    await page.keyboard.press('Control+z');
    check('Ctrl+Z works in 3D', JSON.stringify(await pos(page)) === JSON.stringify(before));
  }
  await page.context().close();
  }

  // ---- the visible controls: Select several, Swap, a chair that finds its place ----
  if (part('swap')) {
  const page = await open({ viewport: { width: 1280, height: 800 } });
  await furnish(page, 0.8, { x: 120, y: 120 });
  await page.waitForTimeout(400);
  const type = (id) => S(page, (id) => window.useDesign.getState().furniture.find((f) => f.id === id)?.type, id);
  const several = page.getByRole('button', { name: 'Select several' });
  const pick = (id) => S(page, (id) => window.useDesign.getState().select({ kind: 'furniture', id }), id);
  for (const view of ['2d', '3d']) {
    if (view === '3d') {
      await S(page, () => { window.useDesign.getState().clearSelection(); window.useDesign.getState().setView('3d'); });
      await page.waitForSelector('.stage-wrap canvas', { timeout: 60000 });
      await page.waitForTimeout(5000);
      await page.locator('.coach-skip').click({ timeout: 1500 }).catch(() => {});
    }
    check(`${view}: "Select several" is in the bar without selecting anything first`, await several.isVisible());
    await pick('t');
    await several.click();
    check(`${view}: on a dining table it takes the chairs along`, (await picked(page)) === 'c1,c2,c3,t', await picked(page));
    check(`${view}: a bar counts them, on a computer too`, (await page.locator('.multi-dock .dock-count').innerText()).includes('4'));
    await shot(page, `${view}-several`);
    await page.locator('.multi-dock button', { hasText: 'Done' }).click();
    check(`${view}: Done ends it`, (await picked(page)) === '' && !(await page.locator('.multi-dock').count()));

    await pick('so');
    await page.locator('.sel-ring button[aria-label="Swap"], .sel-row button[aria-label="Swap"]').click({ timeout: 30000, force: true });
    const steps = await undoSteps(page);
    check(`${view}: Swap shows sofas, the present one marked`, (await page.locator('.swap-tile').count()) > 4 && (await page.locator('.swap-tile.on').count()) === 1);
    const next = view === '2d' ? 'sofa_loveseat' : 'sofa_bed';
    await page.locator('.swap-tile[data-type="sofa_leather"]').click();
    await page.locator(`.swap-tile[data-type="${next}"]`).click();
    check(`${view}: a tap swaps it, and trying two is one undo step`, (await type('so')) === next && (await undoSteps(page)) === steps + 1, await type('so'));
    await shot(page, `${view}-swap`);
    await page.locator('.swap-done').click();
    check(`${view}: the row closes`, !(await page.locator('.swap-picker').count()));
    await page.keyboard.press('Control+z');
    check(`${view}: undo brings the sofa back`, (await type('so')) === 'sofa', await type('so'));
    if (view === '2d') {
      // A new chair, tapped down beside the table.
      const v = await S(page, () => { const st = window.useDesign.getState(); st.clearSelection(); st.setTool('furniture'); st.setPendingFurniture('dining_chair'); return { ...st.pan, z: st.zoom }; });
      const b = await page.locator('.konvajs-content').boundingBox();
      await page.mouse.click(b.x + v.x + 450 * v.z, b.y + v.y + 330 * v.z);
      await page.waitForTimeout(200);
      const c = await S(page, () => { const f = window.useDesign.getState().furniture; return f.length === 7 ? [f[6].position.x, f[6].position.y, f[6].rotation] : null; });
      check('2d: a chair put down by the table takes the free place and faces it', !!c && near(c, 440, 310, 180) || !!c && c[2] === 180 && Math.abs(c[1] - 310) < 6 && c[0] > 400, c);
      await S(page, () => { const st = window.useDesign.getState(); st.setPendingFurniture(null); st.setTool('select'); st.undo(); });
    }
  }
  await page.context().close();
  }

  // ---- a phone ----
  if (part('phone')) {
  const phone = await open({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  await furnish(phone, 0.5, { x: 20, y: 260 });
  await phone.waitForTimeout(500);
  const pat = async (x, y) => {
    const bb = await phone.locator('.konvajs-content').boundingBox();
    const v = await S(phone, () => { const st = window.useDesign.getState(); return { ...st.pan, z: st.zoom }; });
    return [bb.x + v.x + x * v.z, bb.y + v.y + y * v.z];
  };
  await phone.touchscreen.tap(...(await pat(440, 180)));
  await phone.waitForTimeout(600);
  const ring = await phone.evaluate(() => [...document.querySelectorAll('.sel-ring button')].map((el) => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2, r.width]; }));
  const apart = Math.min(...ring.flatMap((q, i) => ring.slice(i + 1).map((w) => Math.hypot(q[0] - w[0], q[1] - w[1]))));
  check('the round menu has six buttons that do not overlap', ring.length === 6 && apart >= ring[0][2], { n: ring.length, apart });
  check('...all on the screen', ring.every((q) => q[0] > 22 && q[0] < 368), ring);
  await shot(phone, 'phone-ring');
  await phone.getByRole('button', { name: 'Select more' }).tap();
  await phone.waitForTimeout(400);
  const clear = await phone.evaluate(() => [document.querySelector('.toast'), document.querySelector('.mobile-selection-dock')].map((el) => el?.getBoundingClientRect()).map((r) => r && [Math.round(r.top), Math.round(r.bottom)]));
  check('the hint does not cover the bar', !!clear[0] && !!clear[1] && clear[0][1] <= clear[1][0], clear);
  await shot(phone, 'phone-hint');
  await phone.touchscreen.tap(...(await pat(360, 180)));
  await phone.waitForTimeout(400);
  await phone.touchscreen.tap(...(await pat(360, 320)));
  await phone.waitForTimeout(400);
  await phone.touchscreen.tap(...(await pat(600, 430)));
  await phone.waitForTimeout(400);
  check('taps add pieces, and a tap on the floor changes nothing', (await picked(phone)) === 'c1,c2,c3', await picked(phone));
  check('the bar counts them', (await phone.locator('.dock-count').innerText()).includes('3'));
  await shot(phone, 'phone-three');
  const cdp = await phone.context().newCDPSession(phone);
  const [x0, y0] = await pat(440, 180);
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  await touch('touchStart', x0, y0);
  for (let i = 1; i <= 6; i++) await touch('touchMove', x0 + i * 5, y0 - i * 3);
  await shot(phone, 'phone-drag');
  await touch('touchEnd');
  await phone.waitForTimeout(200);
  p = await pos(phone);
  const dx = p.c2[0] - 440, dy = p.c2[1] - 190;
  check('one finger moves them all', Math.hypot(dx, dy) > 20 && near(p.c1, 360 + dx, 190 + dy) && near(p.c3, 360 + dx, 310 + dy), p);
  await phone.getByRole('button', { name: 'Duplicate' }).last().tap();
  await phone.waitForTimeout(300);
  check('Duplicate copies all three and selects the copies', await S(phone, () => { const st = window.useDesign.getState(); return st.furniture.length === 9 && st.selectedIds.length === 3 && !st.selectedIds.includes('c1'); }));
  await shot(phone, 'phone-copies');
  await phone.getByRole('button', { name: 'Done' }).last().tap();
  await phone.waitForTimeout(200);
  check('Done ends it', await S(phone, () => { const st = window.useDesign.getState(); return !st.multiPick && !st.selectedIds.length; }) && !(await phone.locator('.dock-count').count()));
  }
  check('no page errors', errors.length === 0, errors);
} catch (e) {
  console.log('FAIL ', e.message.split('\n')[0]);
  fails++;
} finally {
  await browser?.close();
  dev.kill();
}
console.log(fails ? `${fails} FAILED` : 'Group select and move passed');
process.exit(fails ? 1 : 0);
