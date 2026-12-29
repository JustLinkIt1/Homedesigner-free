import { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { materialUrl } from '../data/materials';
import { useI18n } from '../lib/i18n';
import { worktopId } from '../lib/kitchenUnits';
import { roomFaces } from '../lib/roomPlanner';
import { tileSwatch } from '../lib/tilePattern';
import { finishes, jointOf, hasWorktopOn, newPanel, panelOn, panelRects, patternTypes, withPanel, type FinishKey } from '../lib/wallPanels';
import { useDesign } from '../store/designStore';
import type { FurnitureItem, Wall, WallFaceRange, WallPanel } from '../types';
import { NumberInput } from './NumberInput';

// Wall tiles and splashbacks: tap a picture and the wall wears it. Built on
// Codex's wall panels (lib/wallPanels.ts). The same pictures show at a wall and,
// for the splashback, at a kitchen unit.

const ALL = Object.keys(finishes) as FinishKey[];

function Finishes({ value, match, onPick }: { value?: FinishKey; match?: string; onPick: (finish: FinishKey | null) => void }) {
  const t = useI18n();
  return (
    <div className="swatches tile-swatches">
      <button className={`swatch tile-none ${value ? '' : 'active'}`} data-tip={t('No tiles')} aria-label={t('No tiles')} aria-pressed={!value} onClick={() => onPick(null)}>
        <span className="sw-name">{t('No tiles')}</span>
      </button>
      {ALL.filter((key) => key !== 'match' || match).map((key) => {
        const [name, kind, , , color] = finishes[key];
        const image = key === 'match' ? materialUrl(match!) : tileSwatch(key) ?? (kind === 'solid' ? null : materialUrl(kind));
        return (
          <button key={key} className={`swatch ${value === key ? 'active' : ''}`} style={{ backgroundColor: color, backgroundImage: image ? `url(${image})` : undefined }}
            data-tip={t(name)} aria-label={t(name)} aria-pressed={value === key} onClick={() => onPick(key)}>
            <span className="sw-name">{t(name).replace('Herringbone', 'Herring\u00ADbone')}</span>
          </button>
        );
      })}
    </div>
  );
}

/** The same panel in another finish: its place stays, its tile size, colour and joints are the new finish's own. */
const refinished = (panel: WallPanel, finish: FinishKey): WallPanel => {
  const [, , width, tileHeight, color] = finishes[finish];
  return { ...panel, finish, width, tileHeight, color, ...jointOf(finish), vertical: false };
};

function Row({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <div className="prop-row">
      <label>{label}</label>
      <NumberInput value={Math.round(value * 10) / 10} min={min} max={max} onChange={onChange} ariaLabel={label} />
    </div>
  );
}

/** Tiles for one wall. A wall between two rooms has a side for each, called by the room's name. */
export function WallTilesCard({ wall, face }: { wall: Wall; face?: WallFaceRange }) {
  const t = useI18n();
  const { rooms, furniture, setWallPanels } = useDesign(useShallow((st) => ({ rooms: st.rooms, furniture: st.furniture, setWallPanels: st.setWallPanels })));
  const [chosen, choose] = useState(0);

  const named = rooms.flatMap((room) => roomFaces(wall, room).map((f) => ({ face: f, name: t(room.name) })));
  const faces = face
    ? [{ face, name: '' }]
    : named.length ? named : [{ face: { start: 0, end: 1, side: 1 as const }, name: t('This side') }, { face: { start: 0, end: 1, side: -1 as const }, name: t('Other side') }];
  const here = faces[Math.min(chosen, faces.length - 1)].face;
  const panel = panelOn(wall, here);
  const kitchen = hasWorktopOn(wall, here, furniture);
  const length = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);

  const save = (next: WallPanel | null) => setWallPanels([{ id: wall.id, panels: withPanel(wall, here, next) }]);
  const set = (patch: Partial<WallPanel>) => panel && save({ ...panel, ...patch });
  const pick = (finish: FinishKey | null) =>
    save(!finish ? null : panel ? refinished(panel, finish) : newPanel(finish, here, wall.height, kitchen));

  const full = !!panel && !panel.auto && panel.bottom <= 0 && panel.top >= wall.height;
  const half = !!panel && !panel.auto && panel.bottom <= 0 && Math.abs(panel.top - wall.height / 2) < 1;
  const kind = panel ? finishes[panel.finish][1] : '';
  const tiled = patternTypes.includes(kind);
  const worktop = panel?.auto ? panelRects(wall, { ...panel, finish: 'match' }, furniture)[0]?.image : undefined;
  // "Match worktop" has nothing to match once the panel no longer follows one.
  const manual = (patch: Partial<WallPanel>) =>
    panel && save({ ...(panel.finish === 'match' ? refinished(panel, 'marble') : panel), auto: false, ...patch });

  return (
    <div className="prop-card">
      <div className="prop-label">{t('Wall tiles')}</div>
      {faces.length > 1 && (
        <div className="seg tile-sides" role="group" aria-label={t('Wall tiles')}>
          {faces.map((f, i) => (
            <button key={i} className={f.face === here ? 'active' : ''} aria-pressed={f.face === here} onClick={() => choose(i)}>{f.name}</button>
          ))}
        </div>
      )}
      <Finishes value={panel?.finish} match={worktop} onPick={pick} />
      {panel && (
        <>
          <div className="seg tile-sides" role="group" aria-label={t('Wall tiles')}>
            <button className={full ? 'active' : ''} aria-pressed={full} onClick={() => manual({ bottom: 0, top: wall.height })}>{t('Full height')}</button>
            <button className={half ? 'active' : ''} aria-pressed={half} onClick={() => manual({ bottom: 0, top: wall.height / 2 })}>{t('Half height')}</button>
            {(kitchen || panel.auto) && (
              <button className={panel.auto ? 'active' : ''} aria-pressed={panel.auto} onClick={() => set({ auto: true })}>{t('Splashback')}</button>
            )}
          </div>
          {panel.auto && (
            <p className="prop-hint">{kitchen
              ? t('Fills the wall between the worktop and the wall cabinets, and follows them when you move them.')
              : t('No kitchen units stand against this wall now, so there is no splashback to see.')}</p>
          )}
          <details className="tile-more">
            <summary>{t('Size and colour')}</summary>
            {tiled && kind !== 'herringbone' && <Row label={t('Tile width (cm)')} value={panel.width} min={2} max={200} onChange={(width) => set({ width })} />}
            {tiled && <Row label={t('Tile height (cm)')} value={panel.tileHeight} min={2} max={200} onChange={(tileHeight) => set({ tileHeight })} />}
            {tiled && <Row label={t('Joint (mm)')} value={panel.joint} min={1} max={10} onChange={(joint) => set({ joint })} />}
            {(tiled || kind === 'solid') && (
              <div className="prop-row"><label>{t('Colour')}</label><input type="color" aria-label={t('Colour')} value={panel.color} onChange={(e) => set({ color: e.target.value })} /></div>
            )}
            {tiled && (
              <div className="prop-row"><label>{t('Grout')}</label><input type="color" aria-label={t('Grout')} value={panel.grout} onChange={(e) => set({ grout: e.target.value })} /></div>
            )}
            {kind !== 'solid' && (
              <div className="prop-row"><label>{t('Turn 90°')}</label><input type="checkbox" aria-label={t('Turn 90°')} checked={panel.vertical} onChange={() => set({ vertical: !panel.vertical })} /></div>
            )}
            {!panel.auto && (
              <>
                <Row label={t('Bottom (cm)')} value={panel.bottom} min={0} max={Math.max(0, Math.min(panel.top, wall.height) - 1)} onChange={(bottom) => set({ bottom })} />
                <Row label={t('Top (cm)')} value={Math.min(panel.top, wall.height)} min={panel.bottom + 1} max={wall.height} onChange={(top) => set({ top })} />
              </>
            )}
            <Row label={t('From (cm)')} value={panel.start * length} min={here.start * length} max={panel.end * length - 1} onChange={(v) => set({ start: v / length })} />
            <Row label={t('To (cm)')} value={panel.end * length} min={panel.start * length + 1} max={here.end * length} onChange={(v) => set({ end: v / length })} />
          </details>
        </>
      )}
    </div>
  );
}

