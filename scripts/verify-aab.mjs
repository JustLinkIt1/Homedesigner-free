// Verify a release AAB actually contains what it claims — BOTH halves.
//
// A shipped bug this exists to prevent: `npx cap sync` only COPIES `dist/`, it
// never rebuilds it. So a release built without running `npm run build` first
// gets a correct native wrapper (versionCode/versionName are written into
// build.gradle by sync-version.mjs) wrapped around whatever stale web bundle
// happened to be on disk. Users got a v1.10.0 app reporting itself as a much
// later release, and the checks at the time — reading versionCode and
// versionName out of AndroidManifest — could not see it, because the manifest
// is the half that was always right.
//
//   node scripts/verify-aab.mjs [path/to/app-release.aab]

import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { unzipSync } from 'fflate';

const root = process.cwd();
const aab = process.argv[2]
  ?? join(root, 'android', 'app', 'build', 'outputs', 'bundle', 'release', 'app-release.aab');
const expected = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;

let fails = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : ` — ${detail}`}`);
  if (!ok) fails++;
};

if (!existsSync(aab)) {
  console.error(`No AAB at ${aab}`);
  process.exit(1);
}

// Read the ZIP container in-process. The old verifier shelled out to Unix
// `unzip`, which made every otherwise-valid Windows release fail verification.
const archive = unzipSync(new Uint8Array(readFileSync(aab)));

/** versionCode from the semver, matching scripts/sync-version.mjs. */
const [major, minor, patch] = expected.split('.').map(Number);
const expectedCode = major * 10000 + minor * 100 + patch;

// --- native half: the proto AndroidManifest --------------------------------
const manifestEntry = archive['base/manifest/AndroidManifest.xml'];
const manifest = manifestEntry ? Buffer.from(manifestEntry) : Buffer.alloc(0);
const varint = (n) => {
  const b = [];
  for (;;) {
    const x = n & 0x7f;
    n >>>= 7;
    b.push(x | (n ? 0x80 : 0));
    if (!n) return Buffer.from(b);
  }
};
check(`native versionName is ${expected}`, manifest.includes(Buffer.from(expected)));
check(`native versionCode is ${expectedCode}`, manifest.includes(varint(expectedCode)));

// --- web half: the bundle users actually run -------------------------------
// APP_VERSION is injected by Vite `define` from package.json at BUILD time, so
// the literal appearing here proves when dist/ was built — which is the whole
// point of this script.
const files = Object.keys(archive);
const jsFiles = files
  .filter((f) => f && f.startsWith('base/assets/public/assets/') && f.endsWith('.js'));

check('the AAB contains a web bundle', jsFiles.length > 0, `${jsFiles.length} js files`);

let sawExpected = false;
const strays = new Set();
for (const f of jsFiles) {
  const src = Buffer.from(archive[f]).toString('latin1');
  if (src.includes(`"${expected}"`)) sawExpected = true;
  // Any OTHER app-shaped version literal in the entry chunk is the stale-dist
  // signature. Library versions live in vendor chunks, so only look at index-*.
  if (/\/index-[^/]+\.js$/.test(f)) {
    for (const m of src.matchAll(/"(\d+\.\d+\.\d+)"/g)) {
      if (m[1] !== expected && /^1\.\d{1,2}\.\d{1,2}$/.test(m[1])) strays.add(m[1]);
    }
  }
}
check(`web bundle was built at ${expected}`, sawExpected,
  'dist/ is stale — run `npm run build` before `npx cap sync`');
check('no other app version is baked into the entry chunk', strays.size === 0,
  [...strays].join(', '));

// --- the assets the app loads at runtime -----------------------------------
const glbs = files.filter((f) => /^base\/assets\/public\/models\/.+\.glb$/.test(f)).length;
check('bundled models are present', glbs > 0, `${glbs} .glb`);

// --- the upload signature ----------------------------------------------------
// Play refuses an unsigned bundle ("All uploaded bundles must be signed"), and
// Gradle builds one without a word when android/keystore.properties is missing,
// as it is in a fresh git worktree. That is how the gated 12312 and 12313 AABs
// went unsigned (22 Dec 2026), caught only by Play's refusal at upload.
// jarsigner leaves MANIFEST.MF, a .SF and a signature block in META-INF/.
const signatureBlocks = files.filter((f) => /^META-INF\/[^/]+\.(RSA|DSA|EC)$/i.test(f));
const signatureFiles = files.filter((f) => /^META-INF\/[^/]+\.SF$/i.test(f));
check('the AAB carries an upload signature',
  signatureBlocks.length > 0 && signatureFiles.length > 0 && files.includes('META-INF/MANIFEST.MF'),
  'no jarsigner signature in META-INF/ (android/keystore.properties missing?)');

console.log(fails ? `\nAAB: ${fails} FAILED` : `\nAAB: all green (${expected} / ${expectedCode})`);
process.exit(fails ? 1 : 0);
