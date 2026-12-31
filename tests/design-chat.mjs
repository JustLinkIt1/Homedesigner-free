// The free design chat's limits, against a real SQLite database.
import assert from 'node:assert/strict';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { build } from 'esbuild';

const out = new URL('./.design-chat.tmp.mjs', import.meta.url);
const { outputFiles } = await build({
  stdin: { contents: "export * from './design-chat-limits'; export * from './design-chat'; export { unpackPlan } from '../../../src/lib/planLink'; export { blueprintToSnapshot } from '../../../src/lib/aiPlan';", resolveDir: 'workers/design-sync/src', loader: 'ts' },
  bundle: true, format: 'esm', platform: 'node', write: false, define: { 'import.meta.env': '{"BASE_URL":"/"}', __APP_VERSION__: '"test"' },
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
});
writeFileSync(out, outputFiles[0].text);
const L = await import(out.href).finally(() => rmSync(out, { force: true }));

let passed = 0;
const check = async (name, run) => { await run(); passed += 1; console.log(`ok - ${name}`); };
const fresh = () => {
  const sql = new DatabaseSync(':memory:');
  sql.exec(readFileSync('workers/design-sync/migrations/0021_design_chat.sql', 'utf8'));
  const prepare = (text) => { let args = []; const s = sql.prepare(text); const self = { bind: (...a) => { args = a; return self; }, first: async () => s.get(...args) ?? null, run: async () => s.run(...args) }; return self; };
  return { prepare, sql };
};
const used = (input, output) => ({ input, output, cacheWrite: 0, cacheRead: 0 });
const NOW = Date.UTC(2026, 11, 29, 12);
const spent = (db) => db.sql.prepare('SELECT COALESCE(SUM(cost_usd), 0) AS n FROM design_chat').get().n;

await check('a visitor gets three messages and no fourth', async () => {
  const db = fresh(), me = randomUUID();
  for (const left of [2, 1, 0]) { const b = await L.book(db, me, NOW); assert.equal(b.ok, true); assert.equal(b.left, left); await L.settle(db, b.id, 'ok', 'home', used(5000, 1500)); }
  assert.deepEqual(await L.book(db, me, NOW), { ok: false, reason: 'used_up' });
  assert.deepEqual(await L.book(db, me, NOW + 40 * 86_400_000), { ok: false, reason: 'used_up' });
  assert.equal((await L.book(db, randomUUID(), NOW)).ok, true);
});
await check('a failed message is given back, but not without end', async () => {
  const db = fresh(), me = randomUUID();
  for (let i = 0; i < L.MAX_TRIES; i++) { const b = await L.book(db, me, NOW); assert.equal(b.ok, true); await L.settle(db, b.id, 'failed', null, used(5000, 100)); }
  assert.deepEqual(await L.book(db, me, NOW), { ok: false, reason: 'used_up' });
});
await check('the day never goes over its limit, however many arrive at once', async () => {
  const db = fresh();
  const all = await Promise.all(Array.from({ length: 400 }, () => L.book(db, randomUUID(), NOW)));
  assert.ok(spent(db) <= L.DAILY_BUDGET_USD); assert.ok(all.some((b) => b.reason === 'busy_day'));
  assert.equal((await L.book(db, randomUUID(), NOW + 86_400_000)).ok, true);
});
await check('the real cost replaces the booked one, and a lost message keeps it', async () => {
  const db = fresh(); const a = await L.book(db, randomUUID(), NOW);
  assert.equal(spent(db), L.MAX_COST_USD);
  await L.settle(db, a.id, 'ok', 'home', used(5000, 2000)); assert.ok(Math.abs(spent(db) - 0.03) < 1e-9);
  await L.book(db, randomUUID(), NOW); assert.ok(Math.abs(spent(db) - 0.03 - L.MAX_COST_USD) < 1e-9);
});
await check('only a real browser id counts as a visitor', () => {
  assert.equal(L.isVisitor(randomUUID()), true);
  for (const bad of ['', 'x'.repeat(36), null, 5, `${randomUUID()} `]) assert.equal(L.isVisitor(bad), false);
});

