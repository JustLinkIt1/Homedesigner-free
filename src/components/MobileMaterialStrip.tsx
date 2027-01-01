import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { FLOOR_MATERIALS, OUTDOOR_MATERIALS } from '../data/furnitureCatalog';
import { MATERIAL_GROUPS, WALL_PAINTS, floorMaterials, materialUrl, swatchUrl, wallMaterials } from '../data/materials';
import { tapLight } from '../lib/haptics';
import { useI18n } from '../lib/i18n';
import { floorThumbnail } from '../lib/texturePaint';
import { finishForFace, withFaceFinish } from '../lib/wallFaces';
import { useDesign } from '../store/designStore';

interface Swatch {
  key: string;
  name: string;
  style: CSSProperties;
  active: boolean;
  apply: () => void;
}
interface Group {
  key: string;
  label: string;
  swatches: Swatch[];
}

/**
 * Paint and materials for the selected wall or floor, one tap away on a phone.
 *
 * They used to live only in the full-height Edit sheet, below the size and
 * roof cards: select, More, scroll, pick — and the sheet covered the surface
 * being changed (the Boss, 5 Dec 2026: "on mobile you have to scroll down to
 * do that"). This is one row above the selection dock that scrolls sideways,
 * with a tab per material family, so the plan or the 3D view stays in sight
 * and every pick shows at once. It writes through the same store calls as the
 * sheet, so each pick is one undo step. The same row serves 2D and 3D.
 */
