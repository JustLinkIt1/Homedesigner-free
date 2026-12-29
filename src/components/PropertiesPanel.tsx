import { finishes, newPanel, panelRects, patternTypes, type FinishKey } from '../lib/wallPanels';
import type { WallPanel, WallFaceRange as PanelFace, FurnitureItem as PanelItem, Wall as PanelWall } from '../types';
import {
  SlidersHorizontal, Sparkles, Trash2, MousePointer2, Copy, Boxes, Image as ImageIcon,
  AlignStartVertical, AlignCenterVertical, AlignEndVertical,
  AlignStartHorizontal, AlignCenterHorizontal, AlignEndHorizontal,
  AlignHorizontalDistributeCenter, AlignVerticalDistributeCenter, Crown,
  ArrowLeftRight, ArrowUpDown, RotateCcw, RotateCw, Home,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useDesign } from '../store/designStore';
import { FLOOR_MATERIALS, FLOOR_BY_ID, OUTDOOR_MATERIALS, OUTDOOR_BY_ID, CATALOG_BY_TYPE, FURNITURE_CATALOG, isUserShape } from '../data/furnitureCatalog';
import { requirePro } from '../lib/pro';
import { useProStore } from '../store/proStore';
import { ROOM_STYLES } from '../data/roomStyles';
import { floorThumbnail, prepareTextureImage, ROOF_COVERINGS } from '../lib/texturePaint';
import { toast, useStraightenUi } from '../lib/ui';
import { dist, polygonArea } from '../lib/geometry';
import { formatLength, formatArea } from '../lib/units';
import { finishForFace, withFaceFinish } from '../lib/wallFaces';
import { useI18n } from '../lib/i18n';
import { facadeOf, roofFloorId, roofOf } from '../lib/roof';
import { parapetWalls, toggleParapetWall } from '../lib/parapetWalls';
import { looseWallEnds } from '../lib/roomDetection';
import { effectiveRoofType, roofFootprint } from '../lib/roofOutline';
import {
  structuralWalls, isFence, isHalfWall, FENCE_HEIGHTS, DEFAULT_FENCE_STYLE, HALF_WALL_HEIGHT,
  METAL_FENCES, METAL_RAILING_COLOR,
} from '../lib/fence';
import type { CustomTexture, FacadeStyle, FenceStyle, OpeningStyle, RoofType, Room, Wall } from '../types';

import { MATERIAL_GROUPS, floorMaterials, wallMaterials, worktopMaterials, materialUrl, WALL_PAINTS } from '../data/materials';
import { hasFronts, hasWorktop, swapTargets, worktopId } from '../lib/kitchenUnits';
import { isStairs, stairFitHeight, stairTurns, type StairRailing } from '../lib/stairs';
import { checkPlan, FINDING_TEXT, type Finding } from '../lib/planCheck';
import { openingLabel } from '../lib/planSchedule';

// Opening styles whose catalog entry is Pro — derived from the catalog's
// `pro` flags so the Style dropdown gate can never drift from it.
const PRO_OPENING_STYLES = new Set(
  FURNITURE_CATALOG.filter((e) => e.pro && e.opening?.style).map(
    (e) => `${e.opening!.kind}:${e.opening!.style}`,
  ),
);
const isProStyle = (kind: 'door' | 'window', style: OpeningStyle) =>
  PRO_OPENING_STYLES.has(`${kind}:${style}`);

/**
 * Turns a room polygon into an outdoor surface — a patio, deck, driveway, path
 * or lawn — and picks its material.
 *
 * Deliberately the same `Room` primitive rather than a new site type: drawing,
 * editing, area, 2D rendering and deletion all come for free. The only
 * difference is in how it renders (on the ground, no slab beneath, no ceiling
 * above) and which materials it offers. Surfaces are generated procedurally, so
 * this adds no APK weight.
 */
