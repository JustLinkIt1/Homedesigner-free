// The feature homes at the top of Templates: every picture is there in both
// themes, every texture ships with the app, every storey passes "Check plan",
// and the numbers on the card match the drawing. Pure logic, no browser.
//
//   node tests/showcase.mjs
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { removeAtExit } from './temp-dir.mjs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = process.cwd();
const dir = mkdtempSync(join(tmpdir(), 'hd-showcase-'));
removeAtExit(dir);
const src = root.replaceAll('\\', '/');
const entry = join(root, '.showcase-entry.tmp.ts');
writeFileSync(entry, `export { checkPlan } from '${src}/src/lib/planCheck.ts';\nexport { SHOWCASE } from '${src}/src/data/showcase.ts';`);
const bundle = join(dir, 'app.mjs');
try {
  await build({ entryPoints: [entry], bundle: true, format: 'esm', platform: 'node', define: { 'import.meta.env.BASE_URL': '"/"' }, outfile: bundle, logLevel: 'silent' });
} finally {
  rmSync(entry, { force: true });
}
const { checkPlan, SHOWCASE } = await import(pathToFileURL(bundle).href);

let failed = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : ` -- ${detail}`}`);
  if (!ok) failed++;
};
const area = (pts) => Math.abs(pts.reduce((s, p, i) => { const q = pts[(i + 1) % pts.length]; return s + p.x * q.y - q.x * p.y; }, 0)) / 20000;

check('there are four feature homes, each with its own id', SHOWCASE.length === 4 && new Set(SHOWCASE.map((h) => h.id)).size === 4);
for (const h of SHOWCASE) {
  const files = [h.cover, h.hero, ...h.pics.map((p) => p.file)].flatMap((f) => (f.includes('{theme}') ? ['light', 'dark'].map((t) => f.replace('{theme}', t)) : [f]));
  const gone = files.filter((f) => !existsSync(join(root, 'public/showcase', `${f}.webp`)));
  check(`${h.id}: every picture is there`, gone.length === 0, gone.join(' '));

  const d = await h.load();
  const storeys = Object.values(d.floorGeom);
  check(`${h.id}: ${h.floors} floor(s), as the card says`, d.floors.length === h.floors && storeys.length === h.floors);
  const textures = [...new Set(JSON.stringify(d).match(/\/textures\/[\w-]+\.\w+/g) ?? [])];
  const lost = textures.filter((t) => !existsSync(join(root, 'public', t)));
  check(`${h.id}: every texture ships with the app`, lost.length === 0, lost.join(' '));

  const found = storeys.flatMap((g) => checkPlan(g).map((f) => {
    const item = f.target.kind === 'furniture' ? g.furniture.find((x) => x.id === f.target.id) : null;
    if (item && /^rug_/.test(item.type)) return null; // an online rug: this test has no online list to know it lies flat
    return item ? `${f.code}:${item.type}@${Math.round(item.position.x)},${Math.round(item.position.y)}` : `${f.code}:${f.target.kind}`;
  })).filter(Boolean);
  check(`${h.id}: Check plan has nothing to report`, found.length === 0, [...new Set(found)].join(' '));

  const rooms = storeys.flatMap((g) => g.rooms.filter((r) => !r.outdoor));
  const m2 = rooms.reduce((s, r) => s + area(r.points), 0);
  check(`${h.id}: the area on the card fits the drawing`, Math.abs(m2 - h.areaM2) / h.areaM2 < 0.08, `${Math.round(m2)} drawn, ${h.areaM2} on the card`);
  const beds = rooms.filter((r) => /bedroom|kids/i.test(r.name)).length;
  check(`${h.id}: ${h.bedrooms} bedrooms, as the card says`, beds === h.bedrooms, String(beds));

  // A row of kitchen units has no gaps: neighbours along one wall touch.
  const RUN = /^(counter|kitchen_(sink|range_gas|hob_\w+|larder|fridge_tall|oven_tower)|dishwasher)$/;
  const gaps = [];
  for (const g of storeys) {
    const units = g.furniture.filter((f) => RUN.test(f.type));
    for (const rot of [0, 90, 180, 270]) {
      const row = units.filter((f) => f.rotation === rot && !g.furniture.some((i) => /island/.test(i.type) && Math.hypot(i.position.x - f.position.x, i.position.y - f.position.y) < 60));
      const along = rot % 180 === 0 ? 'x' : 'y';
      row.sort((a, b) => a.position[along] - b.position[along]);
      row.slice(1).forEach((f, i) => { const p = row[i]; const gap = f.position[along] - f.width / 2 - p.position[along] - p.width / 2; if (gap > 2) gaps.push(`${p.type}/${f.type} ${Math.round(gap)} cm`); });
    }
  }
  check(`${h.id}: the kitchen units stand side by side`, gaps.length === 0, gaps.join(', '));
}
for (const l of ['nordic', 'garden']) check(`${l}: small enough to ship`, readFileSync(join(root, `src/data/showcase/${l}.json`)).length < 90_000);

// A German visitor must not read "Laundry" on the plan.
const names = new Set();
const collect = (o) => {
  if (Array.isArray(o)) o.forEach(collect);
  else if (o && typeof o === 'object') {
    if (Array.isArray(o.rooms)) for (const r of o.rooms) if (r?.name) names.add(r.name);
    Object.values(o).forEach(collect);
  }
};
for (const f of readdirSync(join(root, 'src/data/showcase'))) if (f.endsWith('.json')) collect(JSON.parse(readFileSync(join(root, 'src/data/showcase', f), 'utf8')));
check('the feature homes have named rooms', names.size > 30, String(names.size));
for (const f of readdirSync(join(root, 'src/locales'))) {
  if (f === 'index.ts') continue;
  const text = readFileSync(join(root, 'src/locales', f), 'utf8');
  const missing = [...names].filter((n) => !text.includes(`'${n}':`) && !text.includes(`"${n}":`) && !text.includes(`\n  ${n}:`));
  check(`${f}: every room name is translated`, !missing.length, missing.join(', '));
}

console.log(failed ? `\n${failed} failed` : '\nFeature homes passed');
process.exit(failed ? 1 : 0);
