#!/usr/bin/env node
// Owner page preview data. Builds the owner dashboard's body with the worker's own code
// (workers/design-sync/src/owner.ts), reading the live database through wrangler, and writes it
// to owner-demo.json.local in the project folder. The dev server then shows it at /?owner&demo
// without the owner's sign-in (that switch does not exist in a build). It is also a quick way to
// read every number the owner page shows: the file is plain JSON.
//
//   node tools/owner-preview.mjs [--hours 24 | --days 7] [--snapshot snapshot.json] [--out file]
//
// --snapshot  what the PC uploads, for example from `python tools/owner-snapshot.py > snapshot.json`
//             (a dry run: nothing is sent). Without it the page says the PC has not uploaded yet.
// --hours 24  the last 24 hours, hour by hour (what the page opens with).
// --days      whole UTC days instead, 1 to 90 (7 when neither is given).
//
// Read only: every statement must be one SELECT; anything else is refused before it is sent.
// Totals only, like the page itself. The output holds real business numbers: *.local is
// git-ignored, so keep it out of commits and posts.
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const WORKER = join(ROOT, 'workers/design-sync');
const DB = 'homedesigner-community';
/** Statements of one tick travel together, in pieces that fit a Windows command line. */
const CHUNK = 12000;

/** Puts bound values into the statement: wrangler's --command takes no parameters. Numbers and text only. */
export function inline(sql, args = []) {
  let out = '';
  let i = 0;
  let used = 0;
  while (i < sql.length) {
    const ch = sql[i];
    if (ch === "'") { // a quoted string is copied whole: a ? inside it is text
      let j = i + 1;
      while (j < sql.length) {
        if (sql[j] === "'" && sql[j + 1] === "'") j += 2;
        else if (sql[j] === "'") break;
        else j++;
      }
      out += sql.slice(i, j + 1);
      i = j + 1;
    } else if (ch === '?') {
      if (used >= args.length) throw new Error(`the statement wants more than the ${args.length} values given`);
      const value = args[used++];
      if (typeof value === 'number' && Number.isFinite(value)) out += String(value);
      else if (typeof value === 'string') out += `'${value.replace(/'/g, "''")}'`;
      else throw new Error('only numbers and text can be bound');
      i++;
    } else {
      out += ch;
      i++;
    }
  }
  if (used !== args.length) throw new Error(`${args.length} values given, ${used} used`);
  return out.trim().replace(/;+\s*$/, '');
}

/**
 * True for one SELECT (or WITH ... SELECT) and nothing that could write.
 *
 * Text in single quotes is not looked at. Anything else that could hide a word
 * from this check is refused outright: a comment, a name in double quotes,
 * backticks or square brackets (a quote mark inside one would also fool the
 * line that takes the quoted text out), and quoted text that never ends. What
 * is left is plain SQL in which every word can be read, and none of them may
 * be a word that changes the database. The worker's own statements use none of
 * these (tests/owner-dashboard.mjs runs every one of them through here).
 */
export function readOnly(sql) {
  if (typeof sql !== 'string') return false;
  const bare = sql.replace(/'(?:[^']|'')*'/g, "''");
  if (/["`[\]]|--|\/\*/.test(bare)) return false;
  if (bare.replace(/''/g, '').includes("'")) return false;
  return /^\s*(SELECT|WITH)\b/i.test(bare)
    && !bare.includes(';')
    && !/\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|ATTACH|DETACH|PRAGMA|VACUUM|REINDEX)\b/i.test(bare)
    && !/\bREPLACE\s+INTO\b/i.test(bare);
}

function option(name) {
  const at = process.argv.indexOf(`--${name}`);
  return at > 0 ? process.argv[at + 1] : undefined;
}

