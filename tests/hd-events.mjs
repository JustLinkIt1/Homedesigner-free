// POST /v1/events handler against the real migration in SQLite.
//
//   node tests/hd-events.mjs
import assert from 'node:assert/strict';
import { removeAtExit } from './temp-dir.mjs';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import ts from 'typescript';

const dir = mkdtempSync(join(process.cwd(), 'workers/design-sync/.hd-events-'));
removeAtExit(dir);
let checks = 0;
const check = (value, label) => { assert.ok(value, label); checks++; };
try {
  const src = readFileSync('workers/design-sync/src/hd-events.ts', 'utf8');
  writeFileSync(join(dir, 'hd-events.mjs'), ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } }).outputText);
  const { recordHdEvents, purgeOldHdEvents, HD_EVENT_NAMES, HD_EVENT_DETAILS } = await import(pathToFileURL(join(dir, 'hd-events.mjs')).href);
  const sql = new DatabaseSync(':memory:');
  sql.exec(readFileSync('workers/design-sync/migrations/0010_hd_events.sql', 'utf8'));
  sql.exec(readFileSync('workers/design-sync/migrations/0014_event_refusals.sql', 'utf8'));
  sql.exec(readFileSync('workers/design-sync/migrations/0018_hd_events_landing_path.sql', 'utf8'));
  const db = {
    prepare(query) {
      const stmt = sql.prepare(query);
      const bound = (args) => ({
        first: async () => stmt.get(...args) ?? null,
        run: async () => ({ meta: { changes: stmt.run(...args).changes } }),
        _run: () => stmt.run(...args),
      });
      return { bind: (...args) => bound(args), ...bound([]) };
    },
    async batch(statements) { sql.exec('BEGIN'); try { statements.forEach((s) => s._run()); sql.exec('COMMIT'); } catch (e) { sql.exec('ROLLBACK'); throw e; } return []; },
  };
  const count = () => sql.prepare('SELECT COUNT(*) AS n FROM hd_events').get().n;
  const post = (body, now) => recordHdEvents(new Request('https://x/v1/events', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }), db, now);
  const install = '3f2b8c1e-5a47-4d9b-8e21-0c6f7a9d1b34';
  const good = { install, app_version: '1.23.0', source: 'google-play:spring_sale', events: [{ event: 'app_first_open' }, { event: 'template_chosen', detail: 'studio-flat' }, { event: 'pro_wall_shown', detail: 'projects:new' }] };
  const T = Date.UTC(2026, 10, 22, 12);

  let r = await post(good, T);
  check(r.status === 202 && count() === 3, 'valid batch is stored');
  const row = sql.prepare("SELECT * FROM hd_events WHERE event = 'template_chosen'").get();
  check(row.detail === 'studio-flat' && row.app_version === '1.23.0' && row.source === 'google-play:spring_sale' && row.day === Math.floor(T / 86400000) && row.created_at === T, 'row carries detail, version, source, UTC day');
  check(Object.keys(row).join() === 'id,install,event,detail,app_version,source,day,created_at,landing_path', 'no other columns (no IP / user agent)');
  check(row.landing_path === null && sql.prepare("SELECT landing_path FROM hd_events WHERE event = 'app_first_open'").get().landing_path === null, 'no landing_path sent: NULL (older apps)');

  const bad = async (body, label) => { const before = count(); const res = await post(body, T); check(res.status === 400 && count() === before, label); };
  await bad({ ...good, install: 'not-a-uuid' }, 'non-uuid install rejected');
  await bad({ ...good, install: '3f2b8c1e-5a47-1d9b-8e21-0c6f7a9d1b34' }, 'non-v4 uuid rejected');
  await bad({ ...good, events: [{ event: 'screen_view' }] }, 'unknown event name rejected');
  await bad({ ...good, events: [{ event: 'editor_opened' }, { event: 'nope' }] }, 'one bad event rejects the whole request');
  await bad({ ...good, events: [{ event: 'import_result', detail: 'has space' }] }, 'detail with space rejected');
  await bad({ ...good, events: [{ event: 'import_result', detail: 'a@b.com' }] }, 'detail with @ rejected');
  await bad({ ...good, events: [{ event: 'import_result', detail: 'x'.repeat(65) }] }, 'detail over 64 rejected');
  await bad({ ...good, app_version: '1'.repeat(25) }, 'app_version over 24 rejected');
  await bad({ ...good, source: 'a'.repeat(65) }, 'source over 64 rejected');
  await bad({ ...good, events: [] }, 'empty events rejected');
  await bad({ ...good, events: Array.from({ length: 21 }, () => ({ event: 'editor_opened' })) }, 'more than 20 events rejected');
  await bad('{not json', 'malformed JSON rejected');
  await bad([1, 2], 'array body rejected');

  // Daily cap: 60 per install per UTC day; 3 already stored.
  const batch = (n) => ({ ...good, events: Array.from({ length: n }, () => ({ event: 'editor_opened' })) });
  for (let i = 0; i < 2; i++) check((await post(batch(19), T)).status === 202, 'fills toward cap');
  check(count() === 41, '41 stored');
  r = await post(batch(19), T);
  check(r.status === 202 && count() === 60, 'exactly 60 in a day is allowed');
  const before = count();
  r = await post(batch(1), T);
  check(r.status === 429 && count() === before, 'over the daily cap is 429 and stores nothing');
  // A very active user's Buy tap still counts past the 60 (30 Dec 2026): payment steps only, to 120 in all.
  {
    const caps = () => sql.prepare("SELECT COALESCE(SUM(n), 0) AS n FROM hd_event_refusals WHERE reason = 'cap'").get().n;
    const pay = [['pro_wall_action', 'buy_tap:direct'], ['pro_wall_action', 'buy_ready:loading'], ['pro_wall_action', 'billing_error:12:query:t3'], ['pro_wall_action', 'buy_wait:shown'], ['pro_wall_action', 'sheet:direct'],
      ['pro_wall_action', 'open_play_store'], ['pro_buy_tap', 'direct'], ['pro_checkout', 'paid'], ['pro_shown_after_purchase', 'ios:s0-2'], ['ai_points', 'pack_tap:plan']].map(([event, detail]) => ({ event, detail }));
    const capsWere = caps();
    r = await post({ ...good, events: pay }, T);
    check(r.status === 202 && r.body.stored === pay.length && count() === before + pay.length && caps() === capsWere, 'past the 60 every payment step is stored');
    r = await post({ ...good, events: [{ event: 'editor_opened' }, pay[0], { event: 'pro_wall_shown', detail: 'direct' }] }, T);
    check(r.status === 202 && r.body.stored === 1 && count() === before + pay.length + 1 && caps() === capsWere + 1, 'in a mixed batch only the payment step is stored, and the drop is counted');
    for (const detail of ['later:direct', 'close:direct', 'delete_shown:projects:new']) {
      check((await post({ ...good, events: [{ event: 'pro_wall_action', detail }] }, T)).status === 429, `past the 60 ${detail} is no payment step`);
    }
    for (let i = 0; i < 49; i++) await post({ ...good, events: [pay[0]] }, T);
    check(count() === before + 60, 'payment steps go up to 120 in a day');
    check((await post({ ...good, events: [pay[0]] }, T)).status === 429 && count() === before + 60, 'and no further');
  }
  check((await post({ ...good, install: '9a1d4e60-7b3c-4f58-a2d6-1e8b5c07f923' }, T)).status === 202, 'another install is unaffected');
  check((await post(good, T + 86400000)).status === 202, 'cap resets on the next UTC day');
  // 13-month retention: rows older than today - 396 days go, the boundary day stays.
  const day = Math.floor(T / 86400000);
  const ins = sql.prepare("INSERT INTO hd_events (install, event, day, created_at) VALUES (?, 'editor_opened', ?, 0)");
  ins.run(install, day - 397); ins.run(install, day - 396); ins.run(install, day - 395);
  const total = count();
  const removed = await purgeOldHdEvents(db, T);
  check(removed >= 1 && count() === total - removed, 'purge reports what it deleted');
  check(sql.prepare('SELECT COUNT(*) AS n FROM hd_events WHERE day < ?').get(day - 396).n === 0, 'nothing older than 396 days remains');
  check(sql.prepare('SELECT COUNT(*) AS n FROM hd_events WHERE day = ?').get(day - 396).n === 1, 'the 396-day boundary row is kept');
  check(sql.prepare('SELECT COUNT(*) AS n FROM hd_events WHERE day = ?').get(day).n > 0, 'recent rows are kept');
  check((await post({ ...good, events: [{ event: 'pro_wall_shown', detail: 'pdfExport:ifc' }] }, T + 5 * 86400000)).status === 202, 'pro_wall_shown detail pdfExport:ifc is accepted');
  for (const kind of ['png', 'pdf', 'dxf', 'ifc']) {
    const n = count();
    check((await post({ ...good, install: '5c0e7d2a-91b4-4f6e-b3a8-2d7e4f1a6c90', events: [{ event: 'export', detail: kind }] }, T)).status === 202 && count() === n + 1, `export event with detail ${kind} is stored`);
  }
  // How many changes were made to a first import (web, 26 Dec 2026).
  for (const detail of ['own:0', 'own:1', 'own:10', 'own:50', 'sample:0', 'sample:1', 'sample:10', 'sample:50']) {
    const n = count();
    check((await post({ ...good, install: '1b7c4d90-3e52-4a68-9f01-6d2e8a5c7b34', events: [{ event: 'import_edits', detail }] }, T)).status === 202 && count() === n + 1, `import_edits ${detail} is stored`);
  }
  for (const detail of ['own:2', 'own', 'own:100', 'sample:', 'plan:1', 'own:10:kitchen']) {
    await bad({ ...good, events: [{ event: 'import_edits', detail }] }, `import_edits ${detail} is refused`);
  }
  await bad({ ...good, events: [{ event: 'import_edits' }] }, 'import_edits without a detail is refused');
  // How far an import got in the Android app (1.23.18).
  {
    const steps = [...HD_EVENT_DETAILS.import_step];
    const n = count();
    for (let i = 0; i < steps.length; i += 12) await post({ ...good, install: '2c8d5ea1-4f63-4b79-8a12-7e3f9b6d8c45', events: steps.slice(i, i + 12).map((detail) => ({ event: 'import_step', detail })) }, T);
    check(steps.length === 35 && count() === n + 35, 'import_step: all 35 fixed details are stored');
  }
  for (const detail of ['fail', 'fail:Invalid', 'file:plan.pdf', 'file', 'left:', 'open:1']) {
    await bad({ ...good, events: [{ event: 'import_step', detail }] }, `import_step ${detail} is refused`);
  }
  await bad({ ...good, events: [{ event: 'import_step' }] }, 'import_step without a detail is refused');
  // E1: the Pro checkout funnel. Nine names (photo since 1.22.52), and pro_checkout's detail is one of five stages.
  check(HD_EVENT_NAMES.size === 23 && HD_EVENT_NAMES.has('design_tool') && HD_EVENT_NAMES.has('import_step') && HD_EVENT_NAMES.has('design_chat') && HD_EVENT_NAMES.has('session_time') && HD_EVENT_NAMES.has('import_edits') && HD_EVENT_NAMES.has('view_exploded') && HD_EVENT_NAMES.has('pro_checkout') && HD_EVENT_NAMES.has('export') && HD_EVENT_NAMES.has('home') && HD_EVENT_NAMES.has('pro_buy_tap') && HD_EVENT_NAMES.has('pro_shown_after_purchase'), 'twenty event names (session_time since 27 Dec 2026, import_edits since 26 Dec 2026, pro_buy_tap and pro_shown_after_purchase since 12314, view_exploded since the exploded view), pro_checkout among them');
  check(HD_EVENT_DETAILS.view_exploded.size === 5 && ['floors:1', 'floors:2', 'floors:3', 'floors:4', 'floors:5plus'].every((d) => HD_EVENT_DETAILS.view_exploded.has(d)), 'view_exploded allows exactly floors:1..4 and floors:5plus');
  // HD 12314: pro_buy_tap, the web Buy / Continue tap, carries only the wall (lowercase) or other.
  {
    const walls = ['projects:new', 'projects:import', 'projects:sample', 'projects:duplicate', 'multifloor:add', 'multifloor:clone', 'multifloor:aiplan',
      'pdfexport:pdf', 'pdfexport:dxf', 'pdfexport:ifc', 'catalog:item', 'catalog:opening', 'catalog:appliance', 'catalog:uppers', 'catalog:corner', 'catalog:style',
      'cleanexport:saved', 'cleanexport:render', 'aiplans:short', '3d_exit', 'feed', 'keepplan:edits', 'keepplan:shown', 'keepplan:bar', 'keepplan:locked', 'multifloor', 'pdfexport', 'catalog', 'projects', 'airender', 'cleanexport', 'voicetour', 'aiplans',
      'direct', 'other'];
    check([...HD_EVENT_DETAILS.pro_buy_tap].sort().join() === [...walls].sort().join(), 'pro_buy_tap allows exactly the 35 wall slugs');
    const n = count();
    check((await post({ ...good, install: '6b3d8f20-1c4e-4a57-9d2b-8e0f3a6c5d19', events: walls.slice(0, 20).map((detail) => ({ event: 'pro_buy_tap', detail })) }, T)).status === 202 && count() === n + 20, 'pro_buy_tap wall details are stored');
    for (const detail of ['lifetime', 'yearly', 'projects:new:lifetime', 'buy_tap:projects:new', '14.99', 'Projects:New x']) {
      await bad({ ...good, events: [{ event: 'pro_buy_tap', detail }] }, `pro_buy_tap ${detail} is rejected`);
    }
    await bad({ ...good, events: [{ event: 'pro_buy_tap' }] }, 'pro_buy_tap without a detail is rejected');
  }
  // HD 12314: pro_shown_after_purchase carries only <platform>:<bucket> (or never).
  {
    const shown = ['android', 'web', 'ios'].flatMap((p) => ['s0-2', 's3-5', 's6-10', 's11-30', 's31-120', 's120plus', 'never'].map((b) => `${p}:${b}`));
    check(shown.length === 21 && [...HD_EVENT_DETAILS.pro_shown_after_purchase].sort().join() === [...shown].sort().join(), 'pro_shown_after_purchase allows exactly the 21 platform:bucket details');
    const n = count();
    check((await post({ ...good, install: '8d4e9a31-2b5f-4c68-ae3c-9f1a4b7d6e20', events: shown.slice(0, 14).map((detail) => ({ event: 'pro_shown_after_purchase', detail })) }, T)).status === 202
      && (await post({ ...good, install: '9e5fab42-3c60-4d79-bf4d-a02b5c8e7f31', events: shown.slice(14).map((detail) => ({ event: 'pro_shown_after_purchase', detail })) }, T)).status === 202
      && count() === n + 21, 'pro_shown_after_purchase details are stored');
    for (const detail of ['android:7', 'android:7s', '7', 'android', 'android:s0-2:lifetime', 'web:s0-2:gpa.1234', 'mac:s0-2', 'android:s120', 'Android:S0-2 x', 'android:never:lifetime']) {
      await bad({ ...good, events: [{ event: 'pro_shown_after_purchase', detail }] }, `pro_shown_after_purchase ${detail} is rejected`);
    }
    await bad({ ...good, events: [{ event: 'pro_shown_after_purchase' }] }, 'pro_shown_after_purchase without a detail is rejected');
  }
  // 1.22.79: sun, the 3D "Time of day" slider was moved. Detail 'moved' and nothing else.
  {
    const sunInstall = '2f7c9e1b-5a3d-4b86-9e02-c4d8a1f6b3e5';
    check(HD_EVENT_NAMES.has('sun') && HD_EVENT_DETAILS.sun.size === 1 && HD_EVENT_DETAILS.sun.has('moved'), 'sun allows exactly the detail moved');
    const n = count();
    check((await post({ ...good, install: sunInstall, events: [{ event: 'sun', detail: 'moved' }] }, T)).status === 202 && count() === n + 1, 'sun moved is stored');
    for (const detail of ['12', '12.5', '06:30', 'MOVED', 'moved:12', 'night', 'dragged']) {
      const m = count();
      check((await post({ ...good, install: sunInstall, events: [{ event: 'sun', detail }] }, T)).status !== 202 && count() === m, `sun ${detail} is refused`);
    }
    check((await post({ ...good, install: sunInstall, events: [{ event: 'sun' }] }, T)).status !== 202, 'sun without a detail is refused');
  }
  // Exploded view: view_exploded with the storey count, floors:1..4 and floors:5plus.
  {
    const exInstall = '7d1e4a2c-9b3f-4c58-8a61-e2f0b5c7d904';
    const fixed = ['floors:1', 'floors:2', 'floors:3', 'floors:4', 'floors:5plus'];
    check(HD_EVENT_DETAILS.view_exploded.size === 5 && fixed.every((d) => HD_EVENT_DETAILS.view_exploded.has(d)), 'view_exploded allows exactly floors:1..4 and floors:5plus');
    const n = count();
    check((await post({ ...good, install: exInstall, events: [{ event: 'view_exploded', detail: 'floors:2' }] }, T)).status === 202 && count() === n + 1, 'view_exploded floors:2 is stored');
    for (const detail of ['floors:0', 'floors:6', 'floors:5-', '2', 'on']) {
      const m = count();
      check((await post({ ...good, install: exInstall, events: [{ event: 'view_exploded', detail }] }, T)).status !== 202 && count() === m, `view_exploded ${detail} is refused`);
    }
    check((await post({ ...good, install: exInstall, events: [{ event: 'view_exploded' }] }, T)).status !== 202, 'view_exploded without a detail is refused');
  }
  // 1.22.73: ai_points, its detail <short|packs_open|pack_tap>:<dialog> and nothing else.
  {
    const aiInstall = '6b1e3d9a-4c27-4f85-a0d3-7e9c2b5f1a48';
    const details = [];
    for (const kind of ['short', 'packs_open', 'pack_tap', 'pack_sheet']) for (const src of ['plan', 'chat', 'design', 'render', 'account']) details.push(`${kind}:${src}`);
    check(HD_EVENT_DETAILS.ai_points.size === 20 && details.every((d) => HD_EVENT_DETAILS.ai_points.has(d)), 'ai_points allows exactly the twenty details (pack_sheet: 1.22.85)');
    for (const detail of details) {
      const n = count();
      check((await post({ ...good, install: aiInstall, events: [{ event: 'ai_points', detail }] }, T)).status === 202 && count() === n + 1, `ai_points ${detail} is stored`);
    }
    for (const detail of ['pack_tap', 'pack_tap:shop', 'short:plan:500', 'pack_tap:plan:p500', 'PACK_TAP:PLAN', 'buy:plan', 'packs_open:account.4-99', 'balance:120',
      'pack_sheet', 'pack_sheet:shop', 'pack_sheet:plan:p500', 'pack_cancel:plan', 'pack_paid:plan', 'pack_pending:plan', 'pack_bought:plan']) {
      const n = count();
      check((await post({ ...good, install: aiInstall, events: [{ event: 'ai_points', detail }] }, T)).status !== 202 && count() === n, `ai_points ${detail} is refused`);
    }
    check((await post({ ...good, install: aiInstall, events: [{ event: 'ai_points' }] }, T)).status !== 202, 'ai_points without a detail is refused');
  }
  for (const where of ['toast', 'card']) {
    const n = count();
    check((await post({ ...good, install: '3e8b1f0a-6c24-4d79-a5b1-8f2c0d9e4a37', events: [{ event: 'ai_chat_opened', detail: where }] }, T)).status === 202 && count() === n + 1, `ai_chat_opened from ${where} is stored`);
  }
  check((await post({ ...good, install: '3e8b1f0a-6c24-4d79-a5b1-8f2c0d9e4a37', events: [{ event: 'ai_chat_opened', detail: 'hello' }] }, T)).status !== 202, 'ai_chat_opened with any other detail is refused');
  check((await post({ ...good, install: '3e8b1f0a-6c24-4d79-a5b1-8f2c0d9e4a37', events: [{ event: 'ai_chat_opened' }] }, T)).status !== 202, 'ai_chat_opened without a detail is refused');
  for (const stage of ['signin_click', 'signin_ok', 'checkout_open', 'paid', 'cancel', 'signin_turned_back', 'signin_google_error', 'signin_not_valid',
    // Pay first, sign in after (web, 27 Dec 2026).
    'keep_click', 'link_ok', 'link_other', 'link_fail', 'double_pro',
    // The web card form (28 Dec 2026).
    'form_ready', 'form_not_loaded']) {
    const n = count();
    check((await post({ ...good, install: '9a1d4c7e-2b63-4e08-9f5a-6c3b8d0e7f12', events: [{ event: 'pro_checkout', detail: stage }] }, T)).status === 202 && count() === n + 1, `pro_checkout stage ${stage} is stored`);
  }
  await bad({ ...good, events: [{ event: 'pro_checkout', detail: 'a b' }] }, 'pro_checkout detail with a space is rejected');
  await bad({ ...good, events: [{ event: 'pro_checkoutx', detail: 'paid' }] }, 'a near-miss event name is rejected');
  // Row 18c: the photo event, its detail one of eight stages.
  check(HD_EVENT_NAMES.has('photo'), 'photo is an accepted event name');
  for (const stage of ['trace_start', 'trace_first_sample', 'trace_timer_fallback', 'trace_unsupported', 'trace_lost', 'raster_start', 'trace_saved', 'raster_saved']) {
    const n = count();
    check((await post({ ...good, install: '3e8b1f60-7c2d-4a95-8b14-0f6d2c9e5a37', events: [{ event: 'photo', detail: stage }] }, T)).status === 202 && count() === n + 1, `photo stage ${stage} is stored`);
  }
  {
    const n = count();
    check((await post({ ...good, install: '3e8b1f60-7c2d-4a95-8b14-0f6d2c9e5a37', events: [{ event: 'export', detail: 'png' }, { event: 'photo', detail: 'trace_saved' }] }, T)).status === 202 && count() === n + 2, 'a batch mixing photo with an older event is stored whole');
  }
  await bad({ ...good, events: [{ event: 'photos', detail: 'trace_start' }] }, 'a near-miss photo name is rejected');
  // Email opt-in (1.22.54): the detail is one of six fixed values, never an email or account id.
  check(HD_EVENT_NAMES.has('email_optin'), 'email_optin is an accepted event name');
  for (const detail of ['shown:signin', 'shown:settings', 'yes:signin', 'no:signin', 'yes:settings', 'no:settings']) {
    const n = count();
    check((await post({ ...good, install: '7d2e9a41-3c5b-4f80-9e16-2a4b6c8d0e13', events: [{ event: 'email_optin', detail }] }, T)).status === 202 && count() === n + 1, `email_optin detail ${detail} is stored`);
  }
  await bad({ ...good, events: [{ event: 'email_optin' }] }, 'email_optin without a detail is rejected');
  await bad({ ...good, events: [{ event: 'email_optin', detail: 'yes:popup' }] }, 'email_optin with an unknown detail is rejected');
  await bad({ ...good, events: [{ event: 'email_optin', detail: '1234567890123' }] }, 'email_optin carrying an account-id-like detail is rejected');
  await bad({ ...good, events: [{ event: 'email_optin', detail: 'yes:signin.user.example.com' }] }, 'email_optin carrying an email-like detail is rejected');
  await bad({ ...good, events: [{ event: 'export', detail: 'png' }, { event: 'email_optin', detail: 'maybe' }] }, 'one bad email_optin detail rejects the whole batch');
  // Android Pro wall (1.22.58): buy_tap or a Play billing response code / fixed slug, never purchase data.
  check(HD_EVENT_NAMES.has('pro_wall_action'), 'pro_wall_action is an accepted event name');
  const wallFrom = ['projects:new', 'projects:import', 'projects:sample', 'projects:duplicate', 'multiFloor:add', 'multiFloor:clone', 'multiFloor:aiPlan',
    'pdfExport:pdf', 'pdfExport:dxf', 'pdfExport:ifc', 'catalog:item', 'catalog:opening', 'catalog:appliance', 'catalog:uppers', 'catalog:corner', 'catalog:style',
    'cleanExport:saved', 'cleanExport:render', 'aiPlans:short', '3d_exit', 'feed', 'keepPlan:edits', 'keepPlan:shown', 'keepPlan:bar', 'keepPlan:locked', 'multiFloor', 'pdfExport', 'catalog', 'projects', 'aiRender', 'cleanExport', 'voiceTour', 'aiPlans',
    'direct'];
  const wallDetails = [
    'buy_tap', // old apps (before part 58)
    ...wallFrom.map((f) => `buy_tap:${f.toLowerCase()}`), 'buy_tap:other',
    'replace:projects:new', 'replace:projects:import',
    'delete_shown:projects:new', 'delete_shown:projects:import', 'delete_tap:projects:new', 'delete_tap:projects:import', 'delete_confirm:projects:new', 'delete_confirm:projects:import',
    ...[-3, -2, -1, 0, 2, 3, 4, 5, 6, 7, 8, 12].map((n) => `billing_error:${n}`),
    ...['in_progress', 'no_product', 'no_offer', 'no_purchase', 'timeout', 'store_timeout', 'other'].map((s) => `billing_error:${s}`),
    ...['projects:new', 'projects:import', 'projects:sample', 'projects:duplicate', 'multiFloor:add', 'multiFloor:clone', 'multiFloor:aiPlan',
      'pdfExport:pdf', 'pdfExport:dxf', 'pdfExport:ifc', 'catalog:item', 'catalog:opening', 'catalog:appliance', 'catalog:uppers', 'catalog:corner', 'catalog:style',
      'cleanExport:saved', 'cleanExport:render', 'aiPlans:short', '3d_exit', 'feed', 'keepPlan:edits', 'keepPlan:shown', 'keepPlan:bar', 'keepPlan:locked', 'multiFloor', 'pdfExport', 'catalog', 'projects', 'aiRender', 'cleanExport', 'voiceTour', 'aiPlans',
      'direct'].map((f) => `later:${f.toLowerCase()}`),
    'later:other',
    // EXEC cycle 701: the wall closed without a choice, by wall.
    ...wallFrom.map((f) => `close:${f.toLowerCase()}`), 'close:other',
    // 1.22.85: the buy tap reached the Play sheet, by wall; never the outcome.
    ...wallFrom.map((f) => `sheet:${f.toLowerCase()}`), 'sheet:other',
    // 1.22.86: code 3 (BILLING_UNAVAILABLE) with a fixed reason picked on the phone (blocked, api_v3: 1.22.95).
    ...['blocked', 'api_v3', 'store_old', 'signed_out', 'country', 'no_service', 'busy', 'empty', 'other'].map((r) => `billing_error:3:${r}`),
    // 1.23.11: a network-type failure with its step.
    ...['12', '-1', '2', '-3', 'store_timeout'].flatMap((c) => ['connect', 'query', 'launch'].map((s) => `billing_error:${c}:${s}`)),
  ];
  // 1.23.13: the buy tap's own retry. Final failure with step and try count,
  // any other final failure after a repeat with its count, and the rescues.
  const retryKeys = ['12', '-1', '2', '-3', 'store_timeout', '3:empty'];
  const plainErrors = wallDetails.filter((d) => /^billing_error:[^:]+(:(blocked|api_v3|store_old|signed_out|country|no_service|busy|empty|other))?$/.test(d));
  const retryDetails = [
    ...retryKeys.flatMap((k) => ['connect', 'query', 'launch'].flatMap((s) => [1, 2, 3].map((n) => `billing_error:${k}:${s}:t${n}`))),
    ...plainErrors.flatMap((d) => [`${d}:t2`, `${d}:t3`]),
    ...retryKeys.flatMap((k) => ['connect', 'query', 'launch'].flatMap((s) => [2, 3].map((n) => `billing_retry_ok:${k}:${s}:t${n}`))),
  ];
  check(plainErrors.length === 28, 'retry 1.23.13: 28 plain billing_error details can carry :t2/:t3');
  check(retryDetails.length === 146, 'retry 1.23.13: 146 new details (54 final failures with step, 56 counted plain, 36 rescues)');
  check(['billing_error:-1:query:t3', 'billing_error:12:connect:t2', 'billing_error:3:empty:query:t3', 'billing_error:store_timeout:query:t1',
    'billing_error:4:t2', 'billing_error:timeout:t3', 'billing_retry_ok:-1:query:t2', 'billing_retry_ok:3:empty:connect:t3', 'billing_retry_ok:store_timeout:query:t2']
    .every((d) => HD_EVENT_DETAILS.pro_wall_action.has(d)), 'retry 1.23.13: the worker accepts the documented examples');
  check(retryDetails.every((d) => d.length <= 64 && /^[a-z0-9][a-z0-9:_.-]*$/.test(d)), 'retry 1.23.13: every new detail is lowercase and within 64 characters');
  wallDetails.push(...retryDetails, 'open_play_store', 'buy_ready:cached', 'buy_ready:loading', 'buy_ready:none', 'buy_wait:shown', 'buy_wait:tick', 'buy_wait:untick', 'buy_wait:open', 'buy_wait:offer', 'buy_wait:offer_tap'); // 1.23.15, 1.23.17
  check(wallDetails.filter((d) => d.startsWith('sheet:')).length === 35, 'sheet:<wall> mirrors the 35 buy_tap walls');
  check([...HD_EVENT_DETAILS.pro_wall_action].sort().join() === [...wallDetails].sort().join(), 'pro_wall_action allows exactly the 344 details (feed wall since 1.22.95, blocked/api_v3 since 1.22.95, delete choice since 1.23.10, close since cycle 701, network stage since 1.23.11, try count and rescues since 1.23.13)');
  check([...HD_EVENT_DETAILS.pro_wall_action, ...HD_EVENT_DETAILS.ai_points].every((d) => !/cancel|paid|success|pending|bought|purchased|refund|price|pro_lifetime|monthly|yearly/.test(d)),
    'no pro_wall_action or ai_points detail names a cancel, a purchase result, a plan or a price');
  {
    // 338 details are more than one install may send in a day (60): use six.
    const wallInstalls = ['5c1e7b92-4d3a-4f61-a8b0-9e2d6c4f1a73', '7a2f4c10-9b6e-4e2d-b1c3-2f8e5d9a6b04', '3e9d1a47-2b8c-4f06-9a5e-c1d7f2b8e630',
      '6b0d2e81-3c4a-4b7f-8e19-a2c5d7f0b341', '9f3a6c25-7d1e-4a08-b4c6-e5f1a8d2c970', '2d7e9b14-5a6c-4f3b-9c82-d0a4e7f1b658'];
    const n = count();
    for (let i = 0; i < wallDetails.length; i += 20) {
      check((await post({ ...good, install: wallInstalls[Math.floor(i / 60)], events: wallDetails.slice(i, i + 20).map((detail) => ({ event: 'pro_wall_action', detail })) }, T)).status === 202, `pro_wall_action details ${i}+ are stored`);
    }
    check(count() === n + wallDetails.length, 'every pro_wall_action detail is stored');
    check(sql.prepare("SELECT COUNT(*) AS n FROM hd_events WHERE event = 'pro_wall_action' AND detail = 'billing_error:-1'").get().n === 1, 'a negative Play code passes the DETAIL check');
  }
  await bad({ ...good, events: [{ event: 'pro_wall_action' }] }, 'pro_wall_action without a detail is rejected');
  await bad({ ...good, events: [{ event: 'pro_wall_action', detail: 'billing_error:1' }] }, 'pro_wall_action never accepts a cancel (Play code 1)');
  await bad({ ...good, events: [{ event: 'pro_wall_action', detail: 'billing_error:9' }] }, 'pro_wall_action with an undefined Play code is rejected');
  await bad({ ...good, events: [{ event: 'pro_wall_action', detail: 'billing_error:12:purchase' }] }, 'pro_wall_action has no stage for a failure from the open sheet');
  await bad({ ...good, events: [{ event: 'pro_wall_action', detail: 'billing_error:4:query' }] }, 'pro_wall_action has a stage only for the network-type codes');
  for (const detail of ['billing_error:-1:query:t4', 'billing_error:-1:query:t0', 'billing_error:-1:purchase:t2', 'billing_error:4:query:t2',
    'billing_error:3:blocked:query:t2', 'billing_error:4:t1', 'billing_error:1:t2', 'billing_retry_ok:-1:query:t1', 'billing_retry_ok:-1:query',
    'billing_retry_ok:4:query:t2', 'billing_retry_ok:-1:purchase:t2', 'billing_retry_ok:1:query:t2', 'billing_retry_ok:-1:query:t2:cancel']) {
    await bad({ ...good, events: [{ event: 'pro_wall_action', detail }] }, `retry 1.23.13: pro_wall_action ${detail} is rejected`);
  }
  await bad({ ...good, events: [{ event: 'pro_wall_action', detail: 'pro_lifetime' }] }, 'pro_wall_action carrying a product id is rejected');
  await bad({ ...good, events: [{ event: 'pro_wall_action', detail: 'later:lifetime' }] }, 'pro_wall_action later with an unknown wall is rejected');
  await bad({ ...good, events: [{ event: 'pro_wall_action', detail: 'GPA.3345-1234-5678-90123' }] }, 'pro_wall_action carrying an order id is rejected');
  await bad({ ...good, events: [{ event: 'pro_wall_action', detail: 'buy_tap:yearly' }] }, 'pro_wall_action carrying a plan is rejected');
  await bad({ ...good, events: [{ event: 'pro_wall_action', detail: 'buy_tap:projects:new:pro_lifetime' }] }, 'pro_wall_action buy_tap with a product tacked on is rejected');
  await bad({ ...good, events: [{ event: 'pro_wall_action', detail: 'buy_tap:' }] }, 'pro_wall_action buy_tap with an empty wall is rejected');
  await bad({ ...good, events: [{ event: 'pro_wall_action', detail: 'replace:catalog:item' }] }, 'pro_wall_action replace from a wall that offers no replace is rejected');
  await bad({ ...good, events: [{ event: 'pro_wall_action', detail: 'replace:other' }] }, 'pro_wall_action replace:other is rejected');
  await bad({ ...good, events: [{ event: 'pro_wall_action', detail: 'purchase_success' }] }, 'pro_wall_action never accepts a purchase success');
  for (const detail of ['sheet', 'sheet:', 'sheet:lifetime', 'sheet:projects:new:pro_lifetime', 'sheet:projects:new:cancel', 'sheet_cancel:projects:new', 'sheet_paid:direct', 'sheet_pending:direct', 'sheet:direct:1']) {
    await bad({ ...good, events: [{ event: 'pro_wall_action', detail }] }, `pro_wall_action ${detail} is rejected (sheet carries the wall only, never an outcome or product)`);
  }
  await bad({ ...good, events: [{ event: 'export', detail: 'png' }, { event: 'pro_wall_action', detail: 'billing_error:4.99' }] }, 'one bad pro_wall_action detail rejects the whole batch');
  // 1.22.95: home, the home screen. tab:<tab>, news:<feed article id> or action:<feed target>; nothing else.
  {
    const homeInstall = '4d8a2c6e-1b9f-4e37-a5c0-8f3d7b1e2a69';
    const fixed = ['tab:home', 'tab:templates', 'tab:projects', 'tab:settings', 'news:other',
      'action:templates', 'action:projects', 'action:pro', 'action:template:courtyard', 'action:template:modern',
      'competition:card', 'competition:home', 'competition:submit'];
    check(HD_EVENT_NAMES.has('home') && [...HD_EVENT_DETAILS.home].sort().join() === [...fixed].sort().join(), 'home allows exactly the thirteen fixed details plus news:<id> (competition card/home/submit)');
    for (const detail of [...fixed, 'news:update-2026-12', 'news:styles-2026', `news:a${'b'.repeat(39)}`]) {
      const n = count();
      check((await post({ ...good, install: homeInstall, events: [{ event: 'home', detail }] }, T)).status === 202 && count() === n + 1, `home ${detail} is stored`);
    }
    for (const detail of ['tab:editor', 'tab:', 'tab:home:2', 'news:', 'news:-x', `news:a${'b'.repeat(40)}`, 'news:a_b', 'news:a.b', 'news:a:b', 'news:Kitchen',
      'action:', 'action:other', 'action:pro:yearly', 'path:1', 'path:6', 'search:kitchen', 'project:my-house', 'home', 'news']) {
      const n = count();
      check((await post({ ...good, install: homeInstall, events: [{ event: 'home', detail }] }, T)).status !== 202 && count() === n, `home ${detail} is refused`);
    }
    check((await post({ ...good, install: homeInstall, events: [{ event: 'home' }] }, T)).status !== 202, 'home without a detail is refused');
    const n = count();
    check((await post({ ...good, install: homeInstall, events: [{ event: 'pro_wall_shown', detail: 'feed' }] }, T)).status === 202 && count() === n + 1, 'pro_wall_shown feed is stored');
  }
  // Refused-batch counter (0014, EXEC cycle 446): one row per UTC day and reason, only a count.
  {
    const R = T + 100 * 86400000;
    const rday = Math.floor(R / 86400000);
    const refusals = () => sql.prepare('SELECT reason, n FROM hd_event_refusals WHERE day = ? ORDER BY reason').all(rday).map((x) => `${x.reason}=${x.n}`).join();
    check(Object.keys(sql.prepare("SELECT * FROM pragma_table_info('hd_event_refusals')").all().reduce((o, c) => ({ ...o, [c.name]: 1 }), {})).join() === 'day,reason,n', 'hd_event_refusals holds only day, reason, n');
    const refuse = async (body, reason) => {
      const res = await post(body, R);
      check(res.status === 400 && res.body.error === 'Invalid events', `${reason} refusal is still a plain 400`);
    };
    // (a) the same reason twice on one day is one row with n = 2.
    await refuse({ ...good, events: [{ event: 'screen_view' }] }, 'name');
    await refuse({ ...good, events: [{ event: 'editor_opened' }, { event: 'nope' }] }, 'name');
    check(refusals() === 'name=2', 'two name refusals on one day are one row, n = 2');
    // (b) each reason lands in its own row.
    await refuse('{not json', 'parse');
    await refuse([1, 2], 'parse');
    await refuse({ ...good, install: 'not-a-uuid' }, 'parse');
    await refuse({ ...good, app_version: '1'.repeat(25) }, 'parse');
    await refuse({ ...good, source: 'a'.repeat(65) }, 'parse');
    await refuse({ ...good, events: [] }, 'parse');
    await refuse({ ...good, events: ['editor_opened'] }, 'parse');
    await refuse({ ...good, events: [{ event: 'import_result', detail: 'has space' }] }, 'detail');
    await refuse({ ...good, events: [{ event: 'import_result', detail: 'x'.repeat(65) }] }, 'detail');
    await refuse({ ...good, events: [{ event: 'email_optin', detail: 'yes:popup' }] }, 'detail');
    await refuse({ ...good, events: [{ event: 'pro_wall_action' }] }, 'detail');
    await refuse({ ...good, events: Array.from({ length: 21 }, () => ({ event: 'editor_opened' })) }, 'size');
    await refuse(JSON.stringify({ ...good, source: 'x' }) + ' '.repeat(8192), 'size');
    const capInstall = '6b2f9e14-8a3d-4c70-b5e1-3d9a7c2f0b48';
    const fill = { ...good, install: capInstall, events: Array.from({ length: 20 }, () => ({ event: 'editor_opened' })) };
    for (let i = 0; i < 3; i++) check((await post(fill, R)).status === 202, 'cap install fills to 60');
    check(refusals() === 'detail=4,name=2,parse=7,size=2', 'accepted batches add no refusal rows');
    const capped = await post({ ...fill, events: [{ event: 'editor_opened' }] }, R);
    check(capped.status === 429 && capped.headers['Retry-After'] === '3600', 'over the cap is still 429 with Retry-After');
    check(refusals() === 'cap=1,detail=4,name=2,parse=7,size=2', 'each of the five reasons has its own row');
    // (c) an accepted batch writes nothing to hd_event_refusals.
    const allRows = () => sql.prepare('SELECT day, reason, n FROM hd_event_refusals ORDER BY day, reason').all().map((x) => `${x.day}:${x.reason}=${x.n}`).join();
    const snapshot = allRows();
    check((await post({ ...good, install: '0c4d8e2a-6f1b-4a93-9d57-8e2b1f6a3c05' }, R)).status === 202, 'a valid batch is accepted');
    check(allRows() === snapshot, 'an accepted batch writes nothing to hd_event_refusals');
    // Nothing but the count is stored: no install id, payload or source anywhere in the table.
    const dump = JSON.stringify(sql.prepare('SELECT * FROM hd_event_refusals').all());
    check(!dump.includes(install) && !dump.includes(capInstall) && !dump.includes('google-play') && !dump.includes('screen_view'), 'no install id or payload is stored with a refusal');
    // (d) table missing: the refusal response is unchanged, never a 500/503.
    sql.exec('DROP TABLE hd_event_refusals');
    const r400 = await post({ ...good, events: [{ event: 'screen_view' }] }, R);
    check(r400.status === 400 && JSON.stringify(r400.body) === '{"error":"Invalid events"}' && r400.headers === undefined, 'with the table missing a refused batch is still the same 400');
    const r429 = await post({ ...fill, events: [{ event: 'editor_opened' }] }, R);
    check(r429.status === 429 && JSON.stringify(r429.body) === '{"error":"Too many events"}' && r429.headers['Retry-After'] === '3600', 'with the table missing the cap is still the same 429');
    check((await post({ ...good, install: '0c4d8e2a-6f1b-4a93-9d57-8e2b1f6a3c05' }, R)).status === 202, 'with the table missing a valid batch is still accepted');
    sql.exec(readFileSync('workers/design-sync/migrations/0014_event_refusals.sql', 'utf8'));
    sql.exec(readFileSync('workers/design-sync/migrations/0014_event_refusals.sql', 'utf8'));
    check(sql.prepare('SELECT COUNT(*) AS n FROM hd_event_refusals').get().n === 0, '0014 can be re-applied (IF NOT EXISTS)');
    const src2 = readFileSync('workers/design-sync/src/hd-events.ts', 'utf8');
    check(src2.includes('ON CONFLICT(day, reason) DO UPDATE SET n = n + 1') && !/INSERT OR REPLACE/i.test(src2), 'the counter upserts, never INSERT OR REPLACE');
  }
  {
    // landing_path on app_first_open (EXEC 21 Dec, migration 0018).
    const lp = { install: '7c1d2e3f-4a5b-4c6d-9e7f-8a9b0c1d2e3f', app_version: '1.23.11', source: 'web', events: [
      { event: 'app_first_open', detail: 'ref:chatgpt.com', landing_path: '/upload-floor-plan-free/' },
      { event: 'editor_opened', landing_path: '/app/' },
    ] };
    const LT = Date.UTC(2026, 11, 21, 12);
    let res = await post(lp, LT);
    const got = () => sql.prepare('SELECT event, landing_path FROM hd_events WHERE install = ? ORDER BY id').all(lp.install).map((x) => `${x.event}=${x.landing_path}`).join();
    check(res.status === 202 && got() === 'app_first_open=/upload-floor-plan-free/,editor_opened=null', 'app_first_open stores landing_path; other events never do');
    const junk = ['/a?b=1', 'https://x.example/', 'app/', '/A/', '/a b/', '/caf%C3%A9/', '/' + 'a'.repeat(80), 42, { p: '/x/' }];
    for (const landing_path of junk) {
      const before = count();
      res = await post({ ...lp, events: [{ event: 'app_first_open', landing_path }] }, LT);
      check(res.status === 202 && count() === before + 1, `a malformed landing_path (${JSON.stringify(landing_path).slice(0, 20)}) keeps the first open`);
    }
    check(sql.prepare("SELECT COUNT(*) AS n FROM hd_events WHERE install = ? AND event = 'app_first_open' AND landing_path IS NOT NULL").get(lp.install).n === 1, 'malformed landing paths are stored as NULL');
    res = await post({ ...lp, events: [{ event: 'app_first_open', landing_path: '/' + 'a'.repeat(79) }] }, LT);
    check(res.status === 202 && sql.prepare('SELECT MAX(length(landing_path)) AS n FROM hd_events').get().n === 80, 'an 80-character path is kept');
    let threw = false;
    try { sql.prepare("INSERT INTO hd_events (install, event, day, created_at, landing_path) VALUES (?, 'app_first_open', 0, 0, ?)").run(lp.install, '/' + 'a'.repeat(80)); } catch { threw = true; }
    check(threw, 'the column refuses more than 80 characters');
  }
  {
    // Who visits the website and what they do there (27 Dec 2026, migration
    // 0020): the site's own events, the visitor row and session_time.
    const w = await import(pathToFileURL(join(dir, 'hd-events.mjs')).href);
    const { visitorClass, visitorCountry, visitorLang, HD_SITE_EVENT_NAMES, HD_SITE_EVENT_DETAILS } = w;
    const VT = Date.UTC(2026, 11, 27, 12);
    const vday = Math.floor(VT / 86400000);
    const CHROME_WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
    const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
    const HEADLESS = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36';
    const WEBVIEW = 'Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/AP2A.240805.005; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.81 Mobile Safari/537.36';
    // A request as the worker gets it: its headers, and Cloudflare's country on `cf`.
    const from = (body, { ua = CHROME_WIN, lang = 'de-DE,de;q=0.9,en;q=0.8', country = 'DE', now = VT } = {}) => {
      const headers = { 'CF-Connecting-IP': '203.0.113.77', 'X-Forwarded-For': '203.0.113.77' };
      if (ua !== null) headers['User-Agent'] = ua;
      if (lang !== null) headers['Accept-Language'] = lang;
      const request = new Request('https://x/v1/events', { method: 'POST', body: JSON.stringify(body), headers });
      return recordHdEvents(country === null ? request : Object.assign(request, { cf: { country } }), db, now);
    };
    const siteInstall = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d';
    const siteBatch = { install: siteInstall, source: 'site', events: [{ event: 'site_view', detail: 'ref:chatgpt.com', landing_path: '/upload-floor-plan-free/' }] };
    const webInstall = 'b2c3d4e5-f6a7-4b8c-9d0e-1f2a3b4c5d6e';
    const webBatch = { install: webInstall, app_version: '1.23.12', source: 'web', events: [{ event: 'editor_opened' }] };

    // Before migration 0020: the app's events are stored as ever, the purge
    // runs, and a site batch fails as a whole.
    check((await purgeOldHdEvents(db, VT)) >= 0, 'the purge runs without the website tables');
    let n0 = count();
    check((await from(webBatch)).status === 202 && count() === n0 + 1, 'without the visitors table a web batch is still stored');
    const early = await from({ ...webBatch, install: '7c8d9e0f-1a2b-4c3d-8e4f-5a6b7c8d9e0f', events: [{ event: 'session_time', detail: 's10' }, { event: 'editor_opened' }] });
    check(early.status === 202 && early.body.stored === 1 && count() === n0 + 2, 'and a session_time step is dropped then, without costing the event beside it');
    let failed = false;
    try { await from(siteBatch); } catch { failed = true; }
    check(failed && count() === n0 + 2, 'without migration 0020 a site batch fails as a whole (the route answers 503)');
    sql.exec(readFileSync('workers/design-sync/migrations/0020_site_visitors.sql', 'utf8'));
    const siteRows = () => sql.prepare('SELECT * FROM hd_site_events ORDER BY id').all();
    const visitor = (id) => sql.prepare('SELECT * FROM hd_visitors WHERE install = ?').get(id);
    const visitors = (id) => sql.prepare('SELECT COUNT(*) AS n FROM hd_visitors WHERE install = ?').get(id).n;

    // A page view from a phone in Brazil.
    n0 = count();
    let res = await from(siteBatch, { ua: IPHONE, lang: 'pt-BR,pt;q=0.9', country: 'BR' });
    check(res.status === 202 && res.body.stored === 1 && count() === n0, 'a site batch is accepted and adds nothing to hd_events');
    let rows = siteRows();
    check(rows.length === 1 && rows[0].install === siteInstall && rows[0].event === 'site_view' && rows[0].detail === 'ref:chatgpt.com'
      && rows[0].path === '/upload-floor-plan-free/' && rows[0].day === vday && rows[0].created_at === VT, 'the page view is stored with where it came from and its path');
    check(Object.keys(rows[0]).join() === 'id,install,event,detail,path,day,created_at', 'hd_site_events has no other columns');
    let v = visitor(siteInstall);
    check(v && v.country === 'BR' && v.device === 'mobile' && v.os === 'ios' && v.browser === 'safari' && v.lang === 'pt' && v.auto === 0
      && v.day === vday && v.created_at === VT, 'the visitor row holds country, device, system, browser and language');
    check(Object.keys(v).join() === 'install,day,created_at,country,device,os,browser,lang,auto,kept' && v.kept === 0, 'hd_visitors has no other columns, and a site page view is not a kept id');

    // One row per browser: what the first batch said stays.
    res = await from({ ...siteBatch, events: [{ event: 'site_cta', detail: 'app:seo:upload-free', landing_path: '/upload-floor-plan-free/' }] },
      { ua: CHROME_WIN, lang: 'en-US', country: 'US', now: VT + 60000 });
    v = visitor(siteInstall);
    check(res.status === 202 && visitors(siteInstall) === 1 && v.country === 'BR' && v.os === 'ios' && v.created_at === VT, 'one row per browser: the first batch decides it');
    rows = siteRows();
    check(rows.length === 2 && rows[1].event === 'site_cta' && rows[1].detail === 'app:seo:upload-free' && rows[1].path === '/upload-floor-plan-free/', 'a button tap is stored with the page it was on');

    // The same id carries on into the web app.
    n0 = count();
    res = await from({ install: siteInstall, app_version: '1.23.12', source: 'web', events: [
      { event: 'app_first_open', detail: 'ref:chatgpt.com', landing_path: '/upload-floor-plan-free/' }, { event: 'session_time', detail: 's10' },
    ] }, { ua: IPHONE, country: 'BR' });
    check(res.status === 202 && res.body.stored === 2 && count() === n0 + 1 && siteRows().length === 3 && visitors(siteInstall) === 1, 'the same id carries on in the app: its events go to hd_events, and no second visitor row');
    rows = siteRows();
    check(rows[2].event === 'session_time' && rows[2].detail === 's10' && rows[2].path === null && rows[2].install === siteInstall
      && sql.prepare("SELECT COUNT(*) AS n FROM hd_events WHERE event = 'session_time'").get().n === 0, 'session_time is kept beside the site events, never in hd_events');

    // A web app batch writes the row too; an automated browser is marked.
    res = await from({ ...webBatch, auto: true }, { ua: HEADLESS, lang: 'en-US,en', country: 'US' });
    v = visitor(webInstall);
    check(res.status === 202 && v.auto === 1 && v.device === 'bot' && v.country === 'US' && v.lang === 'en', 'a web batch writes the visitor row; an automated browser is marked, not dropped');
    check(sql.prepare("SELECT COUNT(*) AS n FROM hd_events WHERE install = ? AND event = 'editor_opened'").get(webInstall).n === 2, 'and its events are stored like any other');
    const autoInstall = 'c3d4e5f6-a7b8-4c9d-8e0f-2a3b4c5d6e7f';
    res = await from({ ...webBatch, install: autoInstall, auto: 'yes' });
    check(res.status === 202 && visitor(autoInstall).auto === 0 && visitor(autoInstall).device === 'desktop', 'only a true `auto` marks a browser as automated');

    // Website only: the Android and iPhone apps, and our own dev builds, never get a row.
    for (const [source, id] of [['google-play:organic', 'd4e5f6a7-b8c9-4d0e-9f1a-3b4c5d6e7f80'], ['ios', 'e5f6a7b8-c9d0-4e1f-a02b-4c5d6e7f8091'],
      ['web-dev', 'f6a7b8c9-d0e1-4f2a-b13c-5d6e7f8091a2'], ['website:home-hero', '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'], [null, '1a2b3c4d-5e6f-4a7b-9c8d-0e1f2a3b4c5e']]) {
      const body = { install: id, app_version: '1.23.12', events: [{ event: 'editor_opened' }], auto: true };
      if (source) body.source = source;
      res = await from(body, { ua: WEBVIEW });
      check(res.status === 202 && visitor(id) === undefined, `no visitor row for source ${source ?? '(none)'}`);
    }

    // Nothing of the request itself is kept.
    const dump = JSON.stringify([sql.prepare('SELECT * FROM hd_visitors').all(), siteRows(), sql.prepare('SELECT * FROM hd_events WHERE day = ?').all(vday)]);
    check(!dump.includes('203.0.113') && !/mozilla|applewebkit|headlesschrome|pixel 8/i.test(dump) && !dump.includes('q=0.9'), 'no IP address, user agent text or language header is stored anywhere');
    const bareInstall = '3d4e5f6a-7b8c-4d9e-8f0a-2b3c4d5e6f7a';
    res = await from({ ...siteBatch, install: bareInstall }, { ua: null, lang: null, country: null });
    v = visitor(bareInstall);
    check(res.status === 202 && v.country === null && v.lang === null && v.device === 'bot' && v.os === 'other' && v.browser === 'other', 'a request that says nothing about itself is stored as unknown and counted as a bot');

    // Names: the site has its own, and a batch is the site's or the app's.
    check(HD_EVENT_NAMES.has('session_time') && [...HD_EVENT_DETAILS.session_time].join() === 's10,m1,m3,m10,m30', 'session_time carries one of five steps');
    check([...HD_SITE_EVENT_NAMES].sort().join() === 'site_cta,site_stay,site_view' && [...HD_SITE_EVENT_NAMES].every((name) => !HD_EVENT_NAMES.has(name))
      && Object.keys(HD_SITE_EVENT_DETAILS).sort().join() === 'site_cta,site_stay,site_view' && w.HD_SITE_SOURCE === 'site' && w.HD_WEB_SOURCE === 'web', 'the site has its own three names and its own source');
    const refuse = async (body, label) => {
      const a = count(); const s = siteRows().length;
      const r400 = await from(body);
      check(r400.status === 400 && count() === a && siteRows().length === s, label);
    };
    await refuse({ ...webBatch, events: [{ event: 'site_view', detail: 'direct' }] }, 'a site event in an app batch is refused');
    await refuse({ ...webBatch, source: 'Site', events: [{ event: 'site_view', detail: 'direct' }] }, 'only the exact source "site" may carry site events');
    await refuse({ ...siteBatch, events: [{ event: 'editor_opened' }] }, 'an app event in a site batch is refused');
    await refuse({ ...siteBatch, events: [{ event: 'site_view', detail: 'direct' }, { event: 'session_time', detail: 's10' }] }, 'a mixed batch is refused as a whole');
    for (const detail of ['s10', 'm1', 'm3', 'm10', 'm30']) {
      n0 = count();
      const s0 = siteRows().length;
      check((await from({ ...webBatch, events: [{ event: 'session_time', detail }] })).status === 202 && count() === n0 && siteRows().length === s0 + 1, `session_time ${detail} is stored`);
    }
    for (const detail of ['m2', 's30', 'S10', '10', undefined]) await refuse({ ...webBatch, events: [{ event: 'session_time', detail }] }, `session_time ${detail} is refused`);

    // Site details.
    const accept = async (event, detail) => {
      const s = siteRows().length;
      const ok = await from({ ...siteBatch, events: [{ event, detail, landing_path: '/' }] });
      check(ok.status === 202 && siteRows().length === s + 1, `${event} ${String(detail).slice(0, 24)} is stored`);
    };
    for (const detail of ['direct', 'in', 'ref:google.com', 'chatgpt.com', 'google-ads:brand', 'reddit:j6', 'a'.repeat(64)]) await accept('site_view', detail);
    for (const detail of [undefined, 'Ref:Google.com', '-x', 'a'.repeat(65), 'a b', '']) await refuse({ ...siteBatch, events: [{ event: 'site_view', detail }] }, `site_view ${String(detail).slice(0, 24)} is refused`);
    for (const detail of ['app', 'app:seo:upload-free', 'app:website:home-hero', `app:${'a'.repeat(60)}`, 'play', 'appstore', 'buy', 'pay']) await accept('site_cta', detail);
    for (const detail of [undefined, 'app:', 'app:-x', 'buy:now', 'pay:now', 'paid', 'play:de', 'other', 'APP', `app:${'a'.repeat(61)}`, 'https://x.example/']) {
      await refuse({ ...siteBatch, events: [{ event: 'site_cta', detail }] }, `site_cta ${String(detail).slice(0, 24)} is refused`);
    }
    for (const detail of ['s10', 's30', 'm1', 'm3']) await accept('site_stay', detail);
    for (const detail of [undefined, 'm10', 's5', 'S10']) await refuse({ ...siteBatch, events: [{ event: 'site_stay', detail }] }, `site_stay ${detail} is refused`);

    // A malformed page path keeps the page view, without the path.
    const pathInstall = '2c3d4e5f-6a7b-4c8d-ae9f-1a2b3c4d5e6f';
    for (const landing_path of ['/a?b=1', 'https://x.example/', '/A/', '/x.html', 42, undefined]) {
      res = await from({ install: pathInstall, source: 'site', events: [{ event: 'site_view', detail: 'direct', landing_path }] });
      check(res.status === 202, `a malformed page path (${JSON.stringify(landing_path)}) keeps the page view`);
    }
    check(sql.prepare('SELECT COUNT(*) AS n FROM hd_site_events WHERE install = ? AND path IS NULL').get(pathInstall).n === 6, 'and it is stored without a path');

    // The site has its own daily cap, apart from the app's.
    const capId = '1b2c3d4e-5f6a-4b7c-9d8e-0f1a2b3c4d5e';
    const views = (n) => ({ install: capId, source: 'site', events: Array.from({ length: n }, () => ({ event: 'site_view', detail: 'in', landing_path: '/' })) });
    check(w.HD_SITE_EVENTS_PER_INSTALL_PER_DAY === 300 && w.HD_EVENTS_PER_INSTALL_PER_DAY === 60 && w.HD_SESSION_TIME_PER_INSTALL_PER_DAY === 30, 'a day has room for 300 site events, 60 app events and 30 session_time steps per browser');
    for (let i = 0; i < 14; i++) check((await from(views(20))).status === 202, 'site events fill toward their own cap');
    check((await from({ install: capId, app_version: '1.23.12', source: 'web', events: [{ event: 'editor_opened' }, ...['s10', 'm1', 'm3', 'm10', 'm30'].map((detail) => ({ event: 'session_time', detail }))] })).body.stored === 6, 'the app cap and the room for session_time are apart from the site cap');
    check((await from(views(20))).status === 202, 'session_time rows in the same table do not count against the site cap');
    res = await from(views(1));
    check(res.status === 429 && res.headers['Retry-After'] === '3600' && sql.prepare("SELECT COUNT(*) AS n FROM hd_site_events WHERE install = ? AND event <> 'session_time'").get(capId).n === 300, 'the 301st site event of a day is refused');
    check((await from(views(1), { now: VT + 86400000 })).status === 202, 'and it starts again the next day');

    // The classes a user agent is turned into. The text itself is never kept.
    const UA = [
      [CHROME_WIN, 'desktop', 'windows', 'chrome'],
      [`${CHROME_WIN} Edg/131.0.0.0`, 'desktop', 'windows', 'edge'],
      [`${CHROME_WIN} OPR/115.0.0.0`, 'desktop', 'windows', 'opera'],
      ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Safari/605.1.15', 'desktop', 'macos', 'safari'],
      ['Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0', 'desktop', 'linux', 'firefox'],
      ['Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36', 'desktop', 'chromeos', 'chrome'],
      ['Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36', 'mobile', 'android', 'chrome'],
      ['Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36', 'tablet', 'android', 'chrome'],
      ['Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/27.0 Chrome/125.0.0.0 Mobile Safari/537.36', 'mobile', 'android', 'samsung'],
      ['Mozilla/5.0 (Android 14; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0', 'mobile', 'android', 'firefox'],
      ['Mozilla/5.0 (Android 14; Tablet; rv:133.0) Gecko/133.0 Firefox/133.0', 'tablet', 'android', 'firefox'],
      ['Mozilla/5.0 (Linux; Android 13; CUBOT NOTE 21) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36', 'mobile', 'android', 'chrome'],
      [IPHONE, 'mobile', 'ios', 'safari'],
      ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1', 'mobile', 'ios', 'chrome'],
      ['Mozilla/5.0 (iPad; CPU OS 17_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.7 Mobile/15E148 Safari/604.1', 'tablet', 'ios', 'safari'],
      // Opened inside another app.
      ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 360.0.0.30.80 (iPhone15,2; iOS 18_1; en_US; en; scale=3.00; 1179x2556; 671739187)', 'mobile', 'ios', 'inapp-meta'],
      ['Mozilla/5.0 (Linux; Android 14; SM-A546B Build/UP1A.231005.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.81 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/489.0.0.66.81;]', 'mobile', 'android', 'inapp-meta'],
      ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 musical_ly_37.5.0 JsSdk/2.0 NetType/WIFI Channel/App Store ByteLocale/en Region/US BytedanceWebview/d8a21c6', 'mobile', 'ios', 'inapp-tiktok'],
      ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) GSA/345.0.698221653 Mobile/15E148 Safari/604.1', 'mobile', 'ios', 'inapp-google'],
      [WEBVIEW, 'mobile', 'android', 'inapp-other'],
      ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148', 'mobile', 'ios', 'inapp-other'],
      // Crawlers, fetchers and test runners.
      ['Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.69 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)', 'bot', 'other', 'other'],
      ['Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm) Chrome/116.0.1938.76 Safari/537.36', 'bot', 'other', 'other'],
      ['Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2; +https://openai.com/gptbot)', 'bot', 'other', 'other'],
      ['Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.69 Mobile Safari/537.36 (compatible; GoogleOther)', 'bot', 'other', 'other'],
      ['Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot', 'bot', 'other', 'other'],
      ['Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)', 'bot', 'other', 'other'],
      [HEADLESS, 'bot', 'other', 'other'],
      ['curl/8.9.1', 'bot', 'other', 'other'],
      ['python-requests/2.32.3', 'bot', 'other', 'other'],
      ['', 'bot', 'other', 'other'],
      ['   ', 'bot', 'other', 'other'],
      [null, 'bot', 'other', 'other'],
      ['x'.repeat(5000), 'other', 'other', 'other'],
    ];
    for (const [ua, device, os, browser] of UA) {
      const c = visitorClass(ua);
      check(c.device === device && c.os === os && c.browser === browser && Object.keys(c).join() === 'device,os,browser',
        `${device}/${os}/${browser} expected, got ${c.device}/${c.os}/${c.browser} for ${String(ua).slice(0, 70)}`);
    }
    check(visitorLang('pt-BR,pt;q=0.9,en;q=0.8') === 'pt' && visitorLang('en-US') === 'en' && visitorLang('zh-Hans-CN, en') === 'zh' && visitorLang('FIL-ph') === 'fil', 'the main language is the first one, without its region');
    check([null, '', '*', '*;q=0.5', 'x'.repeat(300), 'e', 'engl', '12', ';q=1'].every((h) => visitorLang(h) === null), 'a missing or odd language header gives none');
    const cfRequest = (cf) => Object.assign(new Request('https://x/'), cf === undefined ? {} : { cf });
    check(visitorCountry(cfRequest({ country: 'LU' })) === 'LU' && visitorCountry(cfRequest({ country: 'lu' })) === 'LU', 'the country is the two letters Cloudflare gives');
    check([undefined, {}, { country: 'XX' }, { country: 'T1' }, { country: 'DEU' }, { country: 49 }, { country: '' }].every((cf) => visitorCountry(cfRequest(cf)) === null), 'an unknown, Tor or odd country gives none');

    // 13 months, like the app's events.
    const insV = sql.prepare("INSERT INTO hd_visitors (install, day, created_at, device, os, browser) VALUES (?, ?, 0, 'desktop', 'windows', 'chrome')");
    const insS = sql.prepare("INSERT INTO hd_site_events (install, event, detail, path, day, created_at) VALUES (?, 'site_view', 'direct', '/', ?, 0)");
    const old = ['4e5f6a7b-8c9d-4e0f-9a1b-3c4d5e6f7a8b', '5f6a7b8c-9d0e-4f1a-ab2c-4d5e6f7a8b9c', '6a7b8c9d-0e1f-4a2b-bc3d-5e6f7a8b9c0d'];
    [vday - 397, vday - 396, vday - 395].forEach((d, i) => { insV.run(old[i], d); insS.run(old[i], d); });
    await purgeOldHdEvents(db, VT);
    check(visitor(old[0]) === undefined && visitor(old[1]) !== undefined && visitor(old[2]) !== undefined, 'visitor rows older than 396 days are deleted, the boundary day stays');
    check(sql.prepare('SELECT COUNT(*) AS n FROM hd_site_events WHERE day < ?').get(vday - 396).n === 0
      && sql.prepare('SELECT COUNT(*) AS n FROM hd_site_events WHERE day = ?').get(vday - 396).n === 1 && siteRows().length > 60, 'site events follow the same 13 months');

    // The tables refuse what the code never sends.
    const tableRefuses = (query, ...args) => { try { sql.prepare(query).run(...args); return false; } catch { return true; } };
    check(tableRefuses("INSERT INTO hd_visitors (install, day, created_at, country, device, os, browser) VALUES (?, 0, 0, 'DEU', 'desktop', 'windows', 'chrome')", '7b8c9d0e-1f2a-4b3c-8d4e-6f7a8b9c0d1e'), 'the country column takes two letters only');
    check(tableRefuses("INSERT INTO hd_visitors (install, day, created_at, device, os, browser, kept) VALUES (?, 0, 0, 'desktop', 'windows', 'chrome', 2)", '389dbecf-d0e1-42f3-a405-7a8b9cadbecf'), 'kept is 0 or 1');
    check(tableRefuses("INSERT INTO hd_site_events (install, event, path, day, created_at) VALUES (?, 'site_view', ?, 0, 0)", siteInstall, `/${'a'.repeat(80)}`), 'the path column refuses more than 80 characters');
    check(tableRefuses("INSERT INTO hd_visitors (install, day, created_at, device, os, browser) VALUES (?, 0, 0, 'desktop', 'windows', 'chrome')", siteInstall), 'a browser cannot have two visitor rows');

    // session_time has its own room: thirty steps a day per browser. Past it a
    // step is dropped, never refused, and the events beside it are stored.
    const clockId = '2c3d4e5f-6a7b-4c8d-9e0f-1a2b3c4d5e6f';
    const CT = VT + 5 * 86400000;
    const web = (events, options = {}) => from({ install: clockId, app_version: '1.23.12', source: 'web', events }, { now: CT, ...options });
    const step = (n) => Array.from({ length: n }, () => ({ event: 'session_time', detail: 's10' }));
    const other = (n) => Array.from({ length: n }, () => ({ event: 'editor_opened' }));
    const steps = () => sql.prepare("SELECT COUNT(*) AS n FROM hd_site_events WHERE install = ? AND event = 'session_time'").get(clockId).n;
    const others = () => sql.prepare('SELECT COUNT(*) AS n FROM hd_events WHERE install = ?').get(clockId).n;
    check((await web(step(20))).body.stored === 20 && (await web(step(10))).body.stored === 10 && steps() === 30 && others() === 0, 'thirty steps in a day are stored, none of them in hd_events');
    let late = await web([...step(1), ...other(1)]);
    check(late.status === 202 && late.body.stored === 1 && steps() === 30 && others() === 1, 'past thirty the step is dropped and the event that came with it is stored');
    late = await web(step(1));
    check(late.status === 202 && late.body.stored === 0 && steps() === 30, 'a step alone past thirty is dropped without a refusal');
    for (let i = 0; i < 3; i++) check((await web(other(19))).status === 202, 'the app events fill toward their own sixty');
    check((await web(other(2))).status === 202 && others() === 60, 'sixty app events are stored beside the thirty steps');
    const caps = () => sql.prepare("SELECT COALESCE(SUM(n), 0) AS n FROM hd_event_refusals WHERE reason = 'cap'").get().n;
    const capsBefore = caps();
    late = await web([...other(1), ...step(1)]);
    check(late.status === 429 && others() === 60 && steps() === 30 && caps() === capsBefore + 1, 'the 61st app event is refused and counted as before');
    late = await web([...step(1), ...other(1)], { now: CT + 86400000 });
    check(late.status === 202 && late.body.stored === 2, 'both counts start again the next day');

    // A request from inside the Android or iPhone app is never the website,
    // whatever its source says (a Play link can say utm_source=web or =site).
    const appOrigin = (origin, body) => {
      const request = new Request('https://x/v1/events', { method: 'POST', body: JSON.stringify(body), headers: { Origin: origin, 'User-Agent': WEBVIEW } });
      return recordHdEvents(Object.assign(request, { cf: { country: 'DE' } }), db, VT);
    };
    for (const [origin, id] of [['https://localhost', '8d9e0f1a-2b3c-4d4e-9f5a-6b7c8d9e0f1a'], ['capacitor://localhost', '9e0f1a2b-3c4d-4e5f-a06b-7c8d9e0f1a2b']]) {
      n0 = count();
      const s0 = siteRows().length;
      res = await appOrigin(origin, { install: id, app_version: '1.23.12', source: 'web', events: [{ event: 'editor_opened' }, { event: 'session_time', detail: 's10' }] });
      check(res.status === 202 && res.body.stored === 1 && count() === n0 + 1 && siteRows().length === s0 && visitor(id) === undefined, `from ${origin} a "web" source gets no visitor row and stores no session_time`);
    }
    const webOrigin = 'a0b1c2d3-e4f5-4a6b-8c7d-8e9f0a1b2c3d';
    res = await recordHdEvents(new Request('https://x/v1/events', { method: 'POST', body: JSON.stringify({ ...webBatch, install: webOrigin }), headers: { Origin: 'https://homedesignerapp.com', 'User-Agent': CHROME_WIN } }), db, VT);
    check(res.status === 202 && visitor(webOrigin)?.device === 'desktop', 'from the website itself the visitor row is written');
    const playSite = 'af1a2b3c-4d5e-4f6a-b17c-8d9e0f1a2b3c';
    n0 = count();
    res = await appOrigin('https://localhost', { install: playSite, app_version: '1.23.12', source: 'site', events: [{ event: 'app_first_open' }, { event: 'editor_opened' }] });
    check(res.status === 202 && count() === n0 + 2 && visitor(playSite) === undefined
      && sql.prepare("SELECT COUNT(*) AS n FROM hd_events WHERE install = ? AND source = 'site'").get(playSite).n === 2, 'an Android install whose Play link said utm_source=site is still an app: its events go to hd_events');
    await refuse({ install: playSite, app_version: '1.23.12', source: 'site', events: [{ event: 'site_view', detail: 'direct' }] }, 'and a batch with an app version never carries site events');

    // An iPad presents itself as a Mac; the page says it is a tablet.
    const MAC_SAFARI = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15';
    const padId = 'b02b3c4d-5e6f-4a7b-8c8d-9e0f1a2b3c4d';
    const macId = 'c13c4d5e-6f7a-4b8c-9d9e-0f1a2b3c4d5e';
    const winId = 'd24d5e6f-7a8b-4c9d-8eaf-1a2b3c4d5e6f';
    const strId = 'e35e6f7a-8b9c-4dae-9fb0-2b3c4d5e6f7a';
    await from({ ...siteBatch, install: padId, pad: true }, { ua: MAC_SAFARI });
    await from({ ...siteBatch, install: macId }, { ua: MAC_SAFARI });
    await from({ ...webBatch, install: winId, pad: true }, { ua: CHROME_WIN });
    await from({ ...siteBatch, install: strId, pad: 'yes' }, { ua: MAC_SAFARI });
    check(visitor(padId).device === 'tablet' && visitor(padId).os === 'ios' && visitor(padId).browser === 'safari', 'an iPad that says so is counted as a tablet on iOS');
    check(visitor(macId).device === 'desktop' && visitor(macId).os === 'macos', 'a Mac stays a Mac');
    check(visitor(winId).device === 'desktop' && visitor(winId).os === 'windows', 'the hint changes nothing on any other system');
    check(visitor(strId).device === 'desktop' && visitor(strId).os === 'macos', 'only a true `pad` counts');

    // A site page keeps no id in the browser: its row stands for one page view
    // (kept = 0), unless the page says it used the browser's stored id.
    const keptId = 'f46f7a8b-9cad-4ebf-a0c1-3c4d5e6f7a8b';
    const viewId = '057a8b9c-adbe-4fc0-b1d2-4d5e6f7a8b9c';
    const wordId = '168b9cad-becf-40d1-82e3-5e6f7a8b9cad';
    const appId = '279cadbe-cfd0-41e2-93f4-6f7a8b9cadbe';
    await from({ ...siteBatch, install: keptId, kept: true });
    await from({ ...siteBatch, install: viewId });
    await from({ ...siteBatch, install: wordId, kept: 'yes' });
    await from({ ...webBatch, install: appId, kept: false });
    check(visitor(keptId).kept === 1 && visitor(viewId).kept === 0 && visitor(wordId).kept === 0, 'a site id counts as a kept one only when the page says so');
    check(visitor(appId).kept === 1 && visitor(webInstall).kept === 1, "the web app's id is always a kept one");

    // The report tool (tools/visitors-report.mjs): its queries, run on a small
    // known set of rows, count what their titles say. (D1 is SQLite too.)
    {
      const { execFileSync } = await import('node:child_process');
      const rdb = new DatabaseSync(':memory:');
      for (const file of ['0010_hd_events.sql', '0018_hd_events_landing_path.sql', '0020_site_visitors.sql']) rdb.exec(readFileSync(`workers/design-sync/migrations/${file}`, 'utf8'));
      const D = vday;
      const id = (c) => `${c}0000000-0000-4000-8000-000000000000`;
      const who = (install, kept, country, device, os, browser, lang, auto = 0, day = D) => rdb.prepare(
        'INSERT INTO hd_visitors (install, day, created_at, country, device, os, browser, lang, auto, kept) VALUES (?, ?, 0, ?, ?, ?, ?, ?, ?, ?)').run(install, day, country, device, os, browser, lang, auto, kept);
      const site = (install, event, detail, path, day = D) => rdb.prepare(
        'INSERT INTO hd_site_events (install, event, detail, path, day, created_at) VALUES (?, ?, ?, ?, ?, 0)').run(install, event, detail, path, day);
      const app = (install, event, detail = null, landing = null, day = D) => rdb.prepare(
        "INSERT INTO hd_events (install, event, detail, app_version, source, day, created_at, landing_path) VALUES (?, ?, ?, '1.23.12', 'web', ?, 0, ?)").run(install, event, detail, day, landing);
      // Three page views by people, one by a crawler, one before the period.
      who(id('a'), 0, 'BR', 'mobile', 'ios', 'safari', 'pt');
      for (const [event, detail] of [['site_view', 'ref:chatgpt.com'], ['site_stay', 's10'], ['site_stay', 's30'], ['site_cta', 'app:seo:upload-free']]) site(id('a'), event, detail, '/upload-floor-plan-free/');
      who(id('b'), 0, 'DE', 'desktop', 'windows', 'chrome', 'de');
      site(id('b'), 'site_view', 'in', '/buy/');
      site(id('b'), 'site_cta', 'pay', '/buy/');
      who(id('c'), 0, 'US', 'mobile', 'ios', 'safari', 'en');
      site(id('c'), 'site_view', 'ref:google.com', '/floor-plan-maker/');
      site(id('c'), 'site_cta', 'appstore', '/floor-plan-maker/');
      who(id('d'), 0, 'US', 'bot', 'other', 'other', null);
      site(id('d'), 'site_view', 'direct', '/');
      who(id('e'), 0, 'FR', 'desktop', 'macos', 'safari', 'fr', 0, D - 10);
      site(id('e'), 'site_view', 'direct', '/', D - 10);
      // Two web app browsers, one of them automated, and our own test browser.
      who(id('1'), 1, 'DE', 'desktop', 'windows', 'chrome', 'de');
      app(id('1'), 'app_first_open', 'ref:chatgpt.com', '/upload-floor-plan-free/');
      for (const event of ['editor_opened', 'view_3d_opened', 'pro_wall_shown', 'pro_buy_tap']) app(id('1'), event);
      app(id('1'), 'pro_checkout', 'paid');
      for (const detail of ['s10', 'm1', 'm3']) site(id('1'), 'session_time', detail, null);
      who(id('2'), 1, 'US', 'desktop', 'linux', 'chrome', 'en', 1);
      app(id('2'), 'editor_opened');
      // A browser first seen ten days ago that comes back in the period: it is
      // not a new one, but it did use the web app, and only what it did in the
      // period counts. And one that has not been back: it is nowhere.
      who(id('3'), 1, 'FR', 'desktop', 'macos', 'safari', 'fr', 0, D - 10);
      app(id('3'), 'app_first_open', 'direct', '/', D - 10);
      app(id('3'), 'view_3d_opened', null, null, D - 10);
      app(id('3'), 'editor_opened');
      app(id('3'), 'pro_wall_shown');
      who(id('4'), 1, 'IT', 'mobile', 'android', 'chrome', 'it', 0, D - 10);
      app(id('4'), 'app_first_open', 'direct', '/', D - 10);
      app(id('4'), 'editor_opened', null, null, D - 10);
      const ours = '038a0000-0000-4000-8000-000000000000';
      who(ours, 1, 'LU', 'desktop', 'windows', 'chrome', 'en');
      app(ours, 'app_first_open', 'direct', '/');
      app(ours, 'editor_opened');
      const out = execFileSync(process.execPath, ['tools/visitors-report.mjs', '--sql', '--days', '3', '--until', new Date(D * 86400000).toISOString().slice(0, 10), '--exclude', '038a'], { encoding: 'utf8' });
      const tables = out.trim().split('\n').map((statement) => rdb.prepare(statement).all());
      const row = (t, key, value) => tables[t].find((r) => r[key] === value) ?? {};
      check(tables.length === 15, 'the report asks fifteen questions, and each runs on these tables');
      check(JSON.stringify(tables[0]) === '[{"site_page_views":3,"arrivals_on_the_site":2,"new_web_app_browsers":1,"crawlers_and_automated":2}]', 'report: people only, the period only, our own test browser left out');
      check(JSON.stringify(tables[1]) === '[{"came_from":"ref:chatgpt.com","arrivals":1},{"came_from":"ref:google.com","arrivals":1}]', 'report: where arrivals came from, without moves between our own pages');
      const [buy, maker, upload] = ['/buy/', '/floor-plan-maker/', '/upload-floor-plan-free/'].map((page) => row(2, 'page', page));
      check(tables[2].length === 3 && buy.page_views === 1 && buy.pay_tap === 1 && buy.to_app === 0 && buy.to_buy_page === 0, 'report: a tap that starts the checkout has its own column');
      check(maker.to_store === 1 && maker.to_app === 0, 'report: an App Store tap is not a tap to the app');
      check(upload.to_app === 1 && upload.stayed_10s === 1 && upload.stayed_1min === 0 && upload.page_views === 1, 'report: time on a page and taps to the app, per page');
      const [br, de] = ['BR', 'DE'].map((country) => row(3, 'country', country));
      check(tables[3].length === 3 && br.page_views === 1 && br.arrivals === 1 && br.stayed_30s === 1 && br.to_app === 1 && de.arrivals === 0 && de.to_buy === 1 && de.to_app === 0, 'report: site page views by country');
      check(row(4, 'device', 'mobile / ios').page_views === 2 && row(5, 'browser', 'safari').page_views === 2 && row(6, 'language', 'pt').page_views === 1 && tables[6].length === 3, 'report: site page views by device, browser and language');
      check(JSON.stringify(tables[7]) === '[{"arrived_on":"/upload-floor-plan-free/","first_opens":1,"editor":1,"saw_3d":1,"stayed_3min":1,"pro_screen":1,"buy_tap":1,"paid":1}]', 'report: what web app browsers did, by the page they arrived on');
      check(JSON.stringify(tables[8]) === '[{"country":"DE","browsers":1,"editor":1,"saw_3d":1,"stayed_3min":1,"pro_screen":1,"buy_tap":1,"paid":1},{"country":"FR","browsers":1,"editor":1,"saw_3d":0,"stayed_3min":0,"pro_screen":1,"buy_tap":0,"paid":0}]',
        'report: the browsers that used the web app in the period by country: a returning one too, with what it did in the period only; no automated ones, no page views, nobody who stayed away');
      check(JSON.stringify(tables[9].map((r) => [r.device, r.browsers])) === '[["desktop / macos",1],["desktop / windows",1]]' && JSON.stringify(tables[10].map((r) => [r.browser, r.browsers, r.editor])) === '[["chrome",1,1],["safari",1,1]]'
        && JSON.stringify(tables[11].map((r) => [r.language, r.browsers, r.paid])) === '[["de",1,1],["fr",1,0]]', 'report: the same browsers by device, browser and language');
      check(JSON.stringify(tables[12]) === '[{"on_screen_for":"s10","browsers":1},{"on_screen_for":"m1","browsers":1},{"on_screen_for":"m3","browsers":1}]', 'report: time in the web app, in order');
      check(JSON.stringify(tables[13]) === '[{"kind":"automated browser","ids":1,"app_events":1},{"kind":"crawler or script","ids":1,"app_events":0}]', 'report: who was left out');
      const sum = (key) => tables[14].reduce((total, r) => total + r[key], 0);
      check(tables[14].length >= 1 && tables[14].every((r) => Number.isInteger(r.day) && r.day <= D && r.day > D - 3) && sum('page_views') === 3 && sum('arrivals') === 2 && sum('to_app') === 1,
        'report: page views per day add up to the totals');
    }
  }
  console.log(`hd-events: ${checks} checks passed`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
