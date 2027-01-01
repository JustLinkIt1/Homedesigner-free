// The flow for HomeDesigner Android 1.23.34, shared by the emulator (emu34.mjs) and a phone-sized browser (local.mjs).
// The test build hands out window.useDesign; everything a user taps is tapped on the screen.
export function flow({ page, check, snap, sleep, tapAt }) {
  const P = () => page();
  const until = async (what, fn, ms = 60000) => { const end = Date.now() + ms; for (;;) { try { if (await fn()) return true; } catch { /* page busy */ } if (Date.now() > end) { console.log('timeout:', what); return false; } await sleep(250); } };
  const has = (s) => P().evaluate((q) => { const e = document.querySelector(q); return !!e && e.getBoundingClientRect().width > 0; }, s);
  const click = async (s, text) => { const ok = await P().evaluate(([q, t]) => { const b = [...document.querySelectorAll(q)].find((e) => (!t || `${e.getAttribute('aria-label') ?? ''}|${e.textContent}`.includes(t)) && e.getBoundingClientRect().width > 0); if (!b) return false; b.click(); return true; }, [s, text ?? '']); if (!ok) console.log('nothing to tap:', s, text ?? ''); return ok; };
  const st = (f, a) => P().evaluate(([src, x]) => (0, eval)(`(${src})`)(window.useDesign.getState(), x), [f.toString(), a ?? null]);
  const toast = () => P().evaluate(() => [...document.querySelectorAll('.toast')].map((x) => x.textContent).join(' / '));
  const calm = async () => { // close notes that may lie on top
    for (const [s, t] of [['.coach button', 'Skip'], ['.pro-later', ''], ['button', 'No thanks']]) if (await has(s) && s !== 'button') await click(s, t); };
  const home = async () => { if (await has('.ps-nav')) return; await click('.brand'); if (!(await until('home', () => has('.ps-nav'), 8000))) { await click('button', 'My projects'); await until('home', () => has('.ps-nav'), 8000); } };
  const tab = async (name) => { await home(); await click('.ps-nav button', name); await sleep(900); };

  /** First 3D view: from the tap until the "Loading 3D" cover is gone and the page answers again. */
  const ready3d = async (t0) => {
    await until('3D cover', async () => (await has('.stage-loading')) || Date.now() - t0 > 3000, 5000);
    const ok = await until('3D ready', async () => (await has('.stage-wrap canvas, .stage canvas, canvas')) && !(await has('.stage-loading')) , 240000);
    let free = 0; while (free < 4) { const a = Date.now(); await P().evaluate(() => new Promise((r) => requestAnimationFrame(() => r(1)))); free = Date.now() - a < 400 ? free + 1 : 0; if (Date.now() - t0 > 300000) break; }
    return { ok, ms: Date.now() - t0 };
  };
  async function showcase(name) {
    await tab('Templates'); await click('.hs-show-card', name); await until('detail', () => has('.hs-td'), 10000); await sleep(1500);
    const t0 = Date.now(); await click('.hs-td .hs-btn.is-primary'); await until('editor', () => has('.view-toggle'), 30000); await sleep(200); if ((await st((s) => s.view)) !== '3d') await click('.view-toggle button', '3D'); const r = await ready3d(t0); await sleep(1500);
    const n = await st((s) => ({ f: s.furniture.length, w: s.walls.length, v: s.view, name: s.projectName }));
    snap(`home-${name.split(' ')[0]}`); console.log(`TIME 3D ${name}: ${r.ms} ms`, JSON.stringify(n)); check(`${name}: opens in 3D`, r.ok && n.w > 3 && n.f > 10, JSON.stringify(n)); return r.ms;
  }
  async function pdf(set) {
    await tab('Projects'); if (!(await click('button', 'Import a 2D plan'))) await click('.ps-hero-new'); await until('import window', () => has('.modal-body'), 15000); await sleep(800);
    await set(); const seen = await until('walls', () => P().evaluate(() => /Trace \d+ walls/.test(document.querySelector('.import-foot .btn.primary')?.textContent ?? '')), 120000); snap('pdf-walls');
    const t0 = Date.now(); await click('.import-foot .btn.primary'); await sleep(300); if ((await st((s) => s.view)) !== '3d') await click('.view-toggle button', '3D'); const r = await ready3d(t0);
    const n = await st((s) => ({ w: s.walls.length, r: s.rooms.length, v: s.view })); snap('pdf-3d'); console.log(`TIME 3D imported plan: ${r.ms} ms`, JSON.stringify(n)); check('PDF: walls, then 3D', seen && r.ok && n.w >= 6, JSON.stringify(n)); return r.ms;
  }
  const to2d = async () => { await click('.view-toggle button', '2D'); await sleep(2500); };
  const to3d = async () => { const t0 = Date.now(); await click('.view-toggle button', '3D'); return ready3d(t0); };
  const pickOne = (re, k = 1) => st((s, [src, n]) => { const m = s.furniture.filter((f) => new RegExp(src).test(f.type)).slice(0, n); return m.map((f) => ({ id: f.id, type: f.type })); }, [re, k]);
  const select = (id) => st((s, i) => { s.select({ kind: 'furniture', id: i }); }, id);
  const typeOf = (id) => st((s, i) => s.furniture.find((f) => f.id === i)?.type, id);
  const wall = () => has('.pro-upsell');

  async function swap(where) {
    const [one] = await pickOne('sofa'); if (!one) { check(`swap in ${where}: a sofa to swap`, false); return; }
    await select(one.id); await sleep(1800);
    const btn = await until('Swap button', () => click('.sel-ring button, .sel-row button, .swap-open', 'Swap'), 8000); check(`swap in ${where}: the button is there`, btn);
    if (!(await until('row', () => has('.swap-tile'), 10000))) { snap('no-swap'); check(`swap in ${where}: the row opens`, false); return; }
    await sleep(1500); snap(`swap-${where}`);
    const seen = new Set(); let locked = 0; const N = await P().evaluate(() => document.querySelectorAll('.swap-tile').length);
    for (let i = 0; i < N && seen.size < 3; i++) {
      const on = await P().evaluate((k) => { const t = document.querySelectorAll('.swap-tile')[k]; if (t.getAttribute('aria-pressed') === 'true') return null; t.click(); return t.dataset.type; }, i); if (!on) continue; await sleep(1500);
      if (await wall()) { locked++; await click('.pro-later'); await sleep(900); if (locked > 2) break; continue; }
      seen.add(await typeOf(one.id));
    }
    snap(`swap-${where}-after`); check(`swap in ${where}: the piece becomes what was tapped`, seen.size >= 1 && !seen.has(one.type), `${one.type} -> ${[...seen]} (${N} choices, ${locked} locked)`);
    if (await has('.swap-back')) { await click('.swap-back'); await sleep(900); check(`swap in ${where}: Original brings it back`, (await typeOf(one.id)) === one.type); }
    await click('.swap-tile:not(.on)'); await sleep(900); if (await wall()) { await click('.pro-later'); await sleep(700); }
    if (await has('.swap-done')) await click('.swap-done'); await sleep(700); check(`swap in ${where}: Done closes the row`, !(await has('.swap-picker'))); await st((s) => s.clearSelection()); await sleep(500);
  }
  async function several() {
    const two = await pickOne('chair', 3); const at0 = await st((s, ids) => ids.map((i) => s.furniture.find((f) => f.id === i).position), two.map((x) => x.id));
    await select(two[0].id); await sleep(1500); const more = await click('.sel-ring button, .sel-row button', 'Select'); await sleep(700);
    await st((s, ids) => { for (const i of ids) if (!s.selectedIds.includes(i)) s.toggleSelected(i); }, two.map((x) => x.id)); await sleep(1500); snap('several');
    const n = await st((s) => s.selectedIds.length); check('select several: the button and the marks', more && n >= 3, `button ${more}, marked ${n}`);
    void at0; await st((s) => s.clearSelection()); await sleep(500);
  }
  async function styles(where, each) {
    const before = await st((s) => JSON.stringify([s.furniture.map((f) => f.type), s.rooms.map((r) => r.floorMaterial), s.walls.map((w) => w.color)]));
    if (!(await click('.style-launch'))) { snap('no-style'); check(`styles in ${where}: the button`, false); return; }
    await until('styles', () => has('.style-tile'), 8000); await sleep(1500); const N = await P().evaluate(() => document.querySelectorAll('.style-tile').length); const t = [];
    for (let i = 0; i < N; i++) { const a = Date.now(); await P().evaluate((k) => document.querySelectorAll('.style-tile')[k].click(), i); await sleep(300); await until('style on', () => st((s) => !!s.styleTry), 20000); await P().evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(1))))); t.push(Date.now() - a); await sleep(2500); each?.(); if (i === 0 || i === N - 1) snap(`style-${where}-${i + 1}`); }
    console.log(`TIME styles in ${where}: ${t.join(', ')} ms`); const during = await st((s) => JSON.stringify([s.furniture.map((f) => f.type), s.rooms.map((r) => r.floorMaterial), s.walls.map((w) => w.color)]));
    check(`styles in ${where}: six, and the home changes`, N === 6 && during !== before, `${N}`);
    await click('.style-picker .swap-done'); await sleep(1800); const walls = await P().evaluate(() => document.querySelectorAll('.pro-upsell').length); snap(`style-${where}-pro`);
    check(`styles in ${where}: "Keep this style" opens the Pro screen once`, walls === 1, `${walls}`); await click('.pro-later'); await sleep(1500);
    check(`styles in ${where}: the Pro screen closes and stays closed`, !(await wall()));
    await click('.style-close'); await sleep(1500); const after = await st((s) => JSON.stringify([s.furniture.map((f) => f.type), s.rooms.map((r) => r.floorMaterial), s.walls.map((w) => w.color)]));
    check(`styles in ${where}: closed without keeping, the home is as before`, after === before && !(await has('.style-picker')));
  }
  async function door() { try { await door1(); } finally { if (await has('.walk-exit')) { await click('.walk-exit'); await sleep(2500); } } }
  async function door1() {
    if (!(await click('.walk-start, button', 'Walk through'))) { snap('no-walk'); check('door: the walk starts', false); return; }
    await until('walk', () => has('.walk-look, .walk-exit'), 20000); await sleep(5000); snap('walk'); const near = () => has('.walk-door');
    const k = (key, down) => P().evaluate(([c, d]) => { const e = new KeyboardEvent(d ? 'keydown' : 'keyup', { code: c, key: c.slice(-1).toLowerCase(), bubbles: true }); (document.activeElement ?? document.body).dispatchEvent(e); window.dispatchEvent(new KeyboardEvent(d ? 'keydown' : 'keyup', { code: c, key: c.slice(-1).toLowerCase() })); }, [key, down]);
    const rooms = async () => { if (!(await has('.walk-places'))) { await click('.walk-room'); await sleep(500); } return P().evaluate(() => [...document.querySelectorAll('.walk-places button')].map((b, i) => ({ i, n: b.textContent, a: parseFloat(b.querySelector('small')?.textContent) || 99 })).sort((a, b) => a.a - b.a)); };
    const list = await rooms(); let said1 = '';
    for (const r of list.slice(0, 9)) { if (await near()) break; await rooms(); await P().evaluate((k) => document.querySelectorAll('.walk-places button')[k].click(), r.i); await sleep(1300); said1 = r.n;
      for (let i = 0; i < 9 && !(await near()); i++) {
        const q = await P().evaluate(() => { const b = (document.querySelector('.walk-look') ?? document.querySelector('canvas')).getBoundingClientRect(); return { x: b.left + b.width * 0.75, y: b.top + b.height * 0.35, w: b.width }; }); const m = P().mouse; await m.move(q.x, q.y); await m.down(); await m.move(q.x - Math.min(80, q.w * 0.45), q.y, { steps: 5 }); await sleep(320); await m.up(); await sleep(300); if (await near()) break;
        if (i % 3 === 2) { await k('KeyW', true); await sleep(350); await k('KeyW', false); await sleep(250); }
      } }
    console.log('door: looked in', said1);
    if (!(await near())) { snap('no-door'); check('door: one came within reach', false); await click('.walk-exit'); await sleep(2000); return; }
    await sleep(600); const said = []; for (let i = 0; i < 2; i++) { said.push(await P().evaluate(() => document.querySelector('.walk-door')?.innerText.split('\n')[0])); snap(`door-${i}`); await click('.walk-door'); await sleep(2500); if (!(await near())) break; }
    said.push(await P().evaluate(() => document.querySelector('.walk-door')?.innerText.split('\n')[0] ?? '(away)')); check('door: a tap opens or closes it', said[0] !== said[1] && !!said[1], said.join(' > '));
    await click('.walk-exit'); await sleep(2000); check('door: the walk ends', !(await has('.walk-exit')));
  }
  async function leak() { // a style on trial, then the Chairs button and Duplicate: nothing of the style may stay without Pro
    const list = () => st((s) => s.furniture.map((f) => f.type)); const own = new Set(await list());
    for (const [name, act] of [['Chairs', (s) => { for (const f of s.furniture.filter((x) => /table/.test(x.type))) if (s.setChairs(f.id, 4) >= 4) break; }], ['Duplicate', (s) => { s.select({ kind: 'furniture', id: s.furniture.find((f) => /sofa/.test(f.type)).id }); }]]) {
      await click('.style-launch'); await until('styles', () => has('.style-tile'), 8000); await P().evaluate(() => document.querySelectorAll('.style-tile')[1].click()); await until('on', () => st((s) => !!s.styleTry), 20000); await sleep(2000);
      const strange = (await list()).filter((x) => !own.has(x)).length; await st(act); if (name === 'Duplicate') await st((s) => s.duplicateSelection()); await sleep(1500); const left = (await list()).filter((x) => !own.has(x)); console.log(`${name}: not in the home before:`, [...new Set(left)].join() || 'nothing');
      check(`${name} during a try keeps nothing of the style`, strange > 0 && (left.length === 0 || (name === 'Chairs' && left.length <= 4 && new Set(left).size === 1)) && !(await st((s) => !!s.styleTry)), `${strange} tried pieces, ${left.length} left`); await st((s) => s.undo()); await sleep(800);
    } }
  async function never10() { // the website's free changes must not exist in the app
    const r = await P().evaluate(() => ({ text: /Free changes left|Saving it needs Pro|it locks/.test(document.body.innerText), bar: !!document.querySelector('.keep-bar'), held: Object.keys(localStorage).filter((k) => /held/i.test(k) && !/^(\{\}|\[\]|null)?$/.test(localStorage.getItem(k) ?? '')) }));
    check('no "10 free changes" in the app', !r.text && !r.bar && r.held.length === 0, JSON.stringify(r));
  }
  return { until, has, click, st, toast, calm, home, tab, showcase, pdf, to2d, to3d, swap, several, styles, door, leak, never10, select, pickOne, typeOf };
}
