// Every language: is each spoken line recorded, does everything fit, does the first start speak the phone's language?
// node tests/languages.mjs [folder for pictures]   LANGS=es,vi runs a part, LANGS=start only the first start
import {createServer} from 'http'; import {readFile, readdir} from 'fs/promises'; import {createRequire} from 'module'
const pw = createRequire(process.env.PW_FROM || import.meta.url)('playwright-core'), out = process.argv[2], root = new URL('../www/', import.meta.url)
const server = createServer(async (q, r) => { try { const f = q.url === '/' ? 'index.html' : decodeURI(q.url.slice(1)); const b = await readFile(new URL(f, root)); r.setHeader('content-type', f.endsWith('css') ? 'text/css' : f.endsWith('js') ? 'text/javascript' : 'text/html'); r.end(b) } catch { r.statusCode = 404; r.end() } }).listen(+process.env.PORT || 4221)
await new Promise(r => server.on('listening', r)); const at = 'http://127.0.0.1:' + server.address().port + '/'
const browser = await pw.chromium.launch({channel: 'chrome'}); let bad = 0
const ok = (what, yes, more = '') => { if (!yes) bad++; console.log(yes ? 'ok  ' : 'FAIL', what, yes ? '' : more) }
const langs = process.env.LANGS?.split(',') || (await readdir(new URL('voices/', root))).map(f => f.slice(0, -3))
// what sticks out of the screen, is cut off, or runs out of its button
const misfits = () => { const W = innerWidth, H = innerHeight, r = []; for (const e of document.querySelectorAll('button,#caption,#card *,#study strong,select')) { const b = e.getBoundingClientRect(); if (!b.width || !b.height || getComputedStyle(e).visibility === 'hidden') continue
  const t = (e.id || e.className || e.tagName) + ' "' + e.textContent.trim().slice(0, 30) + '"'; if (!e.closest('#card') && !e.closest('#piano') && (b.left < -1 || b.right > W + 1 || b.top < -1 || b.bottom > H + 1)) r.push('outside ' + t)
  if (e.textContent.trim() && e.tagName !== 'SELECT') { const g = document.createRange(); g.selectNodeContents(e); const c = g.getBoundingClientRect(); if (c.width > b.width + 2 || (e.tagName === 'BUTTON' && !e.querySelector('svg') && c.height > b.height + 3)) r.push('too long ' + t) } } return [...new Set(r)] }
for (const lang of langs.filter(l => l !== 'start')) {
  const ctx = await browser.newContext({viewport: {width: 320, height: 568}, locale: 'en-GB'}), p = await ctx.newPage(), errors = []; p.on('pageerror', e => errors.push(e.message))
  await p.addInitScript(l => { localStorage.setItem('rainbow-language', l); window.Capacitor = {Plugins: {Unlock: {check: async () => ({open: window.owned}), addListener() {}, offer: async () => ({price: 'US$3.99'})}}} }, lang)
  await p.goto(at); await p.waitForSelector('#grown'); await p.waitForFunction(() => heard === code)
  const missing = await p.evaluate(() => { const l = lessons[code], a = [labels[5], ...L[9].split('|')]; for (const c of palette) a.push(phrase(1, c), phrase(2, c), phrase(3, c)); nums.forEach((n, i) => i && a.push(n, phrase(7, n), phrase(8, n), phrase(labels[11] ? 11 : 3, n)))
    for (const i of [2, 11, 12]) for (const w of l[i].split(' ')) a.push(l[3].replace('#', w), l[4].replace('#', w), l[7].replace('#', w)); for (const t of sums) for (const [x, y] of t) a.push(l[y > 0 ? 5 : 6].replace('@', nums[x]).replace('#', nums[Math.abs(y)]), l[7].replace('#', nums[x + y])); return a.filter(v => !recorded[code + ':' + v]) })
  ok(lang + ': every line is recorded', !missing.length, missing.length + ' ' + missing.slice(0, 5).join(' | '))
  const plays = await p.evaluate(async () => { audio ??= new AudioContext(); const r = []; for (const k in recorded) { const b = await clipBuffer(k); if (b.duration < .3 || b.duration > 7) r.push(k + ' ' + b.duration.toFixed(1)) } return r })
  ok(lang + ': every recording plays', !plays.length, plays.join(' | '))
  for (const [n, w, h] of [['small', 320, 568], ['phone', 390, 844], ['flat', 667, 375], ['ipad', 820, 1180]]) {
    await p.setViewportSize({width: w, height: h}); const seen = []; const look = async what => { const m = await p.evaluate(misfits); if (m.length) seen.push(what + ': ' + m.join(', ')) }, shot = async what => { if (out && n === 'phone') await p.screenshot({path: `${out}/lang-${lang}-${what}.png`}) }
    await p.evaluate(() => { silence(); if (mode) $('home').click() }); await look('menu'); await shot('menu')
    for (const g of ['colours', 'numbers', 'maths', 'reading']) { await p.evaluate(g => { tier = 2; levelLabel(); openTask(g); silence() }, g); await look(g); if (g !== 'numbers') await shot(g)
      if (g === 'reading') for (let i = 0; i < 48; i++) { await p.evaluate(i => { tier = i >> 4; lessonStep = i % 16; newRound(); clue?.(); silence() }, i); await look('word ' + i) }
      if (g === 'colours') for (let i = 0; i < 4; i++) { await p.evaluate(i => { caption.textContent = [labels[4], shout('20 ' + labels[10]), lessons[code][8], lessons[code][9]][i] }, i); await look('title ' + i) }
      await p.evaluate(() => { silence(); clearTimeout(hintTimer); clearTimeout(roundTimer); $('home').click() }) }
    ok(`${lang}, ${n}: everything fits`, !seen.length, seen.slice(0, 6).join(' ; '))
  }
  ok(lang + ': no script errors', !errors.length, errors.join()); await ctx.close()
}
if (!process.env.LANGS || langs.includes('start')) for (const [phone, want] of [['es-MX', 'es'], ['pt-BR', 'pt'], ['en-US', 'us'], ['en-GB', 'en'], ['en-AU', 'en'], ['tr-TR', 'tr'], ['id-ID', 'id'], ['vi-VN', 'vi'], ['lb-LU', 'lb'], ['ja-JP', 'us']]) { const c = await browser.newContext({locale: phone}), p = await c.newPage(); await p.goto(at); ok(`a phone set to ${phone} starts in ${want}`, await p.evaluate(() => code) === want); await c.close() }
await browser.close(); server.close(); console.log(bad ? bad + ' FAILED' : 'all good'); process.exit(bad ? 1 : 0)
