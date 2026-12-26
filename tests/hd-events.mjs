// POST /v1/events handler against the real migration in SQLite.
//
//   node tests/hd-events.mjs
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import ts from 'typescript';

const dir = mkdtempSync(join(process.cwd(), 'workers/design-sync/.hd-events-'));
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
  check(HD_EVENT_NAMES.size === 20 && HD_EVENT_NAMES.has('import_step') && HD_EVENT_NAMES.has('import_edits') && HD_EVENT_NAMES.has('view_exploded') && HD_EVENT_NAMES.has('pro_checkout') && HD_EVENT_NAMES.has('export') && HD_EVENT_NAMES.has('home') && HD_EVENT_NAMES.has('pro_buy_tap') && HD_EVENT_NAMES.has('pro_shown_after_purchase'), 'twenty event names (import_step since 1.23.18, import_edits since 26 Dec 2026, pro_buy_tap and pro_shown_after_purchase since 12314, view_exploded since the exploded view), pro_checkout among them');
  check(HD_EVENT_DETAILS.view_exploded.size === 5 && ['floors:1', 'floors:2', 'floors:3', 'floors:4', 'floors:5plus'].every((d) => HD_EVENT_DETAILS.view_exploded.has(d)), 'view_exploded allows exactly floors:1..4 and floors:5plus');
  // HD 12314: pro_buy_tap, the web Buy / Continue tap, carries only the wall (lowercase) or other.
  {
    const walls = ['projects:new', 'projects:import', 'projects:sample', 'projects:duplicate', 'multifloor:add', 'multifloor:clone', 'multifloor:aiplan',
      'pdfexport:pdf', 'pdfexport:dxf', 'pdfexport:ifc', 'catalog:item', 'catalog:opening', 'catalog:appliance', 'catalog:uppers', 'catalog:corner',
      'cleanexport:saved', 'cleanexport:render', 'aiplans:short', '3d_exit', 'feed', 'multifloor', 'pdfexport', 'catalog', 'projects', 'airender', 'cleanexport', 'voicetour', 'aiplans',
      'direct', 'other'];
    check([...HD_EVENT_DETAILS.pro_buy_tap].sort().join() === [...walls].sort().join(), 'pro_buy_tap allows exactly the 30 wall slugs');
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
  for (const stage of ['signin_click', 'signin_ok', 'checkout_open', 'paid', 'cancel']) {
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
    'pdfExport:pdf', 'pdfExport:dxf', 'pdfExport:ifc', 'catalog:item', 'catalog:opening', 'catalog:appliance', 'catalog:uppers', 'catalog:corner',
    'cleanExport:saved', 'cleanExport:render', 'aiPlans:short', '3d_exit', 'feed', 'multiFloor', 'pdfExport', 'catalog', 'projects', 'aiRender', 'cleanExport', 'voiceTour', 'aiPlans',
    'direct'];
  const wallDetails = [
    'buy_tap', // old apps (before part 58)
    ...wallFrom.map((f) => `buy_tap:${f.toLowerCase()}`), 'buy_tap:other',
    'replace:projects:new', 'replace:projects:import',
    'delete_shown:projects:new', 'delete_shown:projects:import', 'delete_tap:projects:new', 'delete_tap:projects:import', 'delete_confirm:projects:new', 'delete_confirm:projects:import',
    ...[-3, -2, -1, 0, 2, 3, 4, 5, 6, 7, 8, 12].map((n) => `billing_error:${n}`),
    ...['in_progress', 'no_product', 'no_offer', 'no_purchase', 'timeout', 'store_timeout', 'other'].map((s) => `billing_error:${s}`),
    ...['projects:new', 'projects:import', 'projects:sample', 'projects:duplicate', 'multiFloor:add', 'multiFloor:clone', 'multiFloor:aiPlan',
      'pdfExport:pdf', 'pdfExport:dxf', 'pdfExport:ifc', 'catalog:item', 'catalog:opening', 'catalog:appliance', 'catalog:uppers', 'catalog:corner',
      'cleanExport:saved', 'cleanExport:render', 'aiPlans:short', '3d_exit', 'feed', 'multiFloor', 'pdfExport', 'catalog', 'projects', 'aiRender', 'cleanExport', 'voiceTour', 'aiPlans',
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
  wallDetails.push(...retryDetails, 'open_play_store', 'buy_ready:cached', 'buy_ready:loading', 'buy_ready:none'); // 1.23.15, 1.23.17
  check(wallDetails.filter((d) => d.startsWith('sheet:')).length === 30, 'sheet:<wall> mirrors the 30 buy_tap walls');
  // 25 Dec 2026: the App Store's errors by name. The iPhone does not repeat, so no try count.
  wallDetails.push(...['apple_network', 'apple_unavailable', 'apple_not_found', 'apple_not_entitled', 'apple_not_allowed', 'apple_unverified', 'apple_system', 'apple_store', 'apple_rejected', 'apple_unknown'].map((s) => `billing_error:${s}`));
  check([...HD_EVENT_DETAILS.pro_wall_action].sort().join() === [...wallDetails].sort().join(), 'pro_wall_action allows exactly the 332 details (feed wall since 1.22.95, blocked/api_v3 since 1.22.95, delete choice since 1.23.10, close since cycle 701, network stage since 1.23.11, try count and rescues since 1.23.13)');
  check([...HD_EVENT_DETAILS.pro_wall_action, ...HD_EVENT_DETAILS.ai_points].every((d) => !/cancel|paid|success|pending|bought|purchased|refund|price|pro_lifetime|monthly|yearly/.test(d)),
    'no pro_wall_action or ai_points detail names a cancel, a purchase result, a plan or a price');
  {
    // 319 details are more than one install may send in a day (60): use six.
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
  console.log(`hd-events: ${checks} checks passed`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
