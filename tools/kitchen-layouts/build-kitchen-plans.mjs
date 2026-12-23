// Writes the /kitchen-layouts/ plans (SEO S2, 28 Nov 2026) from the sizes below.
//
//   node tools/kitchen-layouts/build-kitchen-plans.mjs
//
// tools/kitchen-layouts/<slug>-metric.json and <slug>-feet.json are what the
// "Empty room" buttons open: one empty kitchen of the example size,
// its walls, one door (`entrance`, so tools/check-plan.mjs passes) and one window, `furnished: false`. Shared plans keep rooms
// and openings only (tools/share-plan.mjs), so the pictured units are not in
// them. The primary button opens the furnished local preset instead. English pages
// have a metric and a feet room (separate rooms, never conversions); fr/de pages
// use the metric one. The share ids are fixed in ids.json; the SQL is made with
//   node tools/share-plan.mjs tools/kitchen-layouts/<slug>-metric.json --id <id> --days 3650
//
// tools/kitchen-layouts/render/<slug>.json is the metric room WITH the example
// arrangement, for the 3D and 2D pictures and the local preset. The built-in
// examples include lit wall units and integrated appliances. Adding these
// separately from the catalog remains a Pro feature.
// `furniture` items use the app's FurnitureItem fields: `type`, centre `x`/`y`
// in cm, `rotation` in degrees as the furnisher sets it (src/lib/aiPlan.ts
// ROTATION: back against N 0, E 90, S 180, W 270). `dollhouseCamera` (az, el,
// near) moves the 3D picture's camera in tools/make-plan-sample.mjs so the open
// door leaf of a small room does not stand in front of the units.
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const FT = (ft) => Math.round(ft * 30.48);
// Catalog sizes (width along the wall, depth from it), furnitureCatalog.ts.
const SIZE = {
  kitchen_base_cabinet: [55, 60], kitchen_sink: [90, 60], stove: [60, 60],
  kitchen_fridge_tall: [60, 60], dishwasher: [60, 60],
  kitchen_hob_induction: [60, 60], kitchen_oven_tower: [60, 60],
};
// Fitted cabinets touch the finished wall, unlike freestanding furniture.
const INSET = 6;
const ROT = { N: 0, E: 90, S: 180, W: 270 };

/** One empty kitchen: walls, a door and a window, each given as [side, centre along that wall]. */
function room(title, w, d, { door, window }) {
  const opening = (kind, [side, at], width) => (side === 'N' || side === 'S'
    ? { kind, x: at, y: side === 'N' ? 0 : d, vertical: false, width, rooms: ['kit'] }
    : { kind, x: side === 'W' ? 0 : w, y: at, vertical: true, width, rooms: ['kit'] });
  return {
    title, notes: '', widthCm: w, depthCm: d, furnished: false, source: null,
    floors: [{
      rooms: [{ id: 'kit', type: 'kitchen', name: 'Kitchen', x: 0, y: 0, w, h: d }],
      openings: [opening('entrance', door, 90), opening('window', window, 120)],
    }],
  };
}

/** Units in a row with their backs against `side`, starting at `from` (cm along that wall). */
function run(w, d, side, from, types) {
  const items = [];
  let at = from;
  for (const spec of types) {
    const type = typeof spec === 'number' ? 'kitchen_base_cabinet' : Array.isArray(spec) ? spec[0] : spec;
    const [standard, ud] = SIZE[type];
    const uw = typeof spec === 'number' ? spec : Array.isArray(spec) ? spec[1] : standard;
    const mid = at + uw / 2;
    const off = INSET + ud / 2;
    const [x, y] = side === 'N' ? [mid, off] : side === 'S' ? [mid, d - off] : side === 'W' ? [off, mid] : [w - off, mid];
    items.push({ type, x, y, rotation: ROT[side], ...(uw !== standard ? { width: uw } : {}) });
    at += uw;
  }
  return items;
}

const B = 'kitchen_base_cabinet';
const S0 = INSET + 60; // where a second run starts, past the first run's depth