/** At a kitchen unit: one tap for the splashback along the whole kitchen of its room. */
export function SplashbackCard({ item }: { item: FurnitureItem }) {
  const t = useI18n();
  const { walls, rooms, furniture, setWallPanels } = useDesign(useShallow((st) => ({ walls: st.walls, rooms: st.rooms, furniture: st.furniture, setWallPanels: st.setWallPanels })));
  const every = walls.flatMap((wall) => {
    const faces = rooms.flatMap((room) => roomFaces(wall, room).map((face) => ({ wall, face, room: room.id as string | null })));
    const known = faces.length ? faces : ([1, -1] as const).map((side) => ({ wall, face: { start: 0, end: 1, side }, room: null }));
    return known.filter((f) => hasWorktopOn(wall, f.face, furniture));
  });
  const mine = every.find((f) => hasWorktopOn(f.wall, f.face, [item]));
  if (!mine) return null;
  const kitchen = every.filter((f) => f.room === mine.room);
  const now = panelOn(mine.wall, mine.face);

  const pick = (finish: FinishKey | null) => {
    // Two rooms can share a wall, so its panels are built up face by face.
    const next = new Map<string, WallPanel[] | undefined>();
    for (const { wall, face } of kitchen) {
      const current = { ...wall, panels: next.has(wall.id) ? next.get(wall.id) : wall.panels };
      const before = panelOn(current, face);
      // Tiles someone chose for the whole wall are theirs: only the one at this unit changes.
      if (before && !before.auto && wall !== mine.wall) continue;
      next.set(wall.id, withPanel(current, face, finish ? newPanel(finish, face, wall.height, true) : null));
    }
    setWallPanels([...next].map(([id, panels]) => ({ id, panels })));
  };

  return (
    <div className="prop-card">
      <div className="prop-label">{t('Splashback')}</div>
      <Finishes value={now?.finish} match={worktopId(item)} onPick={pick} />
    </div>
  );
}
