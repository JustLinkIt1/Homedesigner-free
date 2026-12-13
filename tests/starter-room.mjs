// node tests/starter-room.mjs
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { initial, encodeRoom, decodeRoom, fits, inch } from '../site/assets/room-layout.js';
import { KITCHEN_LAYOUTS } from '../scripts/kitchen-layouts-data.mjs';
import { readFileSync } from 'node:fs';

const bundle = await build({
  stdin: { contents: "export {starterPlan} from './src/lib/starterPlan'; export {blueprintToSnapshot} from './src/lib/aiPlan';", resolveDir: process.cwd() },
  bundle: true, write: false, format: 'esm', platform: 'node',
  define: { 'import.meta.env.BASE_URL': '"/app/"' },
});
const { starterPlan, blueprintToSnapshot } = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
function open(hash) {
  const { plan, furniture } = starterPlan(hash);
  assert(plan.blueprint.furnished);
  const snap = blueprintToSnapshot(plan.blueprint, { allowPro: false, groundFurniture: furniture });
  assert.equal(snap.furniture.length, furniture.length);
  assert.deepEqual(snap.floorGeom[snap.activeFloorId].furniture, furniture);
  return snap;
}

for (const kind of ['bedroom','living']) {
  for (const imperial of [true,false]) {
    const room = initial(kind,imperial);
    assert.deepEqual(decodeRoom(encodeRoom(room)),room);
    const snap = open('#room=' + encodeRoom(room));
    const thickness = snap.walls[0].thickness;
    assert.equal(snap.rooms[0].points[2].x,room.width + thickness);
    assert.equal(snap.rooms[0].points[2].y,room.depth + thickness);
    assert.equal(snap.openings.length,1);
    assert.equal(snap.openings[0].width,32*inch);
    room.pieces.forEach((p,i) => {
      const item = snap.furniture[i];
      assert.deepEqual(item.position,{x:p.x+thickness/2,y:p.y+thickness/2});
      for (const field of ['width','depth','rotation','type']) assert.equal(item[field],p[field]);
    });
  }
  for (let gap=12;gap<=42;gap++) {
    const room = initial(kind,true,gap);
    assert(fits(room));
    assert.deepEqual(decodeRoom(encodeRoom(room)),room);
  }
}
const room = initial('bedroom',true);
Object.assign(room.pieces[0],{ x:163,y:98,width:155,depth:200,rotation:90 });
assert.equal(open('#room='+encodeRoom(room)).furniture[0].rotation,90);
for (const edit of [{x:-2},{width:0},{y:NaN},{rotation:91},{x:299},{x:105,y:260},{x:Infinity},{width:520}]) {
  const invalid = structuredClone(room);
  Object.assign(invalid.pieces[0],edit);
  assert.equal(starterPlan('#room='+encodeRoom(invalid)), null);
}
for (const hash of ['#room=','#kitchen=constructor','#room=v1,office,cm,1,1','#room='+encodeRoom(room)+',1','#room='+'0'.repeat(500)]) {
  assert.equal(starterPlan(hash),null);
}
for (const {slug} of KITCHEN_LAYOUTS) {
  const sample = JSON.parse(readFileSync('tools/kitchen-layouts/render/'+slug+'.json'));
  const snap = open('#kitchen='+slug);
  assert.deepEqual(snap.furniture.map(({type,rotation,position}) => ({type,rotation,...position})),sample.furniture);
  assert.equal(snap.openings.length,sample.floors[0].openings.length);
}
console.log('Room guides, placement, units, invalid links and all five furnished kitchen fixtures passed.');
