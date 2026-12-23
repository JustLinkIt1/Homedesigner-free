// node tests/starter-room.mjs
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { initial, encodeRoom, decodeRoom, fits, inch } from '../site/assets/room-layout.js';
import { KITCHEN_LAYOUTS } from '../scripts/kitchen-layouts-data.mjs';
import { readFileSync } from 'node:fs';

const bundle = await build({
  stdin: { contents: `
    export { starterPlan } from './src/lib/starterPlan';
    export { blueprintToSnapshot } from './src/lib/aiPlan';
    export { kitchenFaces } from './src/lib/kitchenDrawing';
    export { kitchenSheets, sheetSvg } from './src/lib/kitchenSheets';
    export { isolateRoom } from './src/lib/roomPlanner';
    export { unitLayout } from './src/lib/kitchenUnits';
  `, resolveDir: process.cwd() },
  external: ['jspdf'],
  bundle: true, write: false, format: 'esm', platform: 'node',
  define: { 'import.meta.env.BASE_URL': '"/app/"' },
});
const { starterPlan, blueprintToSnapshot, kitchenFaces, kitchenSheets, sheetSvg, isolateRoom, unitLayout } =
  await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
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
  for (const [i, { x, y, ...details }] of sample.furniture.entries()) {
    const actual = snap.furniture[i];
    assert.deepEqual(actual.position, { x, y });
    for (const [key, value] of Object.entries(details)) assert.equal(actual[key], value);
  }
  assert(snap.furniture.some(f => f.type === 'wall_cabinet' && f.underLight));
  assert(snap.furniture.some(f => f.type === 'elec_socket_double'));
  const geom = isolateRoom(snap.rooms[0], snap);
  const faces = kitchenFaces(geom);
  const pieces = faces.flatMap(f => f.pieces);
  assert.equal(pieces.filter(p=>!p.returnArm).length,snap.furniture.length);
  for (const corner of pieces.filter(p=>!p.returnArm && p.item.type==='kitchen_upper_corner'))
    assert(pieces.some(p=>p.returnArm && p.code===corner.code));
  assert(pieces.some(p=>['kitchen_wall_microwave','kitchen_oven_tower'].includes(p.item.type)));
  assert(pieces.some(p=>p.item.type==='kitchen_fridge_tall'));
  const hob = p=>p.item.type==='stove'||p.item.type==='kitchen_hob_induction';
  const cooking = faces.find(f=>f.pieces.some(hob));
  const hood = cooking.pieces.find(p=>p.item.integratedHood);
  const stove = cooking.pieces.find(hob);
  assert.equal(hood.x,stove.x);
  assert.equal(hood.item.width,stove.item.width);
  assert(hood.bottom>stove.item.height);
  const washing = faces.find(f=>f.pieces.some(p=>p.item.type==='kitchen_sink'));
  const sink = washing.pieces.find(p=>p.item.type==='kitchen_sink');
  const dw = washing.pieces.find(p=>p.item.type==='dishwasher');
  assert.equal(Math.abs(dw.x-sink.x),(dw.item.width+sink.item.width)/2);
  if (slug!=='galley-kitchen') {
    let end = 0;
    for (const {x,item} of washing.pieces.filter(p=>p.bottom===0).sort((a,b)=>a.x-b.x)) {
      assert.equal(x-item.width/2,end);
      end += item.width;
    }
    assert.equal(end,washing.width);
  }
  const sheets = kitchenSheets(faces,'metric');
  assert.equal(sheets.length, 1 + faces.filter(f=>f.pieces.length).length);
  const svg = sheetSvg(sheets);
  for(const label of ['Extractor','Dishwasher','Built-in FF','Under-cabinet LED','E1','115']) assert(svg.includes(label));
  assert(!/NaN|Infinity|undefined/.test(svg));
  assert(sheetSvg(kitchenSheets(faces,'imperial')).includes('INCHES'));
  if (slug==='u-shaped-kitchen') {
    assert.equal(washing.width,288);
    const outlet = washing.pieces.find(p=>p.code==='E1');
    outlet.item.position.x+=10;
    outlet.item.elevation+=5;
    const edited = sheetSvg(kitchenSheets(kitchenFaces(geom),'metric'));
    assert(edited.includes('64 / 120'));
    assert(!edited.includes('54 / 115'));
    geom.rooms[0].points.reverse();
    assert.equal(sheetSvg(kitchenSheets(kitchenFaces(geom),'metric')),edited);
  }
  assert.equal(snap.openings.length,sample.floors[0].openings.length);
}
const upper = unitLayout('wall_cabinet',0.6,0.35,0.4,'bar');
const hood = unitLayout('wall_cabinet',0.6,0.35,0.4,'bar',true);
assert(hood.handles.length>upper.handles.length);
console.log('Room guides, placement, units, invalid links, fitted kitchens and dimensioned drawings passed.');
