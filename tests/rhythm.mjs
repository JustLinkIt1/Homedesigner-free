// The rhythm game for small children: easy waits, the others are slow and kind. node tests/rhythm.mjs
import {createServer} from 'http'; import {readFile} from 'fs/promises'; import {createRequire} from 'module'
const pw = createRequire(process.env.PW_FROM || import.meta.url)('playwright-core'), root = new URL('../www/', import.meta.url)
const server = createServer(async (q, r) => { try { const f = q.url === '/' ? 'index.html' : q.url.slice(1); const b = await readFile(new URL(f, root)); r.setHeader('content-type', f.endsWith('css') ? 'text/css' : f.endsWith('js') ? 'text/javascript' : 'text/html'); r.end(b) } catch { r.statusCode = 404; r.end() } })
await new Promise(r => server.listen(0, r))
const b = await pw.chromium.launch({channel: 'chrome', args: ['--mute-audio']}), errors = []; let bad = 0
const ok = (what, yes) => { if (!yes) bad++; console.log(yes ? 'ok  ' : 'FAIL', what) }
const open = async (level, size = [390, 844]) => { const p = await b.newPage({viewport: {width: size[0], height: size[1]}}); p.on('pageerror', e => errors.push(e.message))
  await p.addInitScript(l => { localStorage.setItem('unicorn-level', l); localStorage.setItem('rainbow-language', 'en'); window.Capacitor = {Plugins: {Unlock: {check: async () => ({open: true}), addListener() {}}}} }, level)
  await p.goto(`http://127.0.0.1:${server.address().port}/`); await p.waitForSelector('#grown'); await p.waitForTimeout(400)
  await p.evaluate(() => { loop = () => {}; const c = document.querySelector('canvas'); c.width = c.height = 1; /* the rules, not the painting */ window.run = (s, each) => { for (let i = 0; i < s * 30; i++) { t += 1 / 30; draw(1 / 30); each?.() } }; window.medal = null; const a = award; award = (k, f) => { medal = k; a(k, f) } })
  await p.click('#learn'); await p.click('#rhythm'); return p }
{ const p = await open(0); await p.evaluate(() => run(.2)); await p.mouse.click(195, 300)
  ok('easy: a tap on the road starts the song', await p.evaluate(() => rhythmOn))
  ok('easy: after a minute without a tap the first ball still waits, nothing is lost', await p.evaluate(() => { run(60); return rhythmOn && rt === chart[0].time && chart.every(o => !o.state) && !pops.length && document.querySelectorAll('#board .lit').length === 1 }))
  ok('easy: a wrong key changes nothing', await p.evaluate(() => { hit(chart[0].lane === 0 ? 4 : 0); return !chart[0].state }))
  const at = await p.evaluate(() => { run(.1); return chart[0].at }); await p.mouse.click(at[0] + 12, at[1] - 14)
  ok('easy: tapping the ball itself counts', await p.evaluate(() => chart[0].state === 1)); await p.evaluate(() => run(.4))
  ok('easy: never more than two balls', await p.evaluate(() => { run(.1); return chart.filter(o => o.at).length <= 2 }))
  ok('easy: slow taps finish the song', await p.evaluate(() => { for (let i = 0; i < 12 && rhythmOn; i++) { run(3); const o = nextBall(); if (o) hit(o.lane) } run(1.5); return !rhythmOn }))
  await p.waitForTimeout(900); ok('easy: gold', await p.evaluate(() => medal === 0)); await p.close() }
for (const [level, name, gap, late] of [[1, 'medium', .85, .45], [2, 'hard', .58, .35]]) { const p = await open(level)
  const r = await p.evaluate(late => { const gaps = []; for (song = 0; song < songs.length; song++) { startRhythm(); chart.forEach((o, i) => i && gaps.push(o.time - chart[i - 1].time)) } song = 0; startRhythm()
    run(40, () => { const o = nextBall(); if (o && rt >= o.time + late - .02) hit(o.lane) }); return {gap: Math.min(...gaps), done: !rhythmOn} }, late)
  ok(`${name}: at least ${gap} s between balls in every song (${r.gap.toFixed(2)})`, r.gap >= gap); await p.waitForTimeout(900); ok(`${name}: every tap ${late} s late still earns a medal`, r.done && await p.evaluate(() => medal !== null))
  ok(`${name}: doing nothing ends kindly`, await p.evaluate(() => { let words = 0; resetSong(); startRhythm(); run(40, () => { words += pops.length }); return !rhythmOn && (tier === 2 || !words) })); await p.close() }
for (const size of [[320, 568], [844, 390], [820, 1180]]) { const p = await open(0, size); const r = await p.evaluate(() => { startRhythm(); run(8); const [x, y, r] = chart[0].at, k = buttons[chart[0].lane].getBoundingClientRect(); return {x, y, r, k: k.top, w: innerWidth} })
  ok(`${size.join('x')}: the waiting ball is on screen above the keys (radius ${Math.round(r.r)})`, r.r >= 14 && r.x - r.r >= 0 && r.x + r.r <= r.w && r.y > 76 && r.y < r.k); await p.close() }
ok('no script errors ' + errors, !errors.length); await b.close(); server.close(); console.log(bad ? bad + ' FAILED' : 'all good'); process.exit(bad ? 1 : 0)