async function main() {
  if (process.argv.includes('--help') || process.argv.includes('-h')) {
    console.log('node tools/owner-preview.mjs [--hours 24 | --days 7] [--snapshot snapshot.json] [--out file]\nThen: npm run dev, and open /?owner&demo');
    return;
  }
  const require = createRequire(join(ROOT, 'package.json'));
  const ts = require('typescript');
  const wranglerBin = join(WORKER, 'node_modules/wrangler/bin/wrangler.js');
  const outPath = resolve(option('out') ?? join(ROOT, 'owner-demo.json.local'));
  const snapshotPath = option('snapshot');
  const days = option('days') === undefined ? undefined : Number(option('days'));
  if (days !== undefined && !(Number.isInteger(days) && days >= 1 && days <= 90)) throw new Error('--days takes a whole number from 1 to 90');

  const hours = option('hours') === undefined ? undefined : Number(option('hours'));
  if (hours !== undefined && (hours !== 24 || days !== undefined)) throw new Error('--hours takes 24, and not together with --days');

  let calls = 0;
  const wrangler = (command) => new Promise((done, fail) => {
    calls++;
    execFile(process.execPath, [wranglerBin, 'd1', 'execute', DB, '--remote', '--json', '--command', command],
      { cwd: WORKER, maxBuffer: 64 * 1024 * 1024, windowsHide: true }, (err, stdout, stderr) => {
        if (err) return fail(new Error(String(stdout || stderr || err.message).slice(0, 400)));
        try { done(JSON.parse(stdout)); } catch { fail(new Error(`unreadable answer: ${stdout.slice(0, 200)}`)); }
      });
  });

  let pending = [];
  let timer = null;
  async function flush() {
    const batch = pending;
    pending = [];
    timer = null;
    const chunks = [[]];
    let size = 0;
    for (const item of batch) {
      if (size + item.sql.length > CHUNK && chunks[chunks.length - 1].length) { chunks.push([]); size = 0; }
      chunks[chunks.length - 1].push(item);
      size += item.sql.length + 2;
    }
    for (const chunk of chunks) {
      try {
        const answer = await wrangler(chunk.map((item) => item.sql).join(';\n'));
        if (!Array.isArray(answer) || answer.length !== chunk.length) throw new Error(`asked ${chunk.length} statements, got ${Array.isArray(answer) ? answer.length : 'no'} answers`);
        chunk.forEach((item, i) => item.done(answer[i].results ?? []));
      } catch (first) {
        if (chunk.length === 1) { chunk[0].fail(first); continue; }
        for (const item of chunk) { // one bad statement must not sink the rest
          try { item.done((await wrangler(item.sql))[0]?.results ?? []); } catch (error) { item.fail(error); }
        }
      }
    }
  }
  const ask = (sql) => {
    if (!readOnly(sql)) return Promise.reject(new Error(`read only: refused ${sql.slice(0, 80)}`));
    return new Promise((done, fail) => {
      pending.push({ sql, done, fail });
      if (!timer) timer = setTimeout(flush, 0);
    });
  };
  // The small part of D1 that owner.ts uses.
  const db = {
    prepare(query) {
      const bound = (args) => ({
        all: async () => ({ results: await ask(inline(query, args)) }),
        first: async () => (await ask(inline(query, args)))[0] ?? null,
      });
      return { bind: (...args) => bound(args), ...bound([]) };
    },
  };

  let stored = null;
  if (snapshotPath) {
    const snapshot = JSON.parse(readFileSync(resolve(snapshotPath), 'utf8').replace(/^\uFEFF/, ''));
    stored = JSON.stringify({ asOf: snapshot.generatedAt ?? new Date().toISOString(), data: snapshot });
  }
  const bucket = { get: async () => (stored === null ? null : { text: async () => stored }) };

  const dir = mkdtempSync(join(tmpdir(), 'owner-preview-'));
  try {
    for (const name of ['stripe', 'visitor-report', 'design-chat-limits', 'owner']) {
      const src = readFileSync(join(WORKER, `src/${name}.ts`), 'utf8').replace(/from '\.\/(\w[\w-]*)'/g, "from './$1.mjs'");
      writeFileSync(join(dir, `${name}.mjs`), ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } }).outputText);
    }
    const owner = await import(pathToFileURL(join(dir, 'owner.mjs')).href);
    const body = await owner.buildOwnerDashboard({ db, bucket, visitorDays: days, hours });
    const text = JSON.stringify(body);
    writeFileSync(outPath, text);
    const visitors = body.visitors;
    const visitorsLine = !visitors ? 'no visitor block' : visitors.error ? `visitors FAILED: ${visitors.error}` : `visitor tables ${Object.keys(visitors.tables).length}`;
    console.log(`${outPath}: ${text.length} bytes, ${calls} database calls, ${visitorsLine}, PC upload ${body.snapshot?.asOf ?? 'none'}`);
    console.log('Now: npm run dev, and open /?owner&demo');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}