function OutdoorCard({ room }: { room: Room }) {
  const t = useI18n();
  const updateRoom = useDesign((st) => st.updateRoom);

  const setOutdoor = (on: boolean) => {
    // A patio labelled "Room 4" on the plan reads as a mistake. Rename only
    // while the room still carries its auto-generated name — anything the user
    // has actually named is theirs and must survive the toggle.
    const auto = /^Room(\s+\d+)?$/.test(room.name.trim());
    updateRoom(room.id, {
      outdoor: on || undefined,
      ...(auto ? { name: on ? t('Terrace') : 'Room' } : {}),
      // Moving in or out of doors makes the old material meaningless, so swap to
      // a sensible default for the new mode rather than leaving oak decking or
      // asphalt carpet behind.
      floorMaterial: on ? 'out_paving' : 'oak',
      texture: undefined,
      color: on ? OUTDOOR_BY_ID.out_paving.color : FLOOR_BY_ID.oak.color,
    });
  };

  return (
    <div className="prop-card">
      <div className="prop-title">{t('Outdoor surface')}</div>
      <p className="prop-hint">
        {t('Turn this area into a patio, deck, driveway or path. It sits on the ground with no ceiling above it.')}
      </p>
      <label className="toggle-row">
        <input type="checkbox" checked={!!room.outdoor} onChange={(e) => setOutdoor(e.target.checked)} />
        <span>{t('Outdoor area')}</span>
      </label>
      {room.outdoor && (
        <div className="swatches" style={{ marginTop: 10 }}>
          {OUTDOOR_MATERIALS.map((m) => (
            <button
              key={m.id}
              className={`swatch ${room.floorMaterial === m.id ? 'active' : ''}`}
              style={{ background: m.color }}
              data-tip={t(m.name)} aria-label={t(m.name)}
              onClick={() => updateRoom(room.id, { floorMaterial: m.id, color: m.color, texture: undefined })}
            >
              <span className="sw-name">{t(m.name)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Handrail choices for a stair. Sides are as you walk up it. */
const STAIR_RAILINGS: { id: StairRailing | undefined; label: string }[] = [
  { id: undefined, label: 'None' },
  { id: 'left', label: 'Left side' },
  { id: 'right', label: 'Right side' },
  { id: 'both', label: 'Both sides' },
];

const FENCE_STYLES: { id: FenceStyle; name: string }[] = [
  { id: 'picket', name: 'Picket' },
  { id: 'privacy', name: 'Privacy' },
  { id: 'rail', name: 'Post and rail' },
  { id: 'railing', name: 'Railing' },
  { id: 'steel', name: 'Steel railing' },
  { id: 'glass', name: 'Glass balustrade' },
  { id: 'bars', name: 'Horizontal bars' },
];

/** Make a selected structural wall low without inventing a second geometry
 * system. The optional flag gives rendering/UI the one semantic distinction
 * that raw height cannot: a deliberate pony wall should not dollhouse-fade. */
function HalfWallCard({ wall }: { wall: Wall }) {
  const t = useI18n();
  const updateWall = useDesign((st) => st.updateWall);
  const defaultWallHeight = useDesign((st) => st.defaultWallHeight);
  const openingCount = useDesign((st) => st.openings.filter((o) => o.wallId === wall.id).length);
  const half = isHalfWall(wall);
  const blocked = openingCount > 0 && !half;

  const setHalf = (on: boolean) => {
    if (!on) {
      updateWall(wall.id, { halfWall: undefined, height: defaultWallHeight });
      return;
    }
    if (openingCount > 0) {
      toast.info(t('Remove doors or windows before changing this wall.'));
      return;
    }
    updateWall(wall.id, {
      halfWall: true,
      kind: undefined,
      fenceStyle: undefined,
      height: HALF_WALL_HEIGHT,
    });
  };

  return (
    <div className="prop-card">
      <div className="prop-title">{t('Half wall / pony wall')}</div>
      <p className="prop-hint">
        {t('Use a low structural wall for kitchen dividers, stair guards and open-plan partitions.')}
      </p>
      <label className={`toggle-row${blocked ? ' disabled' : ''}`}>
        <input
          type="checkbox"
          checked={half}
          disabled={blocked}
          onChange={(e) => setHalf(e.target.checked)}
        />
        <span>{t('Half wall')}</span>
      </label>
      {blocked && <p className="prop-hint">{t('Remove doors or windows before changing this wall.')}</p>}
    </div>
  );
}

/**
 * Turn a wall into a boundary run — a garden fence or a deck railing.
 *
 * This is a flag on the wall rather than a new object type, so everything that
 * already works on walls (drawing, snapping, dragging corners, gates as
 * openings) works on a fence for free. What the flag changes is that a fence
 * never encloses a room, never carries a roof and is never clad.
 */
function FenceCard({ wall }: { wall: Wall }) {
  const t = useI18n();
  const updateWall = useDesign((st) => st.updateWall);
  const fence = isFence(wall);

  const setFence = (on: boolean) => {
    if (!on) {
      updateWall(wall.id, { kind: undefined, fenceStyle: undefined, halfWall: undefined, height: 270, thickness: 10 });
      return;
    }
    const style = wall.fenceStyle ?? DEFAULT_FENCE_STYLE;
    // A 270cm picket fence looks absurd, so adopt the height the chosen style is
    // actually built at rather than keeping the wall's.
    updateWall(wall.id, { kind: 'fence', fenceStyle: style, halfWall: undefined, height: FENCE_HEIGHTS[style] });
  };

  const setStyle = (style: FenceStyle) => {
    // Only follow the style's height while the wall is still at the previous
    // style's default — once someone has set their own height, keep it.
    const prev = FENCE_HEIGHTS[wall.fenceStyle ?? DEFAULT_FENCE_STYLE];
    const keep = Math.abs(wall.height - prev) > 0.5;
    // A metal railing starts powder-coated charcoal, and going back to a timber
    // fence drops that again. It can still be painted like any wall.
    const wasMetal = METAL_FENCES.has(wall.fenceStyle ?? DEFAULT_FENCE_STYLE);
    const color = METAL_FENCES.has(style) && !wasMetal
      ? METAL_RAILING_COLOR
      : !METAL_FENCES.has(style) && wasMetal && wall.color === METAL_RAILING_COLOR ? '#ece6db' : wall.color;
    updateWall(wall.id, { fenceStyle: style, height: keep ? wall.height : FENCE_HEIGHTS[style], color });
  };

  return (
    <div className="prop-card">
      <div className="prop-title">{t('Fence or railing')}</div>
      <p className="prop-hint">
        {t('Make this a garden fence, boundary or deck railing instead of a wall. It gets no roof and never encloses a room.')}
      </p>
      <label className="toggle-row">
        <input type="checkbox" checked={fence} onChange={(e) => setFence(e.target.checked)} />
        <span>{t('Fence')}</span>
      </label>
      {fence && (
        <div className="seg" style={{ marginTop: 10, flexWrap: 'wrap' }}>
          {FENCE_STYLES.map((f) => (
            <button
              key={f.id}
              className={(wall.fenceStyle ?? DEFAULT_FENCE_STYLE) === f.id ? 'active' : ''}
              onClick={() => setStyle(f.id)}
            >
              {t(f.name)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Whole-plan orientation. A tester asked "is there a way to rotate the full
 * floor plan?" — there wasn't. Like "Detect rooms" and "Exterior" this acts on
 * the design rather than a selection, so it lives in the no-selection state.
 * Rotation turns every storey about one shared pivot, so a stack stays aligned.
 */
function PlanCard() {
  const t = useI18n();
  const rotateDesign = useDesign((st) => st.rotateDesign);
  const moveFloor = useDesign((st) => st.moveFloor);
  const pick = useDesign((st) => st.floorMovePick);
  const setPick = useDesign((st) => st.setFloorMovePick);
  const units = useDesign((st) => st.units);
  const floorCount = useDesign((st) => st.floors.length);
  const [mx, setMx] = useState('');
  const [my, setMy] = useState('');
  // Check plan: findings from the last run on this floor (null = not run yet).
  const [findings, setFindings] = useState<Finding[] | null>(null);
  const runCheck = () => {
    const st = useDesign.getState();
    const found = checkPlan({ walls: st.walls, rooms: st.rooms, openings: st.openings, furniture: st.furniture });
    setFindings(found);
    if (found.length === 0) toast.success(t('No problems found on this floor.'));
  };
  const nameOf = (f: Finding): string => {
    const st = useDesign.getState();
    if (f.target.kind === 'furniture') return t(st.furniture.find((x) => x.id === f.target.id)?.name ?? 'Item');
    if (f.target.kind === 'room') return st.rooms.find((x) => x.id === f.target.id)?.name ?? t('Room');
    if (f.target.kind === 'opening') {
      const o = st.openings.find((x) => x.id === f.target.id);
      return o ? t(openingLabel(o)) : t('Door');
    }
    return t('Wall');
  };
  const unitCm = units === 'imperial' ? 2.54 : 1;
  const unitLabel = units === 'imperial' ? 'in' : 'cm';
  const wallCount = useDesign((st) => st.walls.length);
  const roomCount = useDesign((st) => st.rooms.length);
  const furnCount = useDesign((st) => st.furniture.length);
  if (!wallCount && !roomCount && !furnCount) return null;

  return (
    <div className="props" style={{ paddingTop: 0 }}>
      <div className="prop-card">
        <div className="prop-title">{t('Plan')}</div>
        <p className="prop-hint">{t('Turn the whole plan — every storey rotates together.')}</p>
        <div className="prop-row">
          <label>{t('Rotate')}</label>
          <div className="align-grid" style={{ gridTemplateColumns: 'repeat(2, 1fr)' }}>
            <button data-tip={t('Rotate 90° left')} aria-label={t('Rotate 90° left')} onClick={() => rotateDesign(-90)}>
              <RotateCcw className="icon" />
            </button>
            <button data-tip={t('Rotate 90° right')} aria-label={t('Rotate 90° right')} onClick={() => rotateDesign(90)}>
              <RotateCw className="icon" />
            </button>
          </div>
        </div>
        {/* Move this floor: a tester imported a DXF onto the second floor and
            could not line it up with the first. Two taps (a point on this floor,
            then where it should land), or a typed offset. */}
        <p className="prop-hint">
          {floorCount > 1
            ? t('Move everything on this floor, e.g. to line it up with the floor below.')
            : t('Move everything on this floor.')}
        </p>
        <div className="prop-row">
          <button
            className={pick ? 'btn primary' : 'btn'}
            style={{ width: '100%' }}
            onClick={() => {
              if (pick) { setPick(null); return; }
              setPick('base');
              toast.info(t('Tap a point on this floor to move from (a corner snaps).'));
            }}
          >
            {pick ? t('Cancel move') : t('Move floor by two points')}
          </button>
        </div>
        <div className="prop-row move-by-row">
          <label>{t('Move by')}</label>
          <div className="move-by-fields">
            <input type="number" inputMode="decimal" aria-label={`X (${unitLabel})`} placeholder={`X ${unitLabel}`} value={mx} onChange={(e) => setMx(e.target.value)} />
            <input type="number" inputMode="decimal" aria-label={`Y (${unitLabel})`} placeholder={`Y ${unitLabel}`} value={my} onChange={(e) => setMy(e.target.value)} />
            <button
              className="btn"
              disabled={!(Number(mx) || Number(my))}
              onClick={() => {
                moveFloor((Number(mx) || 0) * unitCm, (Number(my) || 0) * unitCm);
                setMx('');
                setMy('');
              }}
            >
              {t('Move')}
            </button>
          </div>
        </div>
      </div>
      <div className="prop-card">
        <div className="prop-title">{t('Check plan')}</div>
        <p className="prop-hint">{t('Look for blocked doors, rooms without a door and openings that do not fit.')}</p>
        <div className="prop-row">
          <button className="btn" style={{ width: '100%' }} onClick={runCheck}>{t('Check this floor')}</button>
        </div>
        {findings && findings.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8 }}>
            <div className="prop-hint" style={{ margin: 0 }}>{t('Things to look at')} ({findings.length})</div>
            {findings.map((f, i) => (
              <button
                key={`${f.code}-${f.target.id}-${i}`}
                className="btn"
                style={{ width: '100%', textAlign: 'left', whiteSpace: 'normal', height: 'auto', padding: '8px 10px' }}
                onClick={() => useDesign.getState().select({ kind: f.target.kind, id: f.target.id })}
              >
                <span><b>{nameOf(f)}</b> {t(FINDING_TEXT[f.code])}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

const FACADE_STYLES: { id: FacadeStyle | null; label: string }[] = [
  { id: null, label: 'Plain' },
  { id: 'plinth', label: 'Plinth' },
  { id: 'bands', label: 'Plinth and band' },
];

/**
 * One-tap exterior cladding. Painting an outside wall face already works via the
 * 3D paint popover, but it is effectively unreachable: dollhouse mode is on by
 * default and faded walls ignore taps, so the faces you can see from outside are
 * exactly the ones that won't respond. This finishes every outward-facing face in
 * a single undoable commit, using materials already bundled with the app.
 */
function ExteriorCard() {
  const t = useI18n();
  const apply = useDesign((st) => st.applyExteriorFinish);
  const facade = useDesign((st) => facadeOf(st.floors));
  const setFacade = useDesign((st) => st.setFacade);
  const wallCount = useDesign((st) => st.walls.length);
  if (!wallCount) return null;

  const items = wallMaterials().filter((m) =>
    ['Brick', 'Plaster', 'Concrete', 'Wood'].includes(m.group),
  );

  const run = (color: string, texture?: CustomTexture) => {
    const n = apply(color, texture);
    if (n === 0) toast.info(t('No outside wall faces found — draw the outer walls first.'));
    else toast.success(`${t('Exterior applied to')} ${n} ${n > 1 ? t('faces') : t('face')}`);
  };

  return (
    <div className="props" style={{ paddingTop: 0 }}>
      <div className="prop-card">
        <div className="prop-title">{t('Exterior')}</div>
        <p className="prop-hint">{t('Clad every outside wall face in one go.')}</p>
        <div className="pp-swatches">
          {WALL_PAINTS.slice(0, 6).map((c) => (
            <button
              key={c}
              className="pp-swatch"
              style={{ background: c }}
              data-tip={c} aria-label={c}
              onClick={() => run(c, undefined)}
            />
          ))}
          {items.map((m) => {
            const src = materialUrl(m.id);
            return (
              <button
                key={m.id}
                className="pp-swatch"
                style={{ backgroundImage: `url(${src})`, backgroundSize: 'cover' }}
                data-tip={t(m.name)} aria-label={t(m.name)}
                onClick={() =>
                  run(m.color, { src, scaleCm: m.scaleCm, roughness: m.roughness, metalness: m.metalness })
                }
              />
            );
          })}
        </div>
        <div className="prop-label" style={{ marginTop: 12 }}>{t('Facade trim')}</div>
        <div className="swap-chips">
          {FACADE_STYLES.map((f) => (
            <button
              key={f.label}
              className={`swap-chip${facade === f.id ? ' on' : ''}`}
              onClick={() => setFacade(f.id)}
            >
              {t(f.label)}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

const ROOF_TYPES: { id: RoofType; label: string }[] = [
  { id: 'gable', label: 'Gable' },
  { id: 'hip', label: 'Hip' },
  { id: 'shed', label: 'Shed' },
  { id: 'flat', label: 'Flat' },
];

/**
 * Roof controls. The roof is generated from the wall outline rather than drawn,
 * so there is nothing to select — it belongs in the no-selection state alongside
 * "Detect rooms" and "Exterior".
 */
function RoofCard() {
  const t = useI18n();
  const floors = useDesign((st) => st.floors);
  const walls = useDesign((st) => st.walls);
  const setRoof = useDesign((st) => st.setRoof);
  const units = useDesign((st) => st.units);
  const ceilingsShown = useDesign((st) => st.view === '3d' && !st.dollhouse);
  const roof = roofOf(floors);
  // The roof sits on the top storey, which need not be the one being edited.
  const roofWalls = useDesign((st) => {
    const top = roofFloorId(st.floors);
    return top && top !== st.activeFloorId ? st.floorGeom[top]?.walls ?? st.walls : st.walls;
  });

  // Warn before the render silently disagrees with the picker: a markedly
  // non-rectangular plan can only take a flat roof in this version.
  const nonRect = useMemo(() => {
    const outline = roofFootprint(structuralWalls(walls), roof?.overhang ?? 0);
    return !!outline && !!roof && effectiveRoofType(roof, outline) !== roof.type;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [walls, roof?.overhang, roof?.type]);

  // The walls the parapet stands on, one switch each (customer C).
  const edgeWalls = useMemo(() => parapetWalls(roofWalls, roof), [roofWalls, roof]);

  const sideName = { North: t('North'), East: t('East'), South: t('South'), West: t('West') };

  if (!walls.length) return null;

  if (!roof) {
    return (
      <div className="props" style={{ paddingTop: 0 }}>
        <div className="prop-card">
          <div className="prop-title">{t('Roof')}</div>
          <p className="prop-hint">{t('Cover the building with a roof, built from your outer walls.')}</p>
          {ceilingsShown && (
            <p className="prop-hint">{t('With Dollhouse off, the top of the house is closed with flat ceilings until you add a roof. Turn Dollhouse on to look inside.')}</p>
          )}
          <button className="btn block" onClick={() => setRoof({})}>
            <Home className="icon" /> {t('Add roof')}
          </button>
        </div>
      </div>
    );
  }

  const pitched = roof.type !== 'flat';
  return (
    <div className="props" style={{ paddingTop: 0 }}>
      <div className="prop-card">
        <div className="prop-title">{t('Roof')}</div>
        <div className="swap-chips" style={{ marginBottom: 12 }}>
          {ROOF_TYPES.map((r) => (
            <button
              key={r.id}
              className={`swap-chip${roof.type === r.id ? ' on' : ''}`}
              onClick={() => setRoof({ type: r.id })}
            >
              {t(r.label)}
            </button>
          ))}
        </div>
        {nonRect && (roof.type === 'gable' || roof.type === 'hip') && (
          <p className="prop-hint">
            {t('Some outer walls run at an angle, so a flat roof is drawn instead. A pitched roof needs walls that are square to each other.')}
          </p>
        )}
        {pitched && (
          <div className="prop-row">
            <label>{t('Pitch')}</label>
            <input
              type="range"
              min={5}
              max={60}
              step={1}
              value={roof.pitch}
              onChange={(e) => setRoof({ pitch: Number(e.target.value) })}
            />
            <span className="field-val">{roof.pitch}°</span>
          </div>
        )}
        {roof.type === 'gable' && (
          <div className="prop-row">
            <label>{t('Roof windows')}</label>
            <input
              type="range"
              min={0}
              max={4}
              step={1}
              value={roof.windows ?? 0}
              onChange={(e) => setRoof({ windows: Number(e.target.value) })}
            />
            <span className="field-val">{roof.windows ?? 0}</span>
          </div>
        )}
        <div className="prop-row">
          <label>{t('Overhang')}</label>
          <input
            type="range"
            min={0}
            max={150}
            step={5}
            value={roof.overhang}
            onChange={(e) => setRoof({ overhang: Number(e.target.value) })}
          />
          <span className="field-val">{formatLength(roof.overhang, units)}</span>
        </div>
        <div className="prop-row">
          <label>{t('Fascia')}</label>
          <select
            value={roof.fascia ?? ''}
            onChange={(e) => setRoof({ fascia: e.target.value === 'roof' ? 'roof' : undefined })}
          >
            <option value="">{t('White')}</option>
            <option value="roof">{t('Roof colour')}</option>
          </select>
        </div>
        <div className="prop-row">
          <label>{t('Soffit')}</label>
          <select
            value={roof.soffit ?? ''}
            onChange={(e) => setRoof({ soffit: e.target.value === 'wood' ? 'wood' : undefined })}
          >
            <option value="">{t('Same as fascia')}</option>
            <option value="wood">{t('Wood')}</option>
          </select>
        </div>
        {roof.type === 'flat' && (
          <>
            <div className="prop-row">
              <label>{t('Slab thickness')}</label>
              <input
                type="range"
                min={5}
                max={60}
                step={1}
                value={roof.thickness}
                onChange={(e) => setRoof({ thickness: Number(e.target.value) })}
              />
              <span className="field-val">{formatLength(roof.thickness, units)}</span>
            </div>
            <div className="prop-row">
              <label>{t('Parapet wall')}</label>
              <input
                type="range"
                min={0}
                max={150}
                step={5}
                value={roof.parapet ?? 0}
                onChange={(e) => setRoof({ parapet: Number(e.target.value) })}
              />
              <span className="field-val">{roof.parapet ? formatLength(roof.parapet, units) : t('None')}</span>
            </div>
            {(roof.parapet ?? 0) > 0 && edgeWalls.length > 0 && (
              <div className="parapet-walls" role="group" aria-label={t('Parapet on these walls')}>
                <div className="parapet-walls-label">{t('Parapet on these walls')}</div>
                <div className="swap-chips">
                  {edgeWalls.map((w) => {
                    const on = !roof.parapetOff?.includes(w.id);
                    return (
                      <button
                        key={w.id}
                        type="button"
                        className={`swap-chip parapet-chip${on ? ' on' : ''}`}
                        aria-pressed={on}
                        onClick={() => setRoof({ parapetOff: toggleParapetWall(roof.parapetOff, w.id, roofWalls) })}
                      >
                        {sideName[w.side]} <span className="parapet-chip-len">{formatLength(w.length, units)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        )}
        <div className="prop-label">{t('Covering')}</div>
        <div className="pp-swatches">
          {ROOF_COVERINGS.map((c) => (
            <button
              key={`${c.kind}-${c.color}`}
              className={`pp-swatch${roof.covering === c.kind && roof.color === c.color ? ' on' : ''}`}
              style={{ background: c.color }}
              data-tip={t(c.name)} aria-label={t(c.name)}
              onClick={() => setRoof({ covering: c.kind, color: c.color, coveringScaleCm: c.scaleCm })}
            />
          ))}
        </div>
        <button className="btn-danger block" style={{ marginTop: 12 }} onClick={() => setRoof(null)}>
          <Trash2 className="icon" /> {t('Remove roof')}
        </button>
      </div>
    </div>
  );
}

export default function PropertiesPanel({ open = false }: { open?: boolean }) {
  const s = useDesign(useShallow((st) => ({
    selection: st.selection,
    selectedIds: st.selectedIds,
    walls: st.walls,
    rooms: st.rooms,
    furniture: st.furniture,
    openings: st.openings,
    background: st.background,
    units: st.units,
    floors: st.floors,
    activeFloorId: st.activeFloorId,
    alignSelected: st.alignSelected,
    applyRoomStyle: st.applyRoomStyle,
    distributeSelected: st.distributeSelected,
    duplicateSelection: st.duplicateSelection,
    deleteSelected: st.deleteSelected,
    detectRoomsFromWalls: st.detectRoomsFromWalls,
    deleteById: st.deleteById,
    setBackground: st.setBackground,
    updateBackground: st.updateBackground,
    updateFurniture: st.updateFurniture,
    swapFurnitureType: st.swapFurnitureType,
    applyKitchenWorktop: st.applyKitchenWorktop,
    applyKitchenColor: st.applyKitchenColor,
    applyKitchenHandles: st.applyKitchenHandles,
    updateOpening: st.updateOpening,
    updateRoom: st.updateRoom,
    updateWall: st.updateWall,
    closeWallGaps: st.closeWallGaps,
  })));
  const wallGaps = useMemo(() => looseWallEnds(s.walls).filter((l) => l.visible).length, [s.walls]);
  const t = useI18n();
  const isPro = useProStore((st) => st.isPro);
  // Crown marker inside <option> text (options can't render components).
  const proMark = (kind: 'door' | 'window', style: OpeningStyle) =>
    !isPro && isProStyle(kind, style) ? ' 👑' : '';
  const { selection } = s;

  const multi = s.selectedIds.length > 1;
  const wall = !multi && selection.kind === 'wall' ? s.walls.find((w) => w.id === selection.id) : null;
  const room = !multi && selection.kind === 'room' ? s.rooms.find((r) => r.id === selection.id) : null;
  const item = !multi && selection.kind === 'furniture' ? s.furniture.find((f) => f.id === selection.id) : null;
  const opening = !multi && selection.kind === 'opening' ? s.openings.find((o) => o.id === selection.id) : null;
  // Opening offset is a 0..1 fraction; show/edit its position in cm via the wall length.
  const openingWall = opening ? s.walls.find((w) => w.id === opening.wallId) : null;
  const openingWallLen = openingWall ? dist(openingWall.start, openingWall.end) : 0;
  const selectedWallFace = selection.kind === 'wall' ? selection.wallFace : undefined;
  const wallFaceFinish = wall ? finishForFace(wall, selectedWallFace) : undefined;
  const displayedWallColor = wallFaceFinish?.color ?? wall?.color ?? '#ffffff';
  const displayedWallTexture = wallFaceFinish?.texture ?? wall?.texture;
  const paintSelectedWall = (color: string, texture?: CustomTexture) => {
    if (!wall) return;
    if (selectedWallFace) {
      s.updateWall(wall.id, {
        faceFinishes: withFaceFinish(wall, selectedWallFace, { color, texture }),
      });
    } else {
      s.updateWall(wall.id, { color, texture });
    }
  };

  return (
    <aside className={`sidebar right ${open ? 'open' : ''}`}>
      <div className="sidebar-head">
        <SlidersHorizontal className="icon" /> {t('Properties')}
      </div>
      <div className="sidebar-scroll">
        {multi && (
          <div className="props">
            <div className="prop-card" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <Boxes className="icon" style={{ color: 'var(--brand)' }} />
              <strong>{s.selectedIds.length} {t('objects selected')}</strong>
            </div>
            <div className="prop-card">
              <div className="prop-label">{t('Align')}</div>
              <div className="align-grid">
                <button data-tip={t('Align left')} aria-label={t('Align left')} onClick={() => s.alignSelected('left')}><AlignStartVertical className="icon" /></button>
                <button data-tip={t('Align horizontal centres')} aria-label={t('Align horizontal centres')} onClick={() => s.alignSelected('hcenter')}><AlignCenterVertical className="icon" /></button>
                <button data-tip={t('Align right')} aria-label={t('Align right')} onClick={() => s.alignSelected('right')}><AlignEndVertical className="icon" /></button>
                <button data-tip={t('Align top')} aria-label={t('Align top')} onClick={() => s.alignSelected('top')}><AlignStartHorizontal className="icon" /></button>
                <button data-tip={t('Align vertical centres')} aria-label={t('Align vertical centres')} onClick={() => s.alignSelected('vmiddle')}><AlignCenterHorizontal className="icon" /></button>
                <button data-tip={t('Align bottom')} aria-label={t('Align bottom')} onClick={() => s.alignSelected('bottom')}><AlignEndHorizontal className="icon" /></button>
              </div>
              <div className="prop-label" style={{ marginTop: 10 }}>{t('Distribute (3+)')}</div>
              <div className="align-grid" style={{ gridTemplateColumns: '1fr 1fr' }}>
                <button
                  data-tip={t('Distribute horizontally')} aria-label={t('Distribute horizontally')}
                  disabled={s.selectedIds.length < 3}
                  onClick={() => s.distributeSelected('h')}
                >
                  <AlignHorizontalDistributeCenter className="icon" />
                </button>
                <button
                  data-tip={t('Distribute vertically')} aria-label={t('Distribute vertically')}
                  disabled={s.selectedIds.length < 3}
                  onClick={() => s.distributeSelected('v')}
                >
                  <AlignVerticalDistributeCenter className="icon" />
                </button>
              </div>
            </div>
            <button className="btn block" style={{ marginBottom: 8 }} onClick={() => s.duplicateSelection()}>
              <Copy className="icon" /> {t('Duplicate')}
            </button>
            <button className="btn-danger" onClick={() => s.deleteSelected()}>
              <Trash2 className="icon" /> {t('Delete')} {s.selectedIds.length} {t('objects')}
            </button>
          </div>
        )}

        {!multi && !selection.id && (
          <>
            {/* Always there once walls are: a closed-in area with no floor shows
                the lawn through it, and this fills in the missing floors. It
                keeps every floor that is already there, with its finish. */}
            {s.walls.length > 0 && <div className="props" style={{ paddingBottom: 4 }}>
              <button
                className="btn block"
                onClick={() => {
                  const n = s.detectRoomsFromWalls();
                  if (n === 0) toast.info(t('No new enclosed rooms found — make sure walls form closed loops.'));
                  else toast.success(`${t('Added')} ${n} ${n > 1 ? t('rooms') : t('room')}`);
                }}
              >
                <Sparkles className="icon" /> {t('Auto-detect rooms')}
              </button>
              {wallGaps > 0 && (
                <div className="gap-note">
                  <p>{wallGaps === 1
                    ? t('1 wall end stops just short of another wall. It is ringed in orange on the plan.')
                    : `${wallGaps} ${t('wall ends stop just short of another wall. They are ringed in orange on the plan.')}`}</p>
                  <button className="btn block" onClick={() => { s.closeWallGaps(); toast.success(t('Gaps closed')); }}>
                    {t('Close the gaps')}
                  </button>
                </div>
              )}
            </div>}
            <PlanCard />
            <ExteriorCard />
            <RoofCard />
            {s.background ? (
              <BackgroundProps />
            ) : (
              <div className="empty-state">
                <div className="es-icon">
                  <MousePointer2 className="icon" />
                </div>
                <h3>{t('Nothing selected')}</h3>
                <p>{t('Pick a wall, room or object to edit it. Or import a plan, then auto-detect rooms and start decorating.')}</p>
              </div>
            )}
          </>
        )}

        {wall && (
          <div className="props">
            <div className="prop-card">
              <div className="prop-row">
                <label>{t('Length')}</label>
                <span className="field-val">{formatLength(dist(wall.start, wall.end), s.units)}</span>
              </div>
              <NumberRow label={t('Thickness (cm)')} value={wall.thickness} min={4} max={50}
                onChange={(v) => s.updateWall(wall.id, { thickness: v })} />
              {/* A fence can legitimately be knee-high (a railing) or head-high
                  (a privacy screen), so it does not share the wall's 100cm floor.
                  A half wall goes right down to a kerb or a single step. */}
              <NumberRow label={t('Height (cm)')} value={wall.height} min={isFence(wall) ? 40 : isHalfWall(wall) ? 1 : 100} max={isHalfWall(wall) ? 200 : 400}
                onChange={(v) => s.updateWall(wall.id, { height: v })} />
            </div>
            <HalfWallCard wall={wall} />
            <FenceCard wall={wall} />
            {!isFence(wall) && <WallPanelEditor key={wall.id + ':' + selectedWallFace?.side + ':' + selectedWallFace?.start}
              wall={wall} face={selectedWallFace} furniture={s.furniture}
              onChange={panels => s.updateWall(wall.id, {panels})} />}
            <div className="prop-card">
              <div className="prop-label">{selectedWallFace ? t('Wall section paint') : t('Wall paint')}</div>
              <div className="paint-row">
                {WALL_PAINTS.map((c) => (
                  <button
                    key={c}
                    className={`paint-dot ${!displayedWallTexture && displayedWallColor.toLowerCase() === c.toLowerCase() ? 'active' : ''}`}
                    style={{ background: c }}
                    data-tip={c} aria-label={c}
                    onClick={() => paintSelectedWall(c, undefined)}
                  />
                ))}
                <label className="paint-dot" style={{ background: displayedWallColor, display: 'grid', placeItems: 'center', cursor: 'pointer' }} data-tip={t('Custom color')} aria-label={t('Custom color')}>
                  <input type="color" value={displayedWallColor} onChange={(e) => paintSelectedWall(e.target.value, undefined)} style={{ opacity: 0, width: 0, height: 0 }} />
                </label>
              </div>
              <button className="btn block" style={{ marginTop: 12, height: 36 }}
                onClick={() => { for (const w of s.walls) s.updateWall(w.id, { color: displayedWallColor, texture: undefined, faceFinishes: undefined }); }}>
                {t('Apply to all walls')}
              </button>
              {MATERIAL_GROUPS.map((g) => {
                const items = wallMaterials().filter((m) => m.group === g);
                if (!items.length) return null;
                return (
                  <div key={g}>
                    <div className="mat-group-title">{t(g)}</div>
                    <div className="swatches">
                      {items.map((m) => {
                        const src = materialUrl(m.id);
                        return (
                          <button
                            key={m.id}
                            className={`swatch ${displayedWallTexture?.src === src ? 'active' : ''}`}
                            style={{ backgroundImage: `url(${src})` }}
                            onClick={() => paintSelectedWall(displayedWallColor, { src, scaleCm: m.scaleCm, roughness: m.roughness, metalness: m.metalness })}
                            data-tip={t(m.name)} aria-label={t(m.name)}
                          >
                            <span className="sw-name">{t(m.name)}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
            <TextureCard
              label={t('Custom paint image')}
              texture={displayedWallTexture}
              defaultScale={100}
              onChange={(t) => paintSelectedWall(displayedWallColor, t)}
              onApplyAll={(t) => { for (const w of s.walls) s.updateWall(w.id, { texture: t, faceFinishes: undefined }); }}
              applyAllLabel={t('Apply to all walls')}
            />
            <button className="btn-danger" onClick={() => s.deleteById('wall', wall.id)}>
              <Trash2 className="icon" /> {t('Delete wall')}
            </button>
          </div>
        )}

        {room && (
          <div className="props">
            <div className="prop-card">
              <div className="prop-row">
                <label>{t('Name')}</label>
                <input type="text" value={t(room.name)} onChange={(e) => s.updateRoom(room.id, { name: e.target.value })} />
              </div>
              <div className="prop-row">
                <label>{t('Floor area')}</label>
                <span className="field-val">{formatArea(polygonArea(room.points), s.units)}</span>
              </div>
            </div>
            <OutdoorCard room={room} />
            <div className="prop-card">
              <div className="prop-title">{t('Roof over this area')}</div>
              <p className="prop-hint">
                {t('Puts a flat roof slab over this area, for a covered balcony, porch or entrance. It shows in 3D with Dollhouse off.')}
              </p>
              <label className="toggle-row">
                <input
                  type="checkbox"
                  checked={!!room.covered}
                  onChange={(e) => s.updateRoom(room.id, { covered: e.target.checked || undefined })}
                />
                <span>{t('Covered')}</span>
              </label>
            </div>
            {!room.outdoor && <StyleCard roomId={room.id} />}
            {!room.outdoor && (
            <div className="prop-card">
              <div className="prop-label">{t('Flooring')}</div>
              <div className="mat-group-title">{t('Basic')}</div>
              <div className="swatches">
                {FLOOR_MATERIALS.map((m) => (
                  <button
                    key={m.id}
                    className={`swatch ${!room.texture && room.floorMaterial === m.id ? 'active' : ''}`}
                    style={{ backgroundImage: `url(${floorThumbnail(m.kind, m.color)})` }}
                    onClick={() => s.updateRoom(room.id, { floorMaterial: m.id, texture: undefined })}
                    data-tip={t(m.name)} aria-label={t(m.name)}
                  >
                    <span className="sw-name">{t(m.name)}</span>
                  </button>
                ))}
              </div>
              {MATERIAL_GROUPS.map((g) => {
                const items = floorMaterials().filter((m) => m.group === g);
                if (!items.length) return null;
                return (
                  <div key={g}>
                    <div className="mat-group-title">{t(g)}</div>
                    <div className="swatches">
                      {items.map((m) => {
                        const src = materialUrl(m.id);
                        return (
                          <button
                            key={m.id}
                            className={`swatch ${room.texture?.src === src ? 'active' : ''}`}
                            style={{ backgroundImage: `url(${src})` }}
                            onClick={() => s.updateRoom(room.id, { floorMaterial: '', color: m.color, texture: { src, scaleCm: m.scaleCm, roughness: m.roughness, metalness: m.metalness } })}
                            data-tip={t(m.name)} aria-label={t(m.name)}
                          >
                            <span className="sw-name">{t(m.name)}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
            )}
            {!room.outdoor && (
            <TextureCard
              label={t('Custom floor image')}
              texture={room.texture}
              defaultScale={60}
              onChange={(t) => s.updateRoom(room.id, { texture: t })}
              onApplyAll={(t) => { for (const r of s.rooms) s.updateRoom(r.id, { texture: t }); }}
              applyAllLabel={t('Apply to all rooms')}
            />
            )}
            <button className="btn-danger" onClick={() => s.deleteById('room', room.id)}>
              <Trash2 className="icon" /> {t('Delete room')}
            </button>
          </div>
        )}

        {item && (
          <div className="props">
            <div className="prop-card">
              <div className="prop-row">
                <label>{t('Name')}</label>
                <input type="text" value={t(item.name)} onChange={(e) => s.updateFurniture(item.id, { name: e.target.value })} />
              </div>
              {isUserShape(item.type) ? (
                // A shape is sized like a building part, not a piece of
                // furniture: a roof slab over a terrace can be 10 m long, and
                // its height is its thickness (the tester's own words).
                <>
                  <NumberRow label={t('Length (cm)')} value={item.width} min={10} max={5000} onChange={(v) => s.updateFurniture(item.id, { width: v })} />
                  <NumberRow label={t('Width (cm)')} value={item.depth} min={10} max={5000} onChange={(v) => s.updateFurniture(item.id, { depth: v })} />
                  <NumberRow label={t('Thickness (cm)')} value={item.height} min={1} max={2000} onChange={(v) => s.updateFurniture(item.id, { height: v })} />
                  <NumberRow label={t('Height above floor (cm)')} value={Math.round(item.elevation ?? 0)} min={0} max={3000}
                    onChange={(v) => s.updateFurniture(item.id, { elevation: v })} />
                  <div className="prop-row">
                    <span aria-hidden="true" />
                    <input type="range" min={0} max={Math.max(300, (s.walls.reduce((m, w) => Math.max(m, w.height), 0) || 270) + 50)} step={5}
                      aria-label={t('Height above floor (cm)')}
                      value={Math.round(item.elevation ?? 0)}
                      onChange={(e) => s.updateFurniture(item.id, { elevation: Number(e.target.value) })} />
                  </div>
                  <p className="prop-hint">{t('Set the height above the floor to lift it, for a roof slab over a terrace, a shelf or a canopy.')}</p>
                </>
              ) : (
              <>
              <NumberRow label={t('Width (cm)')} value={item.width} min={10} max={500} onChange={(v) => s.updateFurniture(item.id, { width: v })} />
              <NumberRow label={t('Depth (cm)')} value={item.depth} min={10} max={500} onChange={(v) => s.updateFurniture(item.id, { depth: v })} />
              <NumberRow label={t('Height (cm)')} value={item.height} min={1} max={isStairs(item) ? 400 : 300} onChange={(v) => s.updateFurniture(item.id, { height: v })} />
              {/* A stair sized for the storey above is drawn onto it exactly
                  (lib/stairs.ts stairFitHeight): say so, or the number looks ignored. */}
              {isStairs(item) && (() => {
                const here = s.floors.find((f) => f.id === s.activeFloorId);
                const next = here && s.floors.filter((f) => f.elevation > here.elevation).sort((a, b) => a.elevation - b.elevation)[0];
                return next && here && stairFitHeight(item, next.elevation - here.elevation) !== item.height
                  ? <p className="prop-hint">{t('These stairs are drawn up to the floor above.')}</p>
                  : null;
              })()}
              {/* How high its base sits: an AC unit, a wall cabinet, a shelf.
                  Ceiling lights hang from the ceiling until a height is set. */}
              {(item.elevation != null || !['pendant', 'ceiling_light', 'spotlight', 'hung'].includes(CATALOG_BY_TYPE[item.type]?.shape ?? '')) && (
                <>
                  <NumberRow label={t('Height above floor (cm)')} value={Math.round(item.elevation ?? CATALOG_BY_TYPE[item.type]?.mountY ?? 0)} min={0} max={400}
                    onChange={(v) => s.updateFurniture(item.id, { elevation: v })} />
                  {/* The same height as a slider: typing a number on a phone is
                      slow, and this is the only height control in the 2D view. */}
                  <div className="prop-row">
                    <span aria-hidden="true" />
                    <input type="range" min={0} max={Math.max(50, (s.walls.reduce((m, w) => Math.max(m, w.height), 0) || 270) - item.height)} step={5}
                      aria-label={t('Height above floor (cm)')}
                      value={Math.round(item.elevation ?? CATALOG_BY_TYPE[item.type]?.mountY ?? 0)}
                      onChange={(e) => s.updateFurniture(item.id, { elevation: Number(e.target.value) })} />
                  </div>
                </>
              )}
              </>
              )}
            </div>
            <div className="prop-card">
              <div className="prop-row">
                <label>{t('Rotation')}</label>
                <input type="range" min={0} max={360} step={5} value={item.rotation}
                  onChange={(e) => s.updateFurniture(item.id, { rotation: Number(e.target.value) })} />
              </div>
              {/* Exact angle entry (tester ask): the slider is coarse on small
                  phones — Blender-style numeric input for precise rotations. */}
              <NumberRow label={t('Angle (°)')} value={item.rotation} min={0} max={360}
                onChange={(v) => s.updateFurniture(item.id, { rotation: v })} />
              <div className="quick-transform" role="group" aria-label={t('Quick direction controls')}>
                <button
                  onClick={() => s.updateFurniture(item.id, { rotation: (item.rotation + 270) % 360 })}
                  aria-label={t('Rotate left 90 degrees')}
                  data-tip={t('Rotate left 90 degrees')}
                >
                  <RotateCcw className="icon" /> <span>90°</span>
                </button>
                {isStairs(item) && (
                  <button
                    className="wide"
                    onClick={() => s.updateFurniture(item.id, { rotation: (item.rotation + 180) % 360 })}
                    aria-label={t('Reverse stairs')}
                    data-tip={t('Reverse stairs')}
                  >
                    <ArrowUpDown className="icon" /> <span>{t('Reverse')}</span>
                  </button>
                )}
                {stairTurns(item.type) && (
                  <button
                    className="wide"
                    onClick={() => s.updateFurniture(item.id, { mirrored: !item.mirrored })}
                    aria-label={t('Turn the other way')}
                    data-tip={t('Turn the other way')}
                  >
                    <ArrowLeftRight className="icon" /> <span>{t('Flip turn')}</span>
                  </button>
                )}
                {(item.type === 'kitchen_corner_cabinet' || item.type === 'kitchen_upper_corner') && (
                  <button
                    className="wide"
                    onClick={() => s.updateFurniture(item.id, { mirrored: !item.mirrored })}
                    aria-label={t('Flip corner')}
                    data-tip={t('Flip corner')}
                  >
                    <ArrowLeftRight className="icon" /> <span>{t('Flip corner')}</span>
                  </button>
                )}
                <button
                  onClick={() => s.updateFurniture(item.id, { rotation: (item.rotation + 90) % 360 })}
                  aria-label={t('Rotate right 90 degrees')}
                  data-tip={t('Rotate right 90 degrees')}
                >
                  <RotateCw className="icon" /> <span>90°</span>
                </button>
              </div>
              <div className="prop-row">
                <label>{t('Colour')}</label>
                <input type="color" value={item.color} onChange={(e) => s.updateFurniture(item.id, { color: e.target.value })} />
              </div>
              {hasFronts(item.type) && (
                <button className="btn block" style={{ marginTop: 10, minHeight: 36, height: 'auto', padding: '7px 10px', whiteSpace: 'normal', lineHeight: 1.25 }} onClick={() => s.applyKitchenColor(item.color)}>
                  {t('Apply colour to all kitchen units')}
                </button>
              )}
            </div>
            {isStairs(item) && (
              <div className="prop-card">
                <div className="prop-label">{t('Handrail')}</div>
                <div className="swap-chips">
                  {STAIR_RAILINGS.filter((r) => item.type !== 'stairs_spiral' || r.id === undefined || r.id === 'both').map((r) => (
                    <button
                      key={r.id ?? 'none'}
                      className={`swap-chip ${(item.type === 'stairs_spiral' ? (item.railing ? 'both' : undefined) : item.railing) === r.id ? 'on' : ''}`}
                      onClick={() => s.updateFurniture(item.id, { railing: r.id })}
                    >
                      {t(item.type === 'stairs_spiral' && r.id === 'both' ? 'Outer side' : r.label)}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {/* The posts a landing stands on (lib/stairBody.ts). A landing that
                rests on a wall needs none, so they can be switched off. */}
            {(item.type === 'stairs_l' || item.type === 'stairs_u') && (
              <div className="prop-card">
                <div className="prop-label">{t('Supports under the landing')}</div>
                <div className="swap-chips">
                  {[true, false].map((on) => (
                    <button
                      key={String(on)}
                      className={`swap-chip ${(item.supports !== false) === on ? 'on' : ''}`}
                      aria-pressed={(item.supports !== false) === on}
                      onClick={() => s.updateFurniture(item.id, { supports: on ? undefined : false })}
                    >
                      {on ? t('On') : t('Off')}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {/* A selected unit swaps to any other unit of its family (base /
                tall / wall) in place: same slot, facing, colour and worktop. */}
            {swapTargets(item.type).length > 0 && (
              <div className="prop-card">
                <div className="prop-label">{t('Kitchen unit')}</div>
                <div className="swap-chips">
                  {swapTargets(item.type).map((k) => {
                    const gated = !isPro && !!CATALOG_BY_TYPE[k.type]?.pro;
                    return (
                      <button
                        key={k.type}
                        className={`swap-chip ${item.type === k.type ? 'on' : ''}`}
                        onClick={() => {
                          // Pro appliances stay behind the same gate as the catalog.
                          if (gated && !requirePro('catalog', 'catalog:appliance')) return;
                          s.swapFurnitureType(item.id, k.type);
                        }}
                      >
                        {t(k.label)}
                        {gated && <Crown className="icon pro-pill" style={{ width: 11, height: 11 }} />}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            {item.type === 'wall_cabinet' && (
              <label className="prop-card">
                <input type="checkbox" checked={!!item.integratedHood}
                  onChange={e => s.updateFurniture(item.id, { integratedHood: e.target.checked })} /> {t('Extractor Hood')}
              </label>
            )}
            {['wall_cabinet','kitchen_upper_corner','kitchen_wall_microwave'].includes(item.type) && (
              <label className="prop-card">
                <input type="checkbox" checked={!!item.underLight}
                  onChange={e => s.updateFurniture(item.id, { underLight: e.target.checked })} /> {t('Under-cabinet LED')}
              </label>
            )}
            {hasFronts(item.type) && (
              <div className="prop-card">
                <div className="prop-label">{t('Handles')}</div>
                <div className="swap-chips">
                  {(['bar', 'none'] as const).map((style) => (
                    <button
                      key={style}
                      className={`swap-chip ${(item.handles ?? 'bar') === style ? 'on' : ''}`}
                      onClick={() => s.updateFurniture(item.id, { handles: style })}
                    >
                      {style === 'bar' ? t('Bar handles') : t('Handleless')}
                    </button>
                  ))}
                </div>
                <button className="btn block" style={{ marginTop: 10, minHeight: 36, height: 'auto', padding: '7px 10px', whiteSpace: 'normal', lineHeight: 1.25 }} onClick={() => s.applyKitchenHandles(item.handles ?? 'bar')}>
                  {t('Apply handles to all kitchen units')}
                </button>
              </div>
            )}
            {hasWorktop(item.type) && (
              <div className="prop-card">
                <div className="prop-label">{t('Worktop')}</div>
                <div className="swatches">
                  {worktopMaterials().map((m) => (
                    <button
                      key={m.id}
                      className={`swatch ${worktopId(item) === m.id ? 'active' : ''}`}
                      style={{ backgroundColor: m.color, backgroundImage: `url(${materialUrl(m.id)})` }}
                      onClick={() => s.updateFurniture(item.id, { worktop: m.id })}
                      data-tip={t(m.name)} aria-label={t(m.name)}
                    >
                      <span className="sw-name">{t(m.name)}</span>
                    </button>
                  ))}
                </div>
                <button className="btn block" style={{ marginTop: 12, minHeight: 36, height: 'auto', padding: '7px 10px', whiteSpace: 'normal', lineHeight: 1.25 }} onClick={() => s.applyKitchenWorktop(worktopId(item))}>
                  {t('Apply to all kitchen units')}
                </button>
              </div>
            )}
            <button className="btn-danger" onClick={() => s.deleteById('furniture', item.id)}>
              <Trash2 className="icon" /> {t('Delete object')}
            </button>
          </div>
        )}

        {opening && (
          <div className="props">
            <div className="prop-card">
              <div className="prop-row">
                <label>{t('Type')}</label>
                <select
                  value={opening.type}
                  onChange={(e) => {
                    const type = e.target.value as 'door' | 'window';
                    s.updateOpening(opening.id, {
                      type,
                      style: type === 'door' ? 'single' : 'standard',
                      sill: type === 'door' ? 0 : 90,
                      height: type === 'door' ? 205 : 120,
                    });
                  }}
                >
                  <option value="door">{t('Door')}</option>
                  <option value="window">{t('Window')}</option>
                </select>
              </div>
              <div className="prop-row">
                <label>{t('Style')}</label>
                {opening.type === 'door' ? (
                  <select
                    value={opening.style ?? 'single'}
                    onChange={(e) => {
                      const style = e.target.value as OpeningStyle;
                      if (isProStyle('door', style) && !requirePro('catalog', 'catalog:opening')) return;
                      s.updateOpening(opening.id, { style });
                    }}
                  >
                    <option value="single">{t('Single')}</option>
                    <option value="front">{t('Front door (panelled)')}</option>
                    <option value="front_glazed">{t('Front door (glazed)')}</option>
                    <option value="front_modern">{t('Front door (modern)')}</option>
                    <option value="front_spanish">{t('Front door (Spanish oak)')}{proMark('door', 'front_spanish')}</option>
                    <option value="double">{t('Double')}{proMark('door', 'double')}</option>
                    <option value="sliding">{t('Sliding')}{proMark('door', 'sliding')}</option>
                    <option value="pocket">{t('Pocket')}{proMark('door', 'pocket')}</option>
                    <option value="bifold">{t('Bi-fold')}{proMark('door', 'bifold')}</option>
                    <option value="garage">{t('Garage door')}</option>
                    <option value="shutter">{t('Rolling shutter')}</option>
                    <option value="passage">{t('Passage (no leaf)')}</option>
                    <option value="arch">{t('Arch (no leaf)')}{proMark('door', 'arch')}</option>
                  </select>
                ) : (
                  <select
                    value={opening.style ?? 'standard'}
                    onChange={(e) => {
                      const style = e.target.value as OpeningStyle;
                      if (isProStyle('window', style) && !requirePro('catalog', 'catalog:opening')) return;
                      s.updateOpening(opening.id, {
                        style,
                        ...(style === 'french' ? { sill: 0, height: 220 } : {}),
                      });
                    }}
                  >
                    <option value="standard">{t('Standard')}</option>
                    <option value="bay">{t('Bay')}</option>
                    <option value="french">{t('French (full height)')}{proMark('window', 'french')}</option>
                    <option value="casement">{t('Casement')}{proMark('window', 'casement')}</option>
                    <option value="sliding">{t('Sliding')}{proMark('window', 'sliding')}</option>
                  </select>
                )}
              </div>
              {(opening.type === 'window' ? opening.style !== 'bay' : opening.style === 'sliding' || opening.style === 'double' || opening.style === 'garage') && (
                <div className="prop-row">
                  <label>{t('Frame')}</label>
                  <select
                    value={opening.frame ?? 'white'}
                    onChange={(e) => {
                      const dark = e.target.value === 'black' || e.target.value === 'slim';
                      if (dark && !requirePro('catalog', 'catalog:opening')) return;
                      s.updateOpening(opening.id, { frame: dark ? (e.target.value as 'black' | 'slim') : undefined });
                    }}
                  >
                    <option value="white">{t('White')}</option>
                    <option value="black">{t('Black steel')}{isPro ? '' : ' 👑'}</option>
                    <option value="slim">{t('Black, no bars')}{isPro ? '' : ' 👑'}</option>
                  </select>
                </div>
              )}
              {opening.type === 'door' && !['passage', 'arch', 'garage', 'shutter'].includes(opening.style ?? '') && (
                <div className="quick-transform opening-flips" role="group" aria-label={t('Door direction controls')}>
                  <button
                    onClick={() => s.updateOpening(opening.id, { flipHinge: !opening.flipHinge })}
                    aria-label={t('Flip hinge side')}
                    data-tip={t('Flip hinge side')}
                  >
                    <ArrowLeftRight className="icon" /> <span>{t('Hinge')}</span>
                  </button>
                  <button
                    onClick={() => s.updateOpening(opening.id, { flipSwing: !opening.flipSwing })}
                    aria-label={t('Flip swing direction')}
                    data-tip={t('Flip swing direction')}
                  >
                    <ArrowUpDown className="icon" /> <span>{t('In / out')}</span>
                  </button>
                </div>
              )}
              <NumberRow label={t('Width (cm)')} value={opening.width} min={40} max={400} onChange={(v) => s.updateOpening(opening.id, { width: v })} />
              <NumberRow label={t('Height (cm)')} value={opening.height} min={40} max={300} onChange={(v) => s.updateOpening(opening.id, { height: v })} />
              {opening.type === 'window' && (
                <NumberRow label={t('Sill height (cm)')} value={opening.sill} min={0} max={200} onChange={(v) => s.updateOpening(opening.id, { sill: v })} />
              )}
              <NumberRow
                label={t('Position (cm)')}
                value={Math.round(opening.offset * openingWallLen)}
                min={0}
                max={Math.round(openingWallLen)}
                onChange={(v) => openingWallLen > 0 && s.updateOpening(opening.id, { offset: Math.max(0, Math.min(1, v / openingWallLen)) })}
              />
            </div>
            <button className="btn-danger" onClick={() => s.deleteById('opening', opening.id)}>
              <Trash2 className="icon" /> {opening.type === 'door' ? t('Delete door') : t('Delete window')}
            </button>
          </div>
        )}
      </div>
    </aside>
  );
}

/** One-tap coordinated looks: wall paint + flooring, per room or whole home. */
function StyleCard({ roomId }: { roomId: string }) {
  const s = useDesign();
  const t = useI18n();
  const [wholeHome, setWholeHome] = useState(false);
  return (
    <div className="prop-card">
      <div className="prop-label" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        {t('Room styles')}
        <label className="style-scope">
          <input type="checkbox" checked={wholeHome} onChange={(e) => setWholeHome(e.target.checked)} />
          {t('Whole home')}
        </label>
      </div>
      <div className="style-grid">
        {ROOM_STYLES.map((st) => {
          const mat = FLOOR_MATERIALS.find((m) => m.id === st.floorMaterial);
          return (
            <button
              key={st.id}
              className="style-chip"
              data-tip={`${t(st.name)} — ${t(mat?.name ?? '')}`} aria-label={`${t(st.name)} — ${t(mat?.name ?? '')}`}
              onClick={() => s.applyRoomStyle(wholeHome ? 'all' : roomId, st.id)}
            >
              <span
                className="style-thumb"
                style={{ backgroundImage: mat ? `url(${floorThumbnail(mat.kind, mat.color)})` : undefined }}
              >
                <span className="style-wall" style={{ background: st.wallColor }} />
              </span>
              <span className="style-name">{t(st.name)}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Upload / preview / rescale a user-provided image texture. */
function TextureCard({
  label,
  texture,
  defaultScale,
  onChange,
  onApplyAll,
  applyAllLabel,
}: {
  label: string;
  texture?: CustomTexture;
  defaultScale: number;
  onChange: (texture: CustomTexture | undefined) => void;
  onApplyAll?: (texture: CustomTexture | undefined) => void;
  applyAllLabel?: string;
}) {
  const t = useI18n();
  const onFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const { src } = await prepareTextureImage(file);
      onChange({ src, scaleCm: texture?.scaleCm ?? defaultScale });
    } catch {
      toast.error(t("Couldn't load that image."));
    }
  };
  return (
    <div className="prop-card">
      <div className="prop-label">{label}</div>
      {texture ? (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: '64px 1fr', gap: 10, alignItems: 'center', marginBottom: 10 }}>
            <div
              style={{
                width: 64,
                height: 64,
                borderRadius: 8,
                border: '1px solid var(--border, #d0d3d8)',
                backgroundImage: `url(${texture.src})`,
                backgroundSize: 'cover',
                backgroundPosition: 'center',
              }}
              aria-label={t('Texture preview')}
            />
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <label className="btn block" style={{ height: 30, fontSize: 12, cursor: 'pointer' }}>
                <ImageIcon className="icon" /> {t('Replace')}
                <input type="file" accept="image/*" style={{ display: 'none' }} onChange={(e) => onFile(e.target.files?.[0])} />
              </label>
              <button className="btn block" style={{ height: 30, fontSize: 12 }} onClick={() => onChange(undefined)}>
                {t('Remove')}
              </button>
            </div>
          </div>
          <div className="prop-row" style={{ alignItems: 'center' }}>
            <label style={{ minWidth: 0 }}>{t('Pattern size (cm)')}</label>
            <input
              type="range"
              min={5}
              max={400}
              step={1}
              value={Math.round(texture.scaleCm)}
              onChange={(e) => onChange({ ...texture, scaleCm: Number(e.target.value) })}
            />
          </div>
          <div className="prop-row">
            <label>{t('Real-world tile size')}</label>
            <NumberInput
              value={texture.scaleCm}
              min={5}
              max={400}
              step={1}
              onChange={(v) => onChange({ ...texture, scaleCm: v })}
              ariaLabel={t('Real-world tile size')}
            />
          </div>
          {onApplyAll && (
            <button className="btn block" style={{ marginTop: 8, height: 34 }} onClick={() => onApplyAll(texture)}>
              {applyAllLabel ?? t('Apply everywhere')}
            </button>
          )}
        </>
      ) : (
        <label className="btn primary block" style={{ height: 38, cursor: 'pointer' }}>
          <ImageIcon className="icon" /> {t('Upload image')}
          <input
            type="file"
            accept="image/*"
            style={{ display: 'none' }}
            onChange={(e) => onFile(e.target.files?.[0])}
          />
        </label>
      )}
    </div>
  );
}

/**
 * A number box you can actually retype.
 *
 * Every one of these used to clamp on each keystroke, straight into the store.
 * That makes the field fight you: clearing "250" leaves "", which parses as 0,
 * clamps to the minimum and rewrites the box to "10" with the caret after it —
 * so the next keystroke gives "101", not "1", and reaching 160 means threading
 * a digit into a number the field keeps putting back.
 *
 * Reported by a tester: "Erasing 250 sets the field to 10. I cannot backspace
 * and type 160... let the user put any number in the field, then add
 * constraints upon validation rather than during the typing."
 *
 * So: while focused the box holds exactly what was typed, unclamped, including
 * empty and half-finished states. A value that is ALREADY legal still commits
 * live, because watching the plan resize as you type is most of the point of
 * this panel; only out-of-range and mid-typing states are held back. Blur or
 * Enter clamps and commits; Escape abandons the edit.
 */
function NumberInput({
  value, min, max, step, format = (n: number) => String(Math.round(n)), onChange, ariaLabel,
}: {
  value: number;
  min: number;
  max?: number;
  step?: number;
  format?: (n: number) => string;
  onChange: (v: number) => void;
  ariaLabel?: string;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const clamp = (n: number) => Math.max(min, max === undefined ? n : Math.min(max, n));

  const commit = (raw: string) => {
    setDraft(null);
    const n = Number(raw);
    // An empty or unparseable box reverts to the live value. Snapping it to the
    // minimum instead would silently resize the object the moment someone
    // cleared the field and looked away.
    if (raw.trim() === '' || !Number.isFinite(n)) return;
    onChange(clamp(n));
  };

  return (
    <input
      type="number"
      inputMode="decimal"
      aria-label={ariaLabel}
      value={draft ?? format(value)}
      min={min}
      max={max}
      step={step}
      onChange={(e) => {
        const raw = e.target.value;
        setDraft(raw);
        const n = Number(raw);
        if (raw.trim() !== '' && Number.isFinite(n) && n === clamp(n)) onChange(n);
      }}
      onBlur={(e) => commit(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          commit(e.currentTarget.value);
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          setDraft(null);
          e.currentTarget.blur();
        }
      }}
    />
  );
}

function NumberRow({
  label, value, min, max, onChange,
}: { label: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <div className="prop-row">
      <label>{label}</label>
      <NumberInput value={value} min={min} max={max} onChange={onChange} ariaLabel={label} />
    </div>
  );
}

function BackgroundProps() {
  const s = useDesign();
  const t = useI18n();
  const bg = s.background!;
  // 'Undo straighten' needs the kept original, which lives in IndexedDB.
  const [canUndo, setCanUndo] = useState(false);
  const straightened = bg.straighten;
  useEffect(() => {
    let alive = true;
    if (!straightened) {
      setCanUndo(false);
      return;
    }
    void useDesign.getState().canUnstraighten().then((ok) => { if (alive) setCanUndo(ok); });
    return () => { alive = false; };
  }, [straightened]);
  return (
    <div className="props">
      <div className="prop-card">
        <div className="prop-label">{t('Imported plan')}</div>
        <div className="prop-row">
          <label>{t('Opacity')}</label>
          <input type="range" min={0.1} max={1} step={0.05} value={bg.opacity}
            onChange={(e) => s.updateBackground({ opacity: Number(e.target.value) })} />
        </div>
        <div className="prop-row">
          <label>{t('Scale (cm/px)')}</label>
          <NumberInput
            value={bg.scale}
            min={0.01}
            step={0.01}
            format={(n) => String(Number(n.toFixed(3)))}
            onChange={(v) => s.updateBackground({ scale: v })}
            ariaLabel={t('Scale (cm/px)')}
          />
        </div>
        <div className="prop-row">
          <label>{t('Rotation')}</label>
          <input type="range" min={0} max={360} step={1} value={bg.rotation}
            onChange={(e) => s.updateBackground({ rotation: Number(e.target.value) })} />
        </div>
        <div className="straighten-row">
          <button className="btn" onClick={() => useStraightenUi.getState().setOpen(true)}>
            {t('Straighten photo')}
          </button>
          {canUndo && (
            <button className="btn" onClick={() => void s.unstraightenBackground()}>
              {t('Undo straighten')}
            </button>
          )}
        </div>
      </div>
      <button className="btn-danger" onClick={() => s.setBackground(null)}>
        <Trash2 className="icon" /> {t('Remove background plan')}
      </button>
    </div>
  );
}

function WallPanelEditor({wall,face,furniture,onChange}: {
  wall: PanelWall; face?: PanelFace; furniture: PanelItem[]; onChange: (p: WallPanel[])=>void;
}) {
  const panels = wall.panels ?? [];
  const [selected, select] = useState(Math.max(0, panels.findIndex(p =>
    face && p.side===face.side && p.start<face.end && p.end>face.start)));
  const index = Math.min(selected,panels.length-1);
  const p = panels[index];
  const length = Math.hypot(wall.end.x-wall.start.x,wall.end.y-wall.start.y);
  const kind = finishes[p?.finish]?.[1];
  const tiled = patternTypes.includes(kind);
  const add = (auto:boolean) => {
    const next = newPanel(auto?'finger':'limestone',face ?? {side:1,start:0,end:1},wall.height,auto);
    if (!face && auto && !panelRects(wall,next,furniture).length) next.side=-1;
    select(panels.length);
    onChange([...panels,next]);
  };
  const set = (patch: Partial<WallPanel>) =>
    onChange(panels.map((item,i)=>i===index ? {...item,...patch} : item));
  const style = (finish: FinishKey) => {
    const [, , width, tileHeight, color] = finishes[finish];
    set({finish,width,tileHeight,color});
  };
  const number = (label:string,value:number,min:number,max:number,change:(n:number)=>void) =>
    <NumberRow label={label} value={value} min={min} max={max} onChange={change}/>;
  return <div className="prop-card" style={{display:'grid',gap:7}}>
    <div className="prop-label">Wall tiles &amp; splashbacks</div>
    <div style={{display:'flex',gap:4,flexWrap:'wrap'}}>
      <button className="btn" onClick={()=>add(false)}>Add wall tiles</button>
      <button className="btn" onClick={()=>add(true)}>Auto splashback</button>
    </div>
    {p && <>
      <select aria-label="Panel" value={index} onChange={e=>select(Number(e.target.value))}>
        {panels.map((item,i)=><option key={i} value={i}>{i+1}. {item.auto?'Splashback':'Panel'} {item.side===1?'A':'B'} / {finishes[item.finish]?.[0]}</option>)}
      </select>
      <select aria-label="Panel finish" value={p.finish} onChange={e=>style(e.target.value as FinishKey)}>
        {(Object.keys(finishes) as FinishKey[]).filter(k=>p.auto || k!=='match').map(k=>
          <option key={k} value={k}>{finishes[k][0]}</option>)}
      </select>
      <button className="btn" onClick={()=>set({side:p.side===1?-1:1})}>Flip to side {p.side===1?'B':'A'}</button>
      {number('Start (cm)',p.start*length,0,p.end*length-1,n=>set({start:n/length}))}
      {number('End (cm)',p.end*length,p.start*length+1,length,n=>set({end:n/length}))}
      {p.auto ? <small>{panelRects(wall,p,furniture).length ?
        'Follows worktops to cupboards or 60 cm above the counter.' :
        'No worktop here. Flip sides or move cabinets against this wall.'}</small> :
        <>
          <div style={{display:'flex',gap:5}}>
            <button className="btn" onClick={()=>set({bottom:0,top:wall.height})}>Full height</button>
            <button className="btn" onClick={()=>set({bottom:0,top:wall.height/2})}>Half height</button>
          </div>
          {number('Bottom (cm)',p.bottom,0,p.top-1,bottom=>set({bottom}))}
          {number('Top (cm)',p.top,p.bottom+1,wall.height,top=>set({top}))}
        </>}
      {tiled && <>
        {kind!=='herringbone' && number('Tile width (cm)',p.width,2,200,width=>set({width}))}
        {number(kind==='herringbone'?'Short edge (2:1, cm)':'Tile height (cm)',p.tileHeight,2,200,tileHeight=>set({tileHeight}))}
        {number('Joint (mm)',p.joint,1,10,joint=>set({joint}))}
        <label className="prop-row">Grout<input type="color" value={p.grout} onChange={e=>set({grout:e.target.value})}/></label>
      </>}
      {(tiled || kind==='solid') && <label className="prop-row">Colour<input type="color" value={p.color} onChange={e=>set({color:e.target.value})}/></label>}
      {kind!=='solid' && <label><input type="checkbox" checked={p.vertical} onChange={()=>set({vertical:!p.vertical})}/> Rotate 90 degrees</label>}
      <button className="btn" onClick={()=>onChange(panels.filter((_,i)=>i!==index))}>Remove panel</button>
    </>}
  </div>;
}
