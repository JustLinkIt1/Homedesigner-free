// The AI bar with our server answered in the page (aifake.js). Used by local.mjs (phone-sized browser) and emu43.mjs (emulator).
// page(): the page, back(): the phone's back button, tap(x,y) in CSS px, keyboard(): is the soft keyboard up (emulator only)
export function aiflow({ page, check, snap, sleep, back }) {
  const P = () => page();
  const ev = (f, a) => P().evaluate(f, a);
  const has = (q) => ev((s) => [...document.querySelectorAll(s)].some((e) => e.getBoundingClientRect().width > 0), q);
  const click = (q, text) => ev(([s, t]) => { const b = [...document.querySelectorAll(s)].find((e) => (!t || (e.getAttribute('aria-label') ?? '').includes(t) || e.textContent.includes(t)) && e.getBoundingClientRect().width > 0); if (!b) return false; b.click(); return true; }, [q, text]);
  const until = async (fn, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { try { if (await fn()) return true; } catch { /* busy */ } await sleep(200); } return false; };
  const st = () => ev(() => { const s = window.useDesign.getState(); return { floors: s.floors.map((f) => f.name), mat: s.rooms[0]?.floorMaterial, rooms: s.rooms.length, walls: s.walls.length, trying: s.styleTry?.id ?? null, past: s._past.length }; });
  const signIn = () => ev(() => window.useAuthStore.setState({ account: { subject: 'test', email: null, name: 'Test', imageUrl: null }, ready: true, busy: false, purchasesLinked: true }));
  const calls = () => ev(() => window.__ai.length);
  const lines = () => ev(() => [...document.querySelectorAll('.ai-bar-line')].map((e) => e.innerText.replace(/\s+/g, ' ')));
  const saved = () => ev(() => { const id = JSON.parse(JSON.stringify(localStorage.getItem('homedesigner.activeProject.v1') ?? '')).replace(/"/g, ''); const d = JSON.parse(localStorage.getItem(`homedesigner.project.${id}`) ?? 'null'); return { id, floors: d?.floors?.length ?? null }; });
  const open = async () => { if (await has('.ai-bar')) return true; await click('.mt-ai') || await click('button', 'AI assistant'); return until(() => has('.ai-bar'), 8000); };
  /** Type as a person does (React needs the real setter), then the send button. */
  const say = async (text, wait = true) => { const n = (await lines()).length; await ev((t) => { const a = document.querySelector('.ai-bar textarea'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(a, t); a.dispatchEvent(new Event('input', { bubbles: true })); }, text); await sleep(250); const sent = await click('.ai-bar form button[type=submit]'); if (!wait) return sent; await until(async () => (await lines()).length >= n + 2 && !(await has('.ai-bar-busy')), 15000); await sleep(3500); return sent; };
  /** Where things are: nothing of the bar may leave the screen, and the plan keeps some room. */
  const fits = () => ev(() => { const r = (q) => { const e = document.querySelector(q); if (!e) return null; const b = e.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom].map(Math.round); }; const v = window.visualViewport; return { screen: [innerWidth, innerHeight], seen: [Math.round(v.width), Math.round(v.height)], bar: r('.ai-bar'), field: r('.ai-bar textarea'), send: r('.ai-bar form button[type=submit]'), stage: r('.stage-wrap') }; });
  const inside = (f, b) => !!b && b[0] >= -1 && b[1] >= -1 && b[2] <= f.seen[0] + 1 && b[3] <= f.seen[1] + 1;

  async function signedOut() {
    check('AI bar: the button opens it', await open()); await sleep(1200); await snap('bar-signed-out');
    check('signed out: asks to sign in, no field', (await has('.ai-bar .btn.primary')) && !(await has('.ai-bar textarea')), (await ev(() => document.querySelector('.ai-bar')?.innerText.replace(/\s+/g, ' ') ?? '')).slice(0, 220));
    if (await has('.pro-upsell')) { console.log('NOTE the timed Pro screen lies on top'); await back(); await sleep(900); check('Back closes the Pro screen first, the bar stays', !(await has('.pro-upsell')) && (await has('.ai-bar'))); } await back(); await sleep(900); check('Back closes the bar and stays in the editor', !(await has('.ai-bar')) && (await has('.view-toggle')));
  }
  async function change() {
    await signIn(); await open(); await sleep(1500); await snap('bar-signed-in'); const f = await fits(); check('signed in: field and send button are on the screen', inside(f, f.field) && inside(f, f.send), JSON.stringify(f));
    const a = await st(); await say('a concrete floor'); let b = await st(); await snap('bar-changed'); check('a change is made and said', b.mat === 'concrete' && b.past === a.past + 1, JSON.stringify([a, b, await lines()]));
    await click('.ai-bar-undo'); await sleep(900); b = await st(); check('Undo this change takes it back', b.mat === a.mat, b.mat);
    await say('Can you help?'); b = await st(); check('a question changes nothing and offers choices', b.mat === a.mat && (await has('.ai-bar-choice')), JSON.stringify((await lines()).slice(-1)));
    await ev(() => { window.__aiFail = true; }); await say('a concrete floor again'); await ev(() => { window.__aiFail = false; }); check('an answer that fails: said, plan as it was', (await st()).mat === a.mat && (await has('.ai-bar-line.failed')), JSON.stringify((await lines()).slice(-1)));
  }
  async function storey() {
    await open(); await sleep(800); const a = await st(), s0 = await saved(); await say('a storey on top'); let b = await st(); await snap('bar-storey-try');
    check('an extra storey is a try', b.floors.length === a.floors.length + 1 && b.trying === 'ai', JSON.stringify(b)); check('the saved project does not have it', (await saved()).floors === s0.floors, JSON.stringify([s0, await saved()]));
    await back(); await sleep(900); await snap('try-bar'); check('with the bar closed the try says so', (await has('.try-bar')) && !(await has('.ai-bar')));
    await click('.try-bar .btn.primary'); await sleep(1500); const walls = await ev(() => document.querySelectorAll('.pro-upsell').length); await snap('try-pro'); check('"Keep it with Pro" opens the Pro screen once', walls === 1, `${walls}`); await click('.pro-later'); await sleep(1500);
    b = await st(); check('Later: it is still only a try', b.trying === 'ai' && (await saved()).floors === s0.floors, JSON.stringify(b));
    await ev(() => { const s = window.useDesign.getState(); s.addFurniture('sofa', { x: 100, y: 100 }); }); await sleep(900); b = await st(); check('a change by hand ends the try without the storey', b.trying === null && b.floors.length === a.floors.length && (await saved()).floors === s0.floors, JSON.stringify(b)); await ev(() => window.useDesign.getState().undo());
    await open(); await say('another style'); b = await st(); check('a home style from the bar is a try too', b.trying === 'ai', JSON.stringify(b)); await ev(() => window.useDesign.getState().endHomeStyle(false)); await sleep(500); await back(); await sleep(600);
  }
  /** Leaving the app in the middle of a try: after a new start nothing of it is there. */
  const startTry = async () => { await signIn(); await open(); await say('a storey on top'); return (await st()).trying === 'ai'; };
  async function empty() {
    await ev(() => window.__setPoints(0)); await signIn(); await open(); await ev(() => window.useAuthStore.setState({ account: { subject: 'test2', email: null, name: 'Test', imageUrl: null } })); await sleep(2500); await snap('bar-no-points');
    const t = await ev(() => document.querySelector('.ai-bar')?.innerText.replace(/\s+/g, ' ') ?? ''); check('no points, no Pro: Pro is offered, no packs', /Pro/.test(t) && !/2,000|2000/.test(t), t.slice(0, 260));
    await click('.ai-pro-offer .btn.primary'); await sleep(1200); check('See Pro opens the Pro screen', (await ev(() => document.querySelectorAll('.pro-upsell').length)) === 1); await click('.pro-later'); await sleep(900); await ev(() => window.__setPoints(400)); await back(); await sleep(600);
  }
  return { ev, has, click, until, st, signIn, open, say, fits, inside, lines, calls, saved, signedOut, change, storey, startTry, empty };
}
