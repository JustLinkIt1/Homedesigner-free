// Plays the menu as a child and as a parent, with a stand-in for Apple. node tests/lock.mjs [folder for pictures]
import {createServer} from 'http'; import {readFile, mkdir} from 'fs/promises'; import {createRequire} from 'module'
const pw = createRequire(process.env.PW_FROM || import.meta.url)('playwright-core')
const root = new URL('../www/', import.meta.url), out = process.argv[2]
const server = createServer(async (q, r) => { try { const f = q.url === '/' ? 'index.html' : q.url.slice(1); const b = await readFile(new URL(f, root)); r.setHeader('content-type', f.endsWith('css') ? 'text/css' : f.endsWith('js') ? 'text/javascript' : 'text/html'); r.end(b) } catch { r.statusCode = 404; r.end() } }).listen(4210)
if (out) await mkdir(out, {recursive: true})
const browser = await pw.chromium.launch({channel: 'chrome'})
let bad = 0; const ok = (what, yes) => { if (!yes) bad++; console.log(yes ? 'ok  ' : 'FAIL', what) }
async function open(size, {lang = 'en', store = {}, owned = false, none = false, keep = {}} = {}) {
  const page = await browser.newPage({viewport: {width: size[0], height: size[1]}, hasTouch: true}); page.errors = []
  page.on('pageerror', e => page.errors.push(e.message))
  await page.addInitScript(([lang, store, owned, none, keep]) => {
    localStorage.setItem('rainbow-language', lang); for (const k in keep) if (!localStorage.getItem(k)) localStorage.setItem(k, keep[k])
    window.asked = []; const S = window.S = {open: owned, price: '3,99 €', buy: 'done', restore: 'nothing', ...store}
    const job = (n, f) => () => { asked.push(n); return new Promise(r => setTimeout(() => r(f()), 60)) }
    if (!none) window.Capacitor = {Plugins: {Unlock: {check: job('check', () => ({open: S.open})), offer: job('offer', () => ({price: S.price})),
      buy: job('buy', () => { if (S.buy === 'done') S.open = true; return {result: S.buy, open: S.open} }),
      restore: job('restore', () => { if (S.restore === 'done') S.open = true; return {result: S.restore, open: S.open} }), addListener: (n, f) => { window.apple = f }}}}
  }, [lang, store, owned, none, keep])
  await page.goto('http://127.0.0.1:4210/'); await page.waitForSelector('#grown'); await page.waitForTimeout(250); return page
}
const text = p => p.evaluate(() => document.querySelector('#veil.on #card')?.innerText || ''), wait = p => p.waitForTimeout(520)
const btn = (p, t) => p.locator('#card button', {hasText: t}).first().click()
async function solve(p, wrongBy = 0) { const [a, b] = (await text(p)).match(/(\d+) × (\d+)/).slice(1).map(Number); for (const k of String(a * b + wrongBy)) await p.locator('#pad button', {hasText: k}).first().click(); await p.locator('#pad button').last().click() }
const shot = async (p, n) => out && p.screenshot({path: `${out}/${n}.png`})
const jobs = [
async () => { const p = await open([390, 844]); await shot(p, '1-menu')
  for (const id of ['learn', 'maths', 'reading']) { await p.click('#' + id); await wait(p); const s = await text(p); ok(id + ' is asleep, no price and no shop', /asleep/.test(s) && !/[€$\d]/.test(s) && await p.evaluate(() => document.body.classList.contains('menu') && document.querySelectorAll('#card button').length === 1 && !document.querySelector('#card .link'))); if (id === 'learn') await shot(p, '2-asleep'); await p.mouse.click(5, 840); await wait(p) }
  for (const id of ['colours', 'numbers']) { await p.click('#' + id); ok(id + ' plays for free', await p.isVisible('#task')); await p.click('#home') }
  await p.click('#maths'); await wait(p); await btn(p, 'Play Swing'); ok('Play Swing starts Swing', await p.evaluate(() => active && !document.querySelector('#veil.on')))
  ok('Apple was only asked what is owned', await p.evaluate(() => asked.join() === 'check')); ok('no script errors', !p.errors.length) ; await p.close() },
async () => { const p = await open([390, 844]); await p.click('#grown'); await wait(p); await shot(p, '3-sum'); const first = await text(p); ok('sum before any price', /×/.test(first) && !/€/.test(first))
  await solve(p, 1); await wait(p); const second = await text(p); ok('a wrong answer brings a new sum', /Not quite/.test(second)); await solve(p, 1); await wait(p); await solve(p, 2); await wait(p)
  ok('three wrong answers close it for a minute', /in a minute/.test(await text(p)) && !await p.$('#pad')); await btn(p, 'Back'); await p.reload(); await p.waitForSelector('#grown'); await p.click('#grown'); await wait(p); ok('and starting the game again does not help', /in a minute/.test(await text(p)))
  ok('price was never fetched', await p.evaluate(() => !asked.includes('offer'))); await p.close() },
async () => { const p = await open([390, 844]); await p.click('#grown'); await wait(p); await solve(p); await p.waitForTimeout(200); await p.locator('#card .go').click(); ok('a tap that comes too fast does not buy', await p.evaluate(() => !asked.includes('buy')))
  await wait(p); await shot(p, '4-price'); ok('price comes from Apple', /3,99 €/.test(await text(p))); await p.evaluate(() => { const b = document.querySelector('#card .go'); b.click(); b.click(); b.click() }); await p.waitForTimeout(250)
  ok('three quick taps ask Apple once', await p.evaluate(() => asked.filter(x => x === 'buy').length === 1)); ok('all six awake after the purchase', /awake/.test(await text(p)) && !await p.$('.asleep')); await wait(p); await shot(p, '5-done'); await btn(p, 'Back'); await p.click('#maths'); ok('Maths opens', await p.isVisible('#task')); await p.click('#home')
  await p.click('#grown'); await wait(p); await solve(p); await wait(p); ok('no second purchase on offer', !/€/.test(await text(p))); await btn(p, 'Back'); await p.evaluate(() => apple({open: false})); ok('a refund closes them again', await p.evaluate(() => document.querySelectorAll('.asleep').length === 3)); ok('no script errors ', !p.errors.length); await p.close() },
async () => { for (const [result, words] of [['cancelled', /^(?!.*(work|wait)).*$/s], ['pending', /approval/], ['failed', /didn’t work/]]) { const p = await open([390, 844], {store: {buy: result}}); await p.click('#grown'); await wait(p); await solve(p); await wait(p); await btn(p, 'Unlock'); await p.waitForTimeout(200); ok(result + ' leaves them locked', words.test((await text(p)).replace(/Apple then.*/s, '')) && await p.evaluate(() => document.querySelectorAll('.asleep').length === 3)); if (result === 'pending') { await p.evaluate(() => apple({open: true})); ok('a later approval wakes them', !await p.$('.asleep')) } await p.close() } },
async () => { const p = await open([390, 844], {store: {price: ''}}); await p.click('#grown'); await wait(p); await solve(p); await wait(p); ok('without the App Store there is nothing to press but Restore and Back', /can’t be reached/.test(await text(p)) && !await p.$('#card .go')); await btn(p, 'Restore'); await p.waitForTimeout(200); ok('restore without a purchase', /No purchase/.test(await text(p))); await p.evaluate(() => { window.S.restore = 'done' }); await btn(p, 'Restore'); await p.waitForTimeout(400); ok('restore with one ' + (/awake/.test(await text(p)) ? '' : await text(p)), /awake/.test(await text(p))); await p.close()
  const q = await open([390, 844], {none: true, keep: {'unicorn-open': '1'}}); ok('a stored yes alone does not open them', await q.evaluate(() => document.querySelectorAll('.asleep').length === 3)); await q.close()
  const o = await open([390, 844], {owned: true}); ok('an owner sees all six awake', !await o.$('.asleep')); await o.close() },
async () => { for (const [n, s, l] of [['se', [375, 667], 'fr'], ['small', [320, 568], 'de'], ['flat', [844, 390], 'lb'], ['flatse', [667, 375], 'fr'], ['ipad', [820, 1180], 'de'], ['ipadflat', [1180, 820], 'lb'], ['es', [320, 568], 'es'], ['pt', [667, 375], 'pt'], ['tr', [320, 568], 'tr'], ['id', [667, 375], 'id'], ['vi', [320, 568], 'vi']]) {
  const p = await open(s, {lang: l}); await shot(p, n + '-a-menu'); const fits = () => p.evaluate(() => { const r = document.querySelector('#card').getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && [...document.querySelectorAll('#card *')].every(e => e.scrollWidth <= e.clientWidth + 1 || !e.clientWidth) })
  const clash = await p.evaluate(() => { const g = document.querySelector('#grown').getBoundingClientRect(); return [...document.querySelectorAll('#play,#learn,.newMode,#shelf,#language,#level,#tune,#sound')].filter(e => { const r = e.getBoundingClientRect(); return r.width && r.left < g.right && r.right > g.left && r.top < g.bottom && r.bottom + 5 > g.top }).map(e => e.id).join() + (g.bottom > innerHeight ? ' off' : '') }); ok(`${n}: parents' button is clear of the others ${clash}`, !clash)
  await p.click('#maths'); await wait(p); ok(n + ': asleep fits', await fits()); await p.evaluate(() => document.querySelector('#veil').click()); await p.click('#grown'); await wait(p); ok(n + ': sum fits', await fits()); await shot(p, n + '-b-sum'); await solve(p); await wait(p); ok(n + ': price fits', await fits()); await shot(p, n + '-c-price'); await p.close() } }]
await Promise.all([Promise.all(jobs.slice(0, 3).map(j => j())), (async () => { for (const j of jobs.slice(3)) await j() })()])
await browser.close(); server.close(); console.log(bad ? bad + ' FAILED' : 'all good'); process.exit(bad ? 1 : 0)