// Keep upper runs clear of the window, cooker and full-height refrigerator.
// Offsets are measured along the wall from the north or west centre line.
function accessories(slug, w, d) {
  const items = [];
  function along(side, from, widths, sockets, microwaveIndex = -1) {
    const put = (at, depth, details) => {
      const off = INSET + depth / 2;
      const [x, y] = side === 'N' ? [at, off] : side === 'W' ? [off, at] : [w - off, at];
      items.push({ ...details, x, y, rotation: ROT[side] });
    };
    for (const [i,width] of widths.entries()) {
      const type = i === microwaveIndex ? 'kitchen_wall_microwave' : 'wall_cabinet';
      put(from + width / 2, 35, { type, width, elevation: 145, underLight: true });
      from += width;
    }
    for (const at of sockets) put(at, 32, { type: 'elec_socket_double', elevation: 110.5 });
  }
  function upperCorner(width, mirrored = false) {
    const x = INSET + width/2;
    items.push({ type: 'kitchen_upper_corner', x: mirrored ? w-x : x, y: INSET+30,
      width, depth: 60, elevation: 145, rotation: 0, underLight: true, ...(mirrored ? {mirrored} : {}) });
  }
  switch (slug) {
    case 'u-shaped-kitchen':
      upperCorner(78);
      upperCorner(78,true);
      along('N', INSET, [], [60,240]);
      along('W', S0, [55], []);
      along('W', S0 + 115, [55], [211]);
      along('E', S0, [55, 55], [130]);
      break;
    case 'l-shaped-kitchen':
      upperCorner(60);
      along('N', S0, [48], [72]);
      along('N', w - INSET - 108, [48, 60], [287], 1);
      along('W', S0, [55], []);
      break;
    case 'small-kitchen':
      upperCorner(90);
      along('N', INSET, [], [49]);
      along('W', S0, [55], [97], 0);
      break;
    case 'galley-kitchen':
      along('W', INSET + 60, [55, 90, 60, 55], [106, 302]);
      along('E', INSET, [55], []);
      along('E', INSET + 115, [55, 55, 55], [231]);
      break;
    case 'kitchen-island':
      along('N', INSET + 60, [78, 90, 60], [115, 267]);
      along('N', w - INSET - 60, [60], [], 0);
      break;
  }
  return items;
}

