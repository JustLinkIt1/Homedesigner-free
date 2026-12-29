import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const source = readFileSync(join(process.cwd(), 'src', 'lib', 'introPref.ts'), 'utf8')
  .replace(/export /g, '')
  .replace(/: boolean/g, '')
  .replace(/: void/g, '');
const store = new Map();
globalThis.localStorage = {
  getItem: (key) => store.get(key) ?? null,
  setItem: (key, value) => store.set(key, String(value)),
};
const api = new Function(`${source}; return { introEnabled, setIntroEnabled };`)();
let failures = 0;
const check = (name, ok) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
  if (!ok) failures++;
};
check('intro: a fresh install does not play it', !api.introEnabled());
api.setIntroEnabled(true);
check('intro: Settings can switch it on', api.introEnabled());
api.setIntroEnabled(false);
check('intro: Settings can switch it off again', !api.introEnabled());
const start = readFileSync(join(process.cwd(), 'src', 'lib', 'introStart.ts'), 'utf8');
check('intro: nothing else decides about playing or fetching it', start.includes('if (!introEnabled()) return false;') && start.includes('if (!introDue()) return;'));

const app = readFileSync(join(process.cwd(), 'src', 'App.tsx'), 'utf8');
check('startup: 3D preloads without a hidden canvas',
  app.includes('const Scene3D = lazy(loadScene3D)') && app.includes('void loadScene3D().catch('));
if (failures) process.exit(1);
