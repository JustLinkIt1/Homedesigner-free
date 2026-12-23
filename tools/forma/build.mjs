// Builds one forma model: all its parts in one .glb, plus a four-view preview .png.
//
//   npm install --no-save --ignore-scripts forma-3d@0.4.3     (GPL-3.0-or-later: a build tool only, never shipped)
//   node tools/forma/build.mjs tools/forma/<name>.forma tools/forma/build
//
// Then tools/blender/forma_finish.py gives the parts our textures and writes public/models.
import { readFile, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { loadForma } from 'forma-3d';
const [file, out] = process.argv.slice(2);
const engine = await loadForma();
const s = engine.createSession();
const obs = s.eval(await readFile(file, 'utf-8'), { dialect: 'pipe', strict: true });
const name = basename(file).replace(/\.forma$/, '');
await writeFile(join(out, name + '.glb'), s.exportSceneBytes());
await writeFile(join(out, name + '.png'), s.exportScenePngBytes(720));
const parts = obs?.parts ?? {};
let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9], tris = 0, bad = [];
for (const [k, p] of Object.entries(parts)) { tris += p.tris; for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], p.bbox_min[i]); hi[i] = Math.max(hi[i], p.bbox_max[i]); } if (!p.watertight) bad.push(k); }
console.log(name, 'parts', Object.keys(parts).length, 'tris', tris, 'size', hi.map((v, i) => +(v - lo[i]).toFixed(3)).join(' x '), 'z0', +lo[2].toFixed(3), bad.length ? 'NOT WATERTIGHT: ' + bad : 'ok');
