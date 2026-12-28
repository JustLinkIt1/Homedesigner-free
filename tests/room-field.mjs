// The top-down map that shades rooms in 3D (lib/roomField.ts): distance to the
// walls, what is indoors, and window daylight. Pure module, run in Node.
//
//   node tests/room-field.mjs
import { build } from 'esbuild';
import { removeAtExit } from './temp-dir.mjs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const dir = mkdtempSync(join(tmpdir(), 'hdroomfield-'));
removeAtExit(dir);
let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : ` -- ${detail}`}`);
  if (!ok) failures++;
};
const P = (x, y) => ({ x, y });
const wall = (id, a, b, extra = {}) => ({ id, start: a, end: b, thickness: 20, height: 270, color: '#fff', ...extra });
const room = (id, pts, extra = {}) => ({ id, name: id, points: pts, floorMaterial: 'oak', color: '#eee', ...extra });

try {
  const outfile = join(dir, 'roomField.mjs');
  await build({ entryPoints: ['src/lib/roomField.ts'], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'silent' });
  const { bakeRoomField, roomField, clearRun, inRoom, roomDaylight, daylightAt, FIELD_REACH } = await import(pathToFileURL(outfile).href);

  // Two 4 x 4 m rooms side by side, a window in the far left wall, a doorway between.
  const walls = [
    wall('top', P(0, 0), P(800, 0)), wall('right', P(800, 0), P(800, 400)),
    wall('bottom', P(800, 400), P(0, 400)), wall('left', P(0, 400), P(0, 0)),
    wall('mid', P(400, 0), P(400, 400)),
  ];
  const rooms = [
    room('a', [P(0, 0), P(400, 0), P(400, 400), P(0, 400)]),
    room('b', [P(400, 0), P(800, 0), P(800, 400), P(400, 400)]),
  ];
  const window_ = { id: 'w', wallId: 'left', type: 'window', offset: 0.5, width: 160, height: 130, sill: 90 };
  const door = { id: 'd', wallId: 'mid', type: 'door', style: 'passage', offset: 0.5, width: 100, height: 210, sill: 0 };
  const f = bakeRoomField(walls, [window_, door], rooms);
  const at = (x, z) => {
    const i = Math.floor(((x - f.x) / f.w) * f.width), j = Math.floor(((z - f.z) / f.d) * f.height);
    const k = (j * f.width + i) * 4;
    return { d: (f.data[k] / 255) * FIELD_REACH, light: Math.max(0, f.data[k + 1] / 127.5 - 1), inside: f.data[k + 1] > 100, dx: f.data[k + 2] / 127.5 - 1, dz: f.data[k + 3] / 127.5 - 1 };
  };

  check('the map stays small', f.width <= 321 && f.height <= 321 && f.data.length === f.width * f.height * 4, `${f.width}x${f.height}`);
  check('distance is measured from the wall face', Math.abs(at(2, 0.6).d - 0.5) < 0.09, at(2, 0.6).d.toFixed(2));
  check('zero inside a wall', at(4, 0.7).d === 0);
  check('the middle of a room is in the open', at(2, 2).d === FIELD_REACH);
  check('a doorway is not a wall', at(4, 2).d > 0.3, at(4, 2).d.toFixed(2));
  check('indoors and outdoors are told apart', at(2, 2).inside && at(6, 2).inside && !at(-0.8, 2).inside);
  check('daylight falls off away from the window', at(0.8, 2).light > at(3, 2).light && at(3, 2).light > 0.05);
  check('daylight travels into the room', at(1.5, 2).dx > 0.3 && Math.abs(at(1.5, 2).dz) < 0.1);
  check('a doorway lets some through', at(5, 2).light > 0.02, at(5, 2).light.toFixed(2));
  check('a wall keeps it out', at(4.8, 3.6).light < at(5, 2).light && at(4.8, 3.6).light < at(3, 3.6).light);
  const day = roomDaylight(f, rooms[0].points);
  check('a room knows which side its windows are on', day[0] > 0.1 && Math.abs(day[1]) < 0.05 && day[2] > 0.2, day.map((v) => v.toFixed(2)).join());
  check('and a dim one has less daylight', roomDaylight(f, rooms[1].points)[2] < day[2]);
  check('daylight at a spot points away from the window', daylightAt(f, 1.5, 2)[0] > 0.3 && daylightAt(f, 99, 99)[0] === 0);
  check('inRoom agrees', inRoom(f, 2, 2) && !inRoom(f, -0.8, 2) && !inRoom(f, 99, 99));
  check('a painted shadow stops at the wall', clearRun(f, 6, 2, 1, 0, 9) < 1.95 && clearRun(f, 6, 2, 1, 0, 9) > 1.6, clearRun(f, 6, 2, 1, 0, 9).toFixed(2));
  check('and runs its full length in the open', clearRun(f, 6, 2, 1, 0, 0.5) === 0.5);
  check('no walls, no map', bakeRoomField([], [], rooms) === null);
  check('fences and half walls alone make no map', bakeRoomField([wall('f', P(0, 0), P(300, 0), { kind: 'fence' }), wall('h', P(0, 0), P(300, 0), { halfWall: true })], [], []) === null);
  const same = [window_, door];
  check('the same plan is not baked twice', roomField(walls, same, rooms) === roomField(walls, same, rooms));
  check('nor when an edit hands out new lists of the same walls', roomField(walls, same, rooms) === roomField([...walls], [...same], [...rooms]));
  check('a moved wall is baked again', roomField(walls, same, rooms) !== roomField([{ ...walls[0], start: P(0, 5) }, ...walls.slice(1)], same, rooms));
  // Rooms traced along the inside faces, as a hand-drawn plan has them, and a bay in the left wall.
  const traced = [
    room('a', [P(10, 10), P(390, 10), P(390, 390), P(10, 390)]),
    room('b', [P(410, 10), P(790, 10), P(790, 390), P(410, 390)]),
  ];
  const g = bakeRoomField(walls, [{ ...window_, style: 'bay', width: 200 }, door], traced);
  const inG = (x, z) => g.data[(Math.floor(((z - g.z) / g.d) * g.height) * g.width + Math.floor(((x - g.x) / g.w) * g.width)) * 4 + 1] / 127.5 - 1;
  check('the strip under a doorway is indoors', inG(4, 2) > -0.1, inG(4, 2).toFixed(2));
  check('a bay window is indoors, and lit', inG(-0.4, 2) > 0.3, inG(-0.4, 2).toFixed(2));
  check('beside the bay is not', inG(-0.4, 0.4) < -0.9);
  const zero = bakeRoomField([wall('z', P(5, 5), P(5, 5)), ...walls], [], [room('bad', [P(0, 0)]), ...rooms]);
  check('a zero-length wall and a broken room do no harm', !!zero && zero.data.every(Number.isFinite));
  const big = bakeRoomField([wall('l', P(0, 0), P(20000, 0)), wall('m', P(0, 0), P(0, 9000))], [], []);
  check('a huge plan is capped', big.width <= 321 && big.height <= 321);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
if (failures) { console.error(`${failures} failed`); process.exit(1); }