export default function MobileMaterialStrip() {
  const s = useDesign(useShallow((st) => ({
    selection: st.selection,
    walls: st.walls,
    rooms: st.rooms,
    updateWall: st.updateWall,
    updateRoom: st.updateRoom,
  })));
  const t = useI18n();
  const rowRef = useRef<HTMLDivElement>(null);
  const { selection } = s;
  const wall = selection.kind === 'wall' ? s.walls.find((w) => w.id === selection.id) : undefined;
  const room = selection.kind === 'room' ? s.rooms.find((r) => r.id === selection.id) : undefined;

  const groups = useMemo<Group[]>(() => {
    if (wall) {
      const face = selection.wallFace;
      const finish = finishForFace(wall, face);
      const color = finish?.color ?? wall.color ?? '#ffffff';
      const texture = finish?.texture ?? wall.texture;
      const paint = (next: string, tex?: typeof texture) => {
        const current = useDesign.getState().walls.find((w) => w.id === wall.id);
        if (!current) return;
        s.updateWall(wall.id, face
          ? { faceFinishes: withFaceFinish(current, face, { color: next, texture: tex }) }
          : { color: next, texture: tex });
      };
      const out: Group[] = [{
        key: 'paint',
        label: 'Paint',
        swatches: WALL_PAINTS.map((c) => ({
          key: c,
          name: c,
          style: { background: c },
          active: !texture && color.toLowerCase() === c.toLowerCase(),
          apply: () => paint(c, undefined),
        })),
      }];
      for (const g of MATERIAL_GROUPS) {
        const items = wallMaterials().filter((m) => m.group === g);
        if (!items.length) continue;
        out.push({
          key: g,
          label: g,
          swatches: items.map((m) => {
            const src = materialUrl(m.id);
            return {
              key: m.id,
              name: m.name,
              style: { backgroundImage: `url(${swatchUrl(m.id)})` },
              active: texture?.src === src,
              apply: () => paint(color, { src, scaleCm: m.scaleCm, roughness: m.roughness, metalness: m.metalness }),
            };
          }),
        });
      }
      return out;
    }
    if (room?.outdoor) {
      return [{
        key: 'outdoor',
        label: 'Outdoor surface',
        swatches: OUTDOOR_MATERIALS.map((m) => ({
          key: m.id,
          name: m.name,
          style: { background: m.color },
          active: room.floorMaterial === m.id,
          apply: () => s.updateRoom(room.id, { floorMaterial: m.id, color: m.color, texture: undefined }),
        })),
      }];
    }
    if (room) {
      const out: Group[] = [{
        key: 'basic',
        label: 'Basic',
        swatches: FLOOR_MATERIALS.map((m) => ({
          key: m.id,
          name: m.name,
          style: { backgroundImage: `url(${floorThumbnail(m.kind, m.color)})` },
          active: !room.texture && room.floorMaterial === m.id,
          apply: () => s.updateRoom(room.id, { floorMaterial: m.id, texture: undefined }),
        })),
      }];
      for (const g of MATERIAL_GROUPS) {
        const items = floorMaterials().filter((m) => m.group === g);
        if (!items.length) continue;
        out.push({
          key: g,
          label: g,
          swatches: items.map((m) => {
            const src = materialUrl(m.id);
            return {
              key: m.id,
              name: m.name,
              style: { backgroundImage: `url(${swatchUrl(m.id)})` },
              active: room.texture?.src === src,
              apply: () => s.updateRoom(room.id, {
                floorMaterial: '',
                color: m.color,
                texture: { src, scaleCm: m.scaleCm, roughness: m.roughness, metalness: m.metalness },
              }),
            };
          }),
        });
      }
      return out;
    }
    return [];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wall, room, selection.wallFace]);

  const activeGroup = groups.find((g) => g.swatches.some((x) => x.active))?.key ?? groups[0]?.key;
  const [tab, setTab] = useState(activeGroup);

  // Open on the family in use, with the current finish in view.
  useEffect(() => {
    setTab(activeGroup);
    const row = rowRef.current;
    const on = row?.querySelector<HTMLElement>('.mms-swatch.on') ?? row?.querySelector<HTMLElement>('.mms-swatch');
    if (row && on) row.scrollLeft = Math.max(0, on.offsetLeft - row.clientWidth / 2 + on.offsetWidth / 2);
    // Only when another surface is selected: a pick must not move the row.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selection.id]);

  if (!groups.length) return null;

  const showGroup = (key: string) => {
    tapLight();
    setTab(key);
    const row = rowRef.current;
    const first = row?.querySelector<HTMLElement>(`[data-group="${CSS.escape(key)}"]`);
    if (row && first) row.scrollTo({ left: Math.max(0, first.offsetLeft - 10), behavior: 'smooth' });
  };

  // The tab follows the row as it is swiped.
  const onScroll = () => {
    const row = rowRef.current;
    if (!row) return;
    const probe = row.scrollLeft + row.clientWidth * 0.35;
    let current = groups[0].key;
    for (const el of row.querySelectorAll<HTMLElement>('[data-group]')) {
      if (el.offsetLeft <= probe) current = el.dataset.group ?? current;
    }
    setTab((prev) => (prev === current ? prev : current));
  };

  const customColor = wall ? (finishForFace(wall, selection.wallFace)?.color ?? wall.color ?? '#ffffff') : null;

  return (
    <div
      className="mobile-material-strip"
      role="group"
      aria-label={t(wall ? (selection.wallFace ? 'Wall section paint' : 'Wall paint') : room?.outdoor ? 'Outdoor surface' : 'Flooring')}
    >
      {groups.length > 1 && (
        <div className="mms-tabs">
          {groups.map((g) => (
            <button key={g.key} className={tab === g.key ? 'on' : ''} onClick={() => showGroup(g.key)}>
              {t(g.label)}
            </button>
          ))}
        </div>
      )}
      <div className="mms-row" ref={rowRef} onScroll={onScroll}>
        {groups.map((g) => (
          <div className="mms-group" key={g.key} data-group={g.key}>
            {g.swatches.map((x) => (
              <button
                key={x.key}
                className={`mms-swatch ${x.active ? 'on' : ''}`}
                style={x.style}
                aria-label={t(x.name)}
                aria-pressed={x.active}
                onClick={() => {
                  tapLight();
                  x.apply();
                }}
              />
            ))}
            {g.key === 'paint' && customColor && (
              <label className="mms-swatch mms-custom" style={{ background: customColor }} aria-label={t('Custom color')}>
                <span aria-hidden="true">+</span>
                <input
                  type="color"
                  value={customColor}
                  onChange={(e) => {
                    const current = useDesign.getState().walls.find((w) => w.id === wall!.id);
                    if (!current) return;
                    const face = selection.wallFace;
                    s.updateWall(current.id, face
                      ? { faceFinishes: withFaceFinish(current, face, { color: e.target.value, texture: undefined }) }
                      : { color: e.target.value, texture: undefined });
                  }}
                />
              </label>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
