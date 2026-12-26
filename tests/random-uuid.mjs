// The id behind sign-in and the install id, also where crypto.randomUUID() is missing.
//   node tests/random-uuid.mjs
import { readFileSync } from 'node:fs';
import { build } from 'esbuild';

const { outputFiles } = await build({ entryPoints: ['src/lib/randomUuid.ts'], bundle: true, format: 'esm', write: false });
const { randomUuid } = await import(`data:text/javascript,${encodeURIComponent(outputFiles[0].text)}`);
let failures = 0;
const check = (name, ok) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`); if (!ok) failures++; };
const V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const real = globalThis.crypto;
const use = (value) => Object.defineProperty(globalThis, 'crypto', { value, configurable: true });
check('a current browser: its own id', V4.test(randomUuid()));
let asked = 0;
const old = { getRandomValues: (a) => { asked += a.length; return real.getRandomValues(a); } };
use(old);
const random = Math.random; Math.random = () => { throw new Error('guessable'); };
const ids = Array.from({ length: 200 }, () => randomUuid());
check('an older one: the same shape, 16 random bytes each, never Math.random', ids.every((id) => V4.test(id)) && asked === 3200);
check('all different', new Set(ids).size === 200);
use({ ...old, randomUUID: () => { throw new Error('not here'); } });
check('one that has it and refuses: the same way out', V4.test(randomUuid()));
Math.random = random; use(real);
const google = readFileSync('src/lib/googleAuth.ts', 'utf8');
check('sign-in uses it', google.includes('const nonce = randomUuid()') && !google.includes('crypto.randomUUID('));
if (failures) process.exit(1);
console.log('\nRANDOM UUID: all green');
