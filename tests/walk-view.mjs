// Camera placement on the shipped homes and motion at different refresh rates.
import assert from 'node:assert/strict';
import { removeAtExit } from './temp-dir.mjs';
import { build } from 'esbuild';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const dir = mkdtempSync(join(tmpdir(), 'hd-walk-'));
removeAtExit(dir);
try {
  const outfile = join(dir, 'walk.mjs');
  await build({
    stdin: { contents: `
      export * from './src/lib/walkView';
      export * from './src/lib/roomPlanner';
      export { buildWalkWallSegments } from './src/lib/walkNavigation';
      export { pointInPolygon } from './src/lib/geometry';
      export { SAMPLES } from './src/data/samples';`, resolveDir: process.cwd() },
    define: { 'import.meta.env.BASE_URL': '"/"' },
    bundle: true, format: 'esm', platform: 'node', outfile,
  });
  const { SAMPLES, firstRoom, pointInPolygon, roomView, walkFov, walkObstacles, buildWalkWallSegments,
    approachVelocity, slideFurniture, WALK_SPEED, isolateRoom, paintRoomFace, snapPiece, roomAngle, turnInRoom } = await import(pathToFileURL(outfile).href);

  const points = [{x:0,y:0},{x:400,y:0},{x:400,y:300},{x:0,y:300}];
  const room = {points};
  const wall = { id:'north', start:points[0], end:{x:800,y:0}, thickness:12,
    faceFinishes:[{start:0,end:1,side:-1,color:'green'},{start:0,end:1,side:1,color:'red'}] };
  const paint = paintRoomFace(wall,room,'blue');
  assert.deepEqual(paint.faceFinishes, [wall.faceFinishes[0],
    {start:0,end:0.5,side:1,color:'blue'}, {start:0.5,end:1,side:1,color:'red'}]);
  assert.deepEqual(paintRoomFace(wall,{points:[...points].reverse()},'blue'),paint);
  assert.equal(wall.faceFinishes[1].end,1);
  const geom = isolateRoom(room, { walls: [paint], openings: [0.25,0.75].map(offset=>({wallId:wall.id,offset})),
    furniture:[{position:{x:600,y:150}}] });
  assert.equal(geom.openings.length,1);
  assert.equal(geom.openings[0].offset,0.5);
  assert.equal(geom.openings[0].wallId,geom.walls[0].id);
  assert.deepEqual(geom.walls[0].end,points[1]);
  assert.equal(geom.furniture.length,0);
  assert.deepEqual(geom.walls[0].faceFinishes,[{start:0,end:1,side:1,color:'blue'}]);
  const table = {type:'coffee_table',width:60,depth:60,height:50,rotation:0};
  const occupied = {...geom, furniture:[{...table,id:'first',position:{x:200,y:150}}]};
  assert.deepEqual(snapPiece(occupied,table,{x:245,y:150}),{x:260,y:150});
  assert.deepEqual(snapPiece(occupied,{...table,type:'rug',height:2},{x:200,y:150}),{x:200,y:150});
  const piece = {width:160,depth:60,rotation:0};
  assert.deepEqual(snapPiece(geom,piece,{x:194,y:145}),{x:200,y:150});
  assert.deepEqual(snapPiece(geom,{...piece,rotation:90},{x:330,y:0}),{x:330,y:86});
  assert.equal(snapPiece(geom,{...piece,width:500},{x:200,y:150}),null);
  const notch = {points:[...points.slice(0,3),{x:210,y:300},{x:210,y:100},{x:190,y:100},{x:190,y:300},points[3]]};
  assert.equal(snapPiece({...geom,rooms:[notch]},piece,{x:180,y:200}),null);

  // A room that is not square to the plan (a traced or imported home): pieces
  // snap along its own walls, exactly as they do in the same room drawn square.
  const turn = (deg) => (p) => {
    const r = deg*Math.PI/180;
    return {x:p.x*Math.cos(r)-p.y*Math.sin(r), y:p.x*Math.sin(r)+p.y*Math.cos(r)};
  };
  const tilt = (g, deg) => ({...g,
    rooms: g.rooms.map(r => ({...r, points:r.points.map(turn(deg))})),
    walls: g.walls.map(w => ({...w, start:turn(deg)(w.start), end:turn(deg)(w.end)})),
    furniture: g.furniture.map(f => ({...f, position:turn(deg)(f.position), rotation:f.rotation+deg}))});
  const close = (got, want) => assert.ok(got && Math.hypot(got.x-want.x, got.y-want.y) < 1e-6, JSON.stringify({got, want}));
  assert.equal(roomAngle(points), 0);
  assert.equal(roomAngle(points.map(turn(8))), 8);
  assert.equal(roomAngle(points.map(turn(-20))), -20);
  assert.equal(roomAngle(points.map(turn(50))), -40); // a quarter turn on is the same room
  assert.equal(roomAngle(points.map(turn(0.2))), 0);  // as good as square: left alone
  assert.equal(roomAngle(notch.points.map(turn(8))), 8);
  for (const deg of [8, -20, 33]) {
    const at = turn(deg);
    close(snapPiece(tilt(geom,deg),{...piece,rotation:deg},at({x:194,y:145})), at({x:200,y:150}));
    close(snapPiece(tilt(geom,deg),{...piece,rotation:90+deg},at({x:330,y:0})), at({x:330,y:86}));
    close(snapPiece(tilt(occupied,deg),{...table,rotation:deg},at({x:245,y:150})), at({x:260,y:150}));
    assert.equal(snapPiece(tilt(geom,deg),{...piece,width:500,rotation:deg},at({x:200,y:150})),null);
    assert.equal(snapPiece(tilt({...geom,rooms:[notch]},deg),{...piece,rotation:deg},at({x:180,y:200})),null);
  }
  // Turning counts from the room's angle: the first press squares a piece up.
  assert.equal(turnInRoom(0,8,90), 8);
  assert.equal(turnInRoom(8,8,90), 98);
  assert.equal(turnInRoom(278,8,90), 8);
  assert.equal(turnInRoom(8,8,-15), 353);
  assert.equal(turnInRoom(20,8,15), 23);
  assert.equal(turnInRoom(20,8,-15), 8);
  assert.equal(turnInRoom(270,0,90), 0);
  assert.equal(turnInRoom(0,-20,90), 70);
  // A traced room sits at whatever angle it was traced at, not a round one:
  // a piece set against its walls must still fit (the angle is not rounded off).
  for (const deg of [8.04, 12.37, -20.06]) {
    const at = turn(deg), tilted = tilt(geom, deg), angle = roomAngle(tilted.rooms[0].points);
    assert.ok(Math.abs(angle - deg) < 1e-6, String(angle));
    close(snapPiece(tilted,{...piece,rotation:angle},at({x:194,y:145})), at({x:200,y:150}));
    close(snapPiece(tilted,{...piece,rotation:90+angle},at({x:330,y:0})), at({x:330,y:86}));
    assert.ok(snapPiece({...tilted,walls:[]},{...piece,rotation:angle},at({x:0,y:0})));
  }
  console.log('Room clipping, shared finishes and placement passed');
  assert.equal(firstRoom([]), undefined);
  assert.ok(walkFov(0.5) > walkFov(1.7));
  for (const hz of [24, 30, 60, 120]) {
    let v = 0, distance = 0;
    for (let i = 0; i < hz * 2; i++) {
      v = approachVelocity(v, i < hz ? WALK_SPEED : 0, 1 / hz);
      distance += v / hz;
    }
    assert.equal(v, 0, 'release settles to idle');
    assert.ok(distance > 1.4 && distance < 1.6, 'natural pace at ' + hz + ' Hz');
  }
  const cabinet = walkObstacles([{position:{x:0,y:0},width:200,depth:50,height:200,rotation:90,type:'wardrobe'}]);
  const [x,z] = slideFurniture(0.46, 0, 0.35, 0.08, cabinet);
  assert.ok(x >= 0.409 && Math.abs(z - 0.08) < 0.001, 'slides along rotated wardrobe');
  assert.equal(slideFurniture(0.1, 0, 0.2, 0, cabinet)[0], 0.2, 'can leave a bad start');
  const corner = { points: [[0,0],[400,0],[400,120],[120,120],[120,400],[0,400]].map(([x,y])=>({x,y})) };
  const pose = roomView(corner, [], [], [], []);
  assert.ok(pointInPolygon({x:pose.x*100,y:pose.z*100}, corner.points));
  let count = 0;
  for (const sample of SAMPLES) {
    const home = sample.build();
    for (const geom of Object.values(home.floorGeom)) {
      const room = firstRoom(geom.rooms);
      if (!room) continue;
      if (geom.rooms.some(r => !r.outdoor)) assert.ok(!room.outdoor);
      const spans = buildWalkWallSegments(geom.walls, geom.openings);
      const p = roomView(room, spans, walkObstacles(geom.furniture), geom.walls, geom.openings);
      assert.ok(pointInPolygon({x:p.x*100,y:p.z*100},room.points), sample.id);
      if (sample.id === 'open-plan') console.log(room.name, p);
      count++;
    }
  }
  assert.ok(count > 5);
  console.log('Walk views passed on', count, 'sample floors');
} finally { rmSync(dir, {recursive:true,force:true}); }
