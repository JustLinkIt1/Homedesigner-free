// Children get time to think: when do the clues come? node tests/clues.mjs [folder for pictures]
import {createServer} from 'http'; import {readFile} from 'fs/promises'; import {createRequire} from 'module'
const pw = createRequire(process.env.PW_FROM || import.meta.url)('playwright-core'), out = process.argv[2]
const root = new URL('../www/', import.meta.url)
const server = createServer(async (q, r) => { try { const f = q.url === '/' ? 'index.html' : q.url.slice(1); const b = await readFile(new URL(f, root)); r.setHeader('content-type', f.endsWith('css') ? 'text/css' : f.endsWith('js') ? 'text/javascript' : 'text/html'); r.end(b) } catch { r.statusCode = 404; r.end() } }).listen(4211)
let bad = 0 // one game at a time: the page is big, and a small PC runs out of memory
const games = process.env.GAMES?.split(',') || ['colours', 'numbers', 'maths', 'reading'], levels = process.env.LEVELS?.split(',').map(Number) || [0, 1, 2]
const ok = (what, yes) => { if (!yes) bad++; console.log(yes ? 'ok  ' : 'FAIL', what) }
const clue = p => p.evaluate(() => !!document.querySelector('#choices .hint') || !document.querySelector('#sample').hidden || !!document.querySelector('#study:not([hidden]) em'))
const tap = (p, right) => p.evaluate(right => { const want = mode === 'colours' ? palette[goal] : mode === 'numbers' ? nums[goal] : mode === 'maths' ? nums[answer] : answer
  const b = [...document.querySelectorAll('#choices button')].find(b => (b.getAttribute('aria-label') === String(want)) === right); b.dispatchEvent(new PointerEvent('pointerdown', {bubbles: true})); b.click() }, right)
async function play(name, tier) {
  const browser = await pw.chromium.launch({channel: 'chrome'}), p = await browser.newPage({viewport: {width: 390, height: 844}}); const errors = []; p.on('pageerror', e => errors.push(e.message))
  await p.clock.install(); await p.addInitScript(t => { localStorage.setItem('unicorn-level', t); window.Capacitor = {Plugins: {Unlock: {check: async () => ({open: true}), addListener() {}}}} }, tier)
  await p.goto('http://127.0.0.1:4211/'); await p.waitForSelector('#grown'); await p.evaluate(() => { window.sky = draw; loop = () => {} }); /* a minute of fast-forward drawing would fill the memory */ await p.clock.runFor(300)
  const start = async () => { await p.evaluate(n => { if (mode) document.querySelector('#home').click(); openTask(n) }, name); if (name === 'numbers') { await p.evaluate(() => { const go = () => { const b = [...document.querySelectorAll('#choices .spark')].find(b => !b.disabled); if (b) { b.click(); go() } }; go(); silence(); showDigits() }) } }
  const shot = async n => { if (out && !tier) { await p.evaluate(() => sky(0)); await p.screenshot({path: `${out}/${n}-${name}.png`}) } }
  const at = `${name}, level ${tier + 1}: `, quiet = [15, 20, 25][tier], more = [15, 25, 40][tier]
  await start(); ok(at + 'nothing gives it away at the start', !await clue(p) && (name !== 'numbers' || !/\d/.test(await p.textContent('#caption')))); if(name==='colours')ok(at+'only the listening prompt is visible',await p.evaluate(()=>caption.textContent===toolsText[4] && sample.hidden)); await shot('think')
  await p.clock.runFor((quiet + more - 2) * 1000); ok(at + `no clue for ${quiet + more - 2} s`, !await clue(p)); await p.clock.runFor(4000); ok(at + 'then a clue', await clue(p)); await shot('clue')
  await start(); await tap(p, false); await p.clock.runFor(1500); ok(at + 'one mistake: still no clue', !await clue(p)); await tap(p, false); await p.clock.runFor(300); ok(at + 'second mistake: a clue', await clue(p))
  await tap(p, true); ok(at + 'the right answer still counts', await p.evaluate(() => won)); await p.clock.runFor(3000); ok(at + 'the next one starts fresh', await p.evaluate(() => !won && misses === 0) && !await clue(p))
  await start(); await p.clock.runFor((quiet - 2) * 1000); await p.evaluate(() => document.querySelector('#task').dispatchEvent(new PointerEvent('pointerdown'))); await p.clock.runFor((more + 4) * 1000); ok(at + 'a touch starts the time again', !await clue(p))
  if (name === 'maths') { await start(); await p.evaluate(() => document.querySelectorAll('#study .group button:not(:disabled)').forEach(b => b.click())); await p.clock.runFor(1000); ok(at + 'counting the stars does not show the answer', !await clue(p)) }
  ok(at + 'no script errors ' + errors.join(), !errors.length); await browser.close()
}
for (const n of games) for (const t of levels) await play(n, t)
server.close(); console.log(bad ? bad + ' FAILED' : 'all good'); process.exit(bad ? 1 : 0)