export const LAYOUTS = [
  {
    slug: 'small-kitchen', title: 'Small kitchen', camera: { az: -12, el: 64, near: 1.6 },
    metric: [300, 240, 'klsmall300x240'], feet: [10, 8, 'klsmall10x8ft'],
    open: (w) => ({ door: ['S', w - 60], window: ['N', Math.round(w * 0.55)] }),
    furnish: (w, d) => [...run(w, d, 'N', INSET, [78, 'kitchen_sink', 'dishwasher', 'stove']), ...run(w, d, 'W', S0, [B, 'kitchen_fridge_tall'])],
  },
  {
    slug: 'l-shaped-kitchen', title: 'L-shaped kitchen', camera: { az: -12, el: 64, near: 1.6 },
    metric: [360, 300, 'kllshaped360x300'], feet: [12, 10, 'kllshaped12x10ft'],
    open: (w) => ({ door: ['S', w - 70], window: ['N', Math.round(w / 2)] }),
    furnish: (w, d) => [...run(w, d, 'N', INSET, [69, 60, 'kitchen_sink', 'dishwasher', 69]), ...run(w, d, 'W', S0, [B, 'stove', 'kitchen_fridge_tall'])],
  },
  {
    slug: 'galley-kitchen', title: 'Galley kitchen',
    metric: [240, 400, 'klgalley240x400'], feet: [8, 13, 'klgalley8x13ft'],
    open: (w) => ({ door: ['S', Math.round(w / 2)], window: ['N', Math.round(w / 2)] }),
    furnish: (w, d) => [...run(w, d, 'W', INSET, ['kitchen_fridge_tall', B, 'kitchen_sink', 'dishwasher', B]), ...run(w, d, 'E', INSET, [B, 'kitchen_hob_induction', B, B, B, 'kitchen_oven_tower'])],
  },
  {
    slug: 'u-shaped-kitchen', title: 'U-shaped kitchen', camera: { az: 8, el: 68, near: 1.6 },
    metric: [300, 330, 'klushaped300x330'], feet: [10, 11, 'klushaped10x11ft'],
    open: (w) => ({ door: ['S', Math.round(w / 2)], window: ['N', Math.round(w / 2)] }),
    furnish: (w, d) => [
      ...run(w, d, 'N', INSET, [69, 45, ['kitchen_sink', 60], ['dishwasher', 45], 69]),
      ...run(w, d, 'W', S0, [B, 'kitchen_hob_induction', B]),
      ...run(w, d, 'E', S0, [B, B, 'kitchen_oven_tower', 'kitchen_fridge_tall']),
    ],
  },
  {
    slug: 'kitchen-island', title: 'Kitchen with island',
    metric: [420, 400, 'klisland420x400'], feet: [14, 13, 'klisland14x13ft'],
    open: (w, d) => ({ door: ['S', w - 80], window: ['E', Math.round(d / 2)] }),
    furnish: (w, d) => {
      const wall = run(w, d, 'N', INSET, ['kitchen_fridge_tall', 78, 'kitchen_sink', 'dishwasher', 'stove', 60]);
      // The free island: three base cabinets facing the wall run and three back to
      // back with them facing the room, 1 m clear of the wall run.
      const x0 = w / 2 - 82.5;
      const back = S0 + 100 + 60; // the line where the two rows meet
      const island = [0, 1, 2].flatMap((i) => [
        { type: B, x: x0 + 27.5 + i * 55, y: back - 30, rotation: ROT.S },
        { type: B, x: x0 + 27.5 + i * 55, y: back + 30, rotation: ROT.N },
      ]);
      return [...wall, ...island];
    },
  },
];

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const ids = {};
  for (const l of LAYOUTS) {
    const [mw, md, mid] = l.metric;
    const [fw, fd, fid] = l.feet;
    const metric = room(`${l.title}, ${String(mw / 100)} × ${String(md / 100)} m`, mw, md, l.open(mw, md));
    const feet = room(`${l.title}, ${fw} × ${fd} ft`, FT(fw), FT(fd), l.open(FT(fw), FT(fd)));
    writeFileSync(join(here, `${l.slug}-metric.json`), `${JSON.stringify(metric, null, 2)}\n`);
    writeFileSync(join(here, `${l.slug}-feet.json`), `${JSON.stringify(feet, null, 2)}\n`);
    ids[`${l.slug}-metric`] = mid;
    ids[`${l.slug}-feet`] = fid;
    const furniture = l.furnish(mw, md);
    const boxes = [];
    for (const f of furniture) {
      if (!SIZE[f.type]) throw new Error(`${l.slug}: unknown unit ${f.type}`);
      const [standard, ud] = SIZE[f.type];
      const uw = f.width ?? standard;
      const [hx, hy] = f.rotation % 180 ? [ud / 2, uw / 2] : [uw / 2, ud / 2];
      const box = [f.x - hx, f.y - hy, f.x + hx, f.y + hy];
      if (box[0] < INSET - 0.01 || box[2] > mw - INSET + 0.01 || box[1] < INSET - 0.01 || box[3] > md - INSET + 0.01) {
        throw new Error(`${l.slug}: ${f.type} at ${f.x},${f.y} runs into a wall`);
      }
      for (const o of boxes) {
        if (box[0] < o[2] - 0.01 && box[2] > o[0] + 0.01 && box[1] < o[3] - 0.01 && box[3] > o[1] + 0.01) {
          throw new Error(`${l.slug}: ${f.type} at ${f.x},${f.y} overlaps another unit`);
        }
      }
      boxes.push(box);
    }
    for (const f of furniture) {
      f.color = '#526e66';
      if (f.type !== 'kitchen_fridge_tall' && f.type !== 'kitchen_oven_tower') f.worktop = 'marble_calacatta';
    }
    furniture.push(...accessories(l.slug, mw));
    const stove = furniture.find(f => f.type === 'stove' || f.type === 'kitchen_hob_induction');
    const angle = stove.rotation * Math.PI / 180;
    // Keep the backs flush and the cabinet tops aligned across the whole run.
    const shift = (SIZE.stove[1] - 35) / 2;
    furniture.push({
      type: 'wall_cabinet', width: SIZE.stove[0], height: 40, elevation: 165,
      integratedHood: true, underLight: true, rotation: stove.rotation,
      x: stove.x + Math.round(Math.sin(angle)) * shift,
      y: stove.y - Math.round(Math.cos(angle)) * shift,
    });
    writeFileSync(join(here, 'render', `${l.slug}.json`), `${JSON.stringify({ ...metric, furnished: true, furniture, ...(l.camera ? { dollhouseCamera: l.camera } : {}) }, null, 2)}\n`);
    console.log(`wrote tools/kitchen-layouts/${l.slug}-metric.json, ${l.slug}-feet.json, render/${l.slug}.json (${furniture.length} items)`);
  }
  writeFileSync(join(here, 'ids.json'), `${JSON.stringify(ids, null, 2)}\n`);
  console.log('wrote tools/kitchen-layouts/ids.json');
}