// ---------------------------------------------------------------- the answers
const HOME = { title: 'Cottage', width_m: 9.5, depth_m: 9, entrance: 'r1', interior: { walls: '#f3efe6' }, kitchen: { layout: 'l_shape' },
  floors: [{ layout: { direction: 'column', parts: [
    { size: 3.6, split: { direction: 'row', parts: [{ size: 3.7, room: { id: 'r2', type: 'bedroom', name: 'Bedroom' } }, { size: 2.2, room: { id: 'r3', type: 'bathroom', name: 'Bath' } }, { size: 3.6, room: { id: 'r4', type: 'bedroom', name: 'Bedroom 2' } }] } },
    { size: 1.2, room: { id: 'r5', type: 'hallway', name: 'Hall' } }, { size: 4.2, room: { id: 'r1', type: 'open_living', name: 'Living' } }] } }],
  doors: ['r1', 'r2', 'r3', 'r4'].map((a) => ({ a, b: 'r5', kind: 'door' })) };
/** Claude, answering what it is told to and writing down what it was asked. */
const claude = (...answers) => { const asked = []; return { asked, messages: { create: async (q) => { asked.push(structuredClone(q)); const a = answers.shift(); if (a instanceof Error) throw a;
  return { usage: { input_tokens: 1000, output_tokens: 800, cache_creation_input_tokens: 5000, cache_read_input_tokens: 0 }, ...a }; } } }; };
const tool = (name, input) => ({ stop_reason: 'tool_use', content: [{ type: 'thinking', thinking: '', signature: 's' }, { type: 'tool_use', id: 't1', name, input }] });
const send = (db, client, extra = {}) => L.answerDesignChat({ visitor: randomUUID(), message: 'A two-bedroom cottage', language: 'en', ...extra }, db, 'none', NOW, client);
const rows = (db) => db.sql.prepare('SELECT outcome, kind, cost_usd FROM design_chat').all().map((r) => ({ ...r }));

