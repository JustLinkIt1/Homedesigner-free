// LiDAR room scan -> plan (src/lib/roomScan.ts). A RoomPlan scan of a 4 m x 3 m
// room, turned 30 degrees and moved off the origin the way a real scan comes
// back, with a door, a window and an empty doorway. Bundled with esbuild and
// run in Node.
//
//   node tests/room-scan.mjs
import { build } from 'esbuild';
import { removeAtExit } from './temp-dir.mjs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const dir = mkdtempSync(join(tmpdir(), 'hdroomscan-'));
removeAtExit(dir);
let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok || !detail ? '' : ` -- ${detail}`}`);
  if (!ok) failures++;
};
const near = (a, b, tol) => Math.abs(a - b) <= tol;

try {
  const outfile = join(dir, 'roomScan.mjs');
  await build({ entryPoints: ['src/lib/roomScan.ts'], bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'silent' });
  const M = await import(pathToFileURL(outfile).href);

  // The room in its own frame (metres): x 0..4, z 0..3, walls 2.5 m high,
  // standing on a floor 1.4 m below the phone (RoomPlan's y = 0 is where the
  // phone started, not the floor).
  const floor = -1.4;
  const H = 2.5;
  const turn = (30 * Math.PI) / 180;
  const shift = { x: 7.3, z: -2.1 };
  const place = (x, z) => ({
    x: x * Math.cos(turn) - z * Math.sin(turn) + shift.x,
    z: x * Math.sin(turn) + z * Math.cos(turn) + shift.z,
  });
  const dirOf = (dx, dz) => ({ ax: dx * Math.cos(turn) - dz * Math.sin(turn), az: dx * Math.sin(turn) + dz * Math.cos(turn) });
  const surf = (id, cx, cz, dx, dz, w, h, yCentre, parent) => {
    const c = place(cx, cz);
    const d = dirOf(dx, dz);
    return { id, x: c.x, y: yCentre, z: c.z, ax: d.ax, az: d.az, w, h, ...(parent ? { parent } : {}) };
  };
  const wallY = floor + H / 2;
  const scan = {
    walls: [
      surf('N', 2, 0, 1, 0, 4, H, wallY),
      surf('E', 4, 1.5, 0, 1, 3, H, wallY),
      // RoomPlan's axis may point either way along a wall.
      surf('S', 2, 3, -1, 0, 4, H, wallY),
      surf('W', 0, 1.5, 0, -1, 3, H, wallY),
    ],
    // A 0.9 m x 2.0 m door in the south wall, 1 m from the west corner.
    doors: [surf('d1', 1.45, 3, 1, 0, 0.9, 2.0, floor + 1.0, 'S')],
    // A 1.2 m x 1.2 m window in the east wall, sill 0.9 m.
    windows: [surf('w1', 4, 1.5, 0, 1, 1.2, 1.2, floor + 0.9 + 0.6, 'E')],
    // An empty 0.8 m doorway in the north wall, with no parent given.
    openings: [surf('o1', 3.2, 0, 1, 0, 0.8, 2.1, floor + 1.05)],
  };

  const T = 12;
  const plan = M.scanToPlan(scan, { thickness: T });
  check('four walls', plan.walls.length === 4, String(plan.walls.length));
  check('wall height is the scanned 250 cm', plan.height === 250 && plan.walls.every((w) => w.height === 250), String(plan.height));

  // Turned level: every wall runs along x or y.
  const level = plan.walls.every((w) => near(w.start.x, w.end.x, 0.5) || near(w.start.y, w.end.y, 0.5));
  check('the room is turned square to the screen', level);

  // Centred on the origin.
  const xs = plan.walls.flatMap((w) => [w.start.x, w.end.x]);
  const ys = plan.walls.flatMap((w) => [w.start.y, w.end.y]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  check('centred on the origin', near(minX + maxX, 0, 1) && near(minY + maxY, 0, 1), `${minX},${maxX},${minY},${maxY}`);

  // Centrelines sit half a wall outside the measured faces, so the inside is 4 x 3 m.
  const spanX = maxX - minX;
  const spanY = maxY - minY;
  const long = Math.max(spanX, spanY);
  const short = Math.min(spanX, spanY);
  check('inside measures 400 x 300 cm (centrelines 412 x 312)', near(long, 400 + T, 2) && near(short, 300 + T, 2), `${spanX} x ${spanY}`);

  // Corners closed: every wall end meets another wall's end.
  const ends = plan.walls.flatMap((w) => [w.start, w.end]);
  const closed = ends.every((p) => ends.filter((q) => q !== p && near(q.x, p.x, 1) && near(q.y, p.y, 1)).length >= 1);
  check('every corner is closed', closed);

  const doors = plan.openings.filter((o) => o.type === 'door');
  const windows = plan.openings.filter((o) => o.type === 'window');
  check('two door openings and one window', doors.length === 2 && windows.length === 1, `${doors.length}/${windows.length}`);
  const door = doors.find((o) => o.style === undefined);
  const passage = doors.find((o) => o.style === 'passage');
  check('the scanned door is a door', !!door && near(door.width, 90, 1) && door.height === 200 && door.sill === 0,
    JSON.stringify(door));
  check('the empty doorway stays a passage', !!passage && near(passage.width, 80, 1) && passage.height === 210, JSON.stringify(passage));
  const win = windows[0];
  check('the window keeps its measured size and sill', !!win && near(win.width, 120, 1) && win.height === 120 && win.sill === 90,
    JSON.stringify(win));

  // Each sits where it was scanned: the door 1.45 m along the south wall from
  // the west corner. Find the wall that holds it and measure from its west end.
  const dw = plan.walls.find((w) => w.id === door?.wallId);
  if (dw) {
    const len = Math.hypot(dw.end.x - dw.start.x, dw.end.y - dw.start.y);
    const along = door.offset * len;
    // From whichever end is west; the wall runs 412 cm between centrelines, so
    // the west inside face is 6 cm in.
    const fromWest = Math.min(along, len - along);
    check('the door is 145 cm from the west wall (inside)', near(fromWest - T / 2, 145, 2), String(fromWest - T / 2));
  } else {
    check('the door is on a wall', false);
  }

  // Bad input never throws and never makes walls.
  check('no walls in, nothing out', M.scanToPlan({ walls: [], doors: [], windows: [], openings: [] }, { thickness: T }).walls.length === 0);
  const junk = M.scanToPlan({ walls: [{ x: NaN, y: 0, z: 0, ax: 1, az: 0, w: 3, h: 2.5 }, { x: 0, y: 0, z: 0, ax: 0, az: 0, w: 3, h: 2.5 }], doors: [], windows: [], openings: [] }, { thickness: T });
  check('broken surfaces are skipped', junk.walls.length === 0);
  check('isRoomScan rejects a cancel reply', !M.isRoomScan({ cancelled: true }) && M.isRoomScan(scan));
} finally {
  rmSync(dir, { recursive: true, force: true });
}

if (failures) {
  console.error(`\n${failures} room-scan check(s) failed`);
  process.exit(1);
}
console.log('\nroom-scan: all green');