await check('a wish becomes a furnished home the page can open', async () => {
  const db = fresh(); const { body } = await send(db, claude(tool('design_home', { ...HOME, reply: 'Here is your cottage.' })));
  assert.equal(body.kind, 'home'); assert.equal(body.reply, 'Here is your cottage.'); assert.equal(body.left, 2); assert.equal(body.design.args.reply, undefined);
  const plan = await L.unpackPlan(body.plan); const types = L.blueprintToSnapshot(plan, { allowPro: false }).floorGeom; assert.ok(plan && types);
  assert.deepEqual(rows(db).map((r) => [r.outcome, r.kind]), [['ok', 'home']]); assert.ok(Math.abs(spent(db) - (0.002 + 0.0125 + 0.008)) < 1e-9);
});
await check('a plan that cannot be drawn goes back once, with its thinking unchanged', async () => {
  const db = fresh(); const wrong = tool('design_home', { ...HOME, width_m: 90, reply: 'x' }); const c = claude(wrong, tool('design_home', { ...HOME, reply: 'Fixed.' }));
  const { body } = await send(db, c); assert.equal(body.reply, 'Fixed.'); assert.equal(c.asked.length, 2);
  assert.deepEqual(c.asked[1].messages[1].content, wrong.content); assert.equal(c.asked[1].messages[2].content[0].is_error, true);
  const twice = claude(wrong, wrong, wrong); const r = await send(db, twice); assert.equal(r.body.error, 'failed'); assert.equal(twice.asked.length, 2);
});
await check('an answer that was cut off is asked for once more, simpler; the reason of a failure is kept', async () => {
  const cut = { stop_reason: 'max_tokens', content: [{ type: 'tool_use', id: 't0', name: 'design_home', input: {} }] };
  const c = claude(cut, tool('design_home', { ...HOME, reply: 'A simpler one.' })); const { body } = await send(fresh(), c);
  assert.equal(body.reply, 'A simpler one.'); assert.equal(c.asked[1].messages.length, 1); assert.ok(c.asked[1].messages[0].content.includes('A two-bedroom cottage') && c.asked[1].messages[0].content.includes('cut off'));
  const db = fresh(); const twice = await send(db, claude(cut, cut)); assert.deepEqual(twice.body, { error: 'failed', left: 3 }); assert.deepEqual(rows(db).map((r) => [r.outcome, r.kind]), [['failed', 'max_tokens']]);
});
await check('a kitchen by itself', async () => {
  const { body } = await send(fresh(), claude(tool('design_kitchen', { title: 'K', width_m: 4, depth_m: 3.4, doors: [{ side: 'bottom' }], windows: [{ side: 'top' }], kitchen: { layout: 'u_shape', fronts: '#1f3a5f' }, reply: 'Navy it is.' })));
  assert.equal(body.kind, 'kitchen'); assert.ok(await L.unpackPlan(body.plan));
});
await check('moving furniture needs a design on screen, and only known operations pass', async () => {
  const ops = ['place_furniture item="sofa 1" x=300 y=240 rotation=180', 'format_disk now'];
  const on = await send(fresh(), claude(tool('change_furniture', { ops, reply: 'Moved.' })), { storey: 'sofa 1 at 100,100', capabilities: 'sofa*' });
  assert.equal(on.body.kind, 'change'); assert.equal(on.body.ops.length, 1);
  const c = claude(tool('change_furniture', { ops, reply: 'Moved.' }), { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Draw a home first.' }] });
  const off = await send(fresh(), c); assert.equal(off.body.kind, 'answer'); assert.equal(c.asked[0].tools.some((t) => t.name === 'change_furniture'), false);
});
await check('a lost answer costs the visitor nothing, and the budget the full amount', async () => {
  const db = fresh(); const { body } = await send(db, claude(new Error('timeout'))); assert.deepEqual(body, { error: 'failed', left: 3 }); assert.equal(spent(db), L.MAX_COST_USD);
  const later = fresh(); await send(later, claude(tool('design_home', { ...HOME, width_m: 90 }), new Error('timeout'))); assert.equal(spent(later), L.MAX_COST_USD);
  const no = await send(fresh(), claude({ stop_reason: 'refusal', content: [] })); assert.equal(no.body.error, 'failed');
});
await check('nonsense never reaches Claude', async () => {
  const c = claude(); for (const bad of [null, 'x', { message: '' }, { visitor: 'me', message: 'hello' }, { visitor: randomUUID(), message: 'x'.repeat(501) }]) assert.equal((await L.answerDesignChat(bad, fresh(), 'none', NOW, c)).status, 400);
  assert.equal(c.asked.length, 0);
});
await check('the longest request fits the input that is budgeted', () => {
  // Three characters a token is on the safe side for this mix of words and JSON.
  const input = L.readInput({ message: 'm'.repeat(500), turns: Array(20).fill({ who: 'you', text: 't'.repeat(5000) }), design: { tool: 'design_home', args: { a: 'x'.repeat(13900) } }, storey: 's'.repeat(7000), capabilities: 'c'.repeat(4800) });
  const c = claude({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'ok' }] });
  return L.designChat(c, input, used(0, 0)).then(() => { const n = JSON.stringify([c.asked[0].system, c.asked[0].tools, c.asked[0].messages]).length; console.log(`   longest request: ${n} characters`); assert.ok(n / 3 <= L.MAX_INPUT_TOKENS, String(n)); });
});
await check('the server is built with the values the drawing code asks for', () => {
  const config = readFileSync('workers/design-sync/wrangler.jsonc', 'utf8');
  for (const name of ['BASE_URL', 'VITE_CLOUD_SYNC_URL']) assert.ok(config.includes(`"import.meta.env.${name}"`), name);
});

console.log(`${passed} passed`);
