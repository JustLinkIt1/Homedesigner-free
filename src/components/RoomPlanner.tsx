import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Fan, Minus, Plus, Redo2, RotateCcw, RotateCw, Trash2, Undo2, X } from 'lucide-react';
import { useDesign } from '../store/designStore';
import { useProStore } from '../store/proStore';
import { useI18n } from '../lib/i18n';
import { formatArea, formatLength } from '../lib/units';
import { polygonArea } from '../lib/geometry';
import { isolateRoom, roomAngle, refitPiece, settlePiece, turnInRoom } from '../lib/roomPlanner';
import { useRemoteCatalog } from '../lib/remoteCatalog';
import { catalogEntryMatches } from '../lib/catalogSearch';
import { isSurfacePlaceable, isWallPlaceable, supportElevationAt } from '../lib/furniturePlacement';
import { selectionTick, tapMedium } from '../lib/haptics';
import { CATALOG_BY_TYPE, FLOOR_BY_ID, FLOOR_MATERIALS, type CatalogEntry } from '../data/furnitureCatalog';
import { topPicture } from '../lib/topPicture';
import { materialUrl } from '../data/materials';
import { ROOM_STYLES } from '../data/roomStyles';
import type { FurnitureItem, Point, Room } from '../types';
import { RoomScope } from './RoomScope';
import RoomPlan2D from './RoomPlan2D';
import './roomPlanner.css';
import { isUnit } from '../lib/kitchenDrawing';
import { swapTargets } from '../lib/kitchenUnits';
import { requirePro } from '../lib/pro';
import Free3DClock, { open3DWall } from './Free3DClock';

const KitchenDrawings = lazy(() => import('./KitchenDrawings'));
const Scene3D = lazy(() => import('./Viewer3D/Scene3D'));
const paints = ['#fcf9ef','#d4c3a9','#c7957b','#a55b46','#e9c2c6','#b7c5ad','#547668','#294453','#68749c','#303136'];
const tabs = ['Objects', 'Room styles', 'Flooring', 'Wall paint'] as const;
const floorStyle = (id: string) => {
  const mat = FLOOR_BY_ID[id];
  return { backgroundColor: mat?.color, backgroundImage: mat?.texture ? 'url(' + materialUrl(mat.texture) + ')' : undefined };
};

export default function RoomPlanner({ room, rooms, choose, close, webgl, unlimited3D }: {
  room: Room; rooms: Room[]; choose: (id: string) => void; close: () => void; webgl: boolean;
  /** The competition home: 3D time is not counted (App.tsx). */
  unlimited3D: boolean;
}) {
  const t = useI18n();
  const floor = useDesign(s => s.activeFloorId);
  const walls = useDesign(s => s.walls);
  const openings = useDesign(s => s.openings);
  const furniture = useDesign(s => s.furniture);
  const selection = useDesign(s => s.selection);
  const units = useDesign(s => s.units);
  const undo = useDesign(s => s._past[s._past.length - 1]);
  const redo = useDesign(s => s._future[0]);
  const [before] = useState(() => ({ undo, redo }));
  const [view, setView] = useState(() => webgl ? useDesign.getState().view : '2d');
  const [tab, setTab] = useState<typeof tabs[number]>('Objects');
  const [query, search] = useState('');
  const [pending, arm] = useState<CatalogEntry>();
  const [notice, setNotice] = useState('');
  const [drawing, setDrawing] = useState(false);
  const isPro = useProStore(s => s.isPro);
  const catalog = useRemoteCatalog();
  const geom = useMemo(() => isolateRoom(room, { walls, openings, furniture }), [room, walls, openings, furniture]);
  // The way the room faces. A new piece goes in square to the walls, and
  // turning one keeps it on the room's angles, also in a home that was traced
  // or imported at a slant (lib/roomPlanner.ts).
  const angle = useMemo(() => roomAngle(room.points), [room.points]);
  const selected = selection.kind === 'furniture' ? geom.furniture.find(f => f.id === selection.id) : undefined;
  const alternatives = selected ? swapTargets(selected.type) : [];
  const store = useDesign.getState();
  const floors = useMemo(() => [{ id: floor, elevation: 0, name: room.name }], [floor, room.name]);
  const floorGeom = useMemo(() => ({ [floor]: geom }), [floor, geom]);
  const select = (id: string) => { arm(undefined); store.select({ kind: 'furniture', id }); };
  const cancel = () => { arm(undefined); store.clearSelection(); };
  const matches = catalog.entries.filter(e => !e.opening && !isWallPlaceable(e) && (isPro || !e.pro)
    && e.type !== 'shape_block' && catalogEntryMatches(e, query, t));
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 1500);
    return () => clearTimeout(timer);
  }, [notice]);

  const invalid = () => setNotice(t('Choose a spot with more space'));
  const place = (raw: Point, moved = selected) => {
    const entry = pending ?? (moved && CATALOG_BY_TYPE[moved.type]);
    const target = pending ? { ...pending, rotation: angle, position: raw } : moved;
    if (!target) return;
    // Its turn may change with it: a cupboard puts its back to the wall.
    const to = settlePiece(geom, target, raw, { fresh: !!pending });
    if (!to) { invalid(); return; }
    const { position, rotation } = to;
    const mount = isSurfacePlaceable(entry)
      ? { elevation: supportElevationAt(position, geom.furniture, moved?.id) } : {};
    if (pending) select(store.addFurniture(pending.type, position, { ...mount, rotation }));
    else if (moved) {
      store.updateFurniture(moved.id, { position, rotation, ...mount });
      tapMedium();
    }
    setNotice(t('Placed'));
  };
  // Let go after a drag: it stays exactly where it was shown.
  const drop = (moved: FurnitureItem, { position, rotation }: { position: Point; rotation: number }) => {
    store.updateFurniture(moved.id, { position, rotation, ...(isSurfacePlaceable(CATALOG_BY_TYPE[moved.type])
      ? { elevation: supportElevationAt(position, geom.furniture, moved.id) } : {}) });
    tapMedium();
    setNotice(t('Placed'));
  };
  // R3F reconciles separately. A tap right after picking an item should
  // use the current dock action even if the canvas hasn't painted again.
  const actions = useRef({ pending, place });
  useLayoutEffect(() => { actions.current = { pending, place }; });
  const scope = useMemo(() => ({
    geom, floors, floorGeom, placing: () => !!actions.current.pending,
    place: (point: Point) => actions.current.place(point),
  }), [geom, floors, floorGeom]);

  const change = (patch: Partial<FurnitureItem>) => {
    if (!selected) return;
    const position = refitPiece(geom, { ...selected, ...patch });
    if (!position) { invalid(); return; }
    store.updateFurniture(selected.id, { ...patch, position,
      ...(patch.width || patch.depth ? { resized: true } : {}) });
    selectionTick();
  };
  const palette = (paint: (color: string) => void) => <div className="rp-strip rp-colors">
    {paints.map(color => <button key={color} style={{ backgroundColor: color }} aria-label={t('Colour') + ' ' + color}
      aria-pressed={selected?.color === color} onClick={() => { paint(color); selectionTick(); }} />)}
  </div>;
  // Fine turns, counted from the room's own angle so "square to the wall" is
  // always one of the stops.
  const turnControl = selected && <div className="rp-size rp-turn">
    <button aria-label={'− ' + t('Rotation')} onClick={() => change({ rotation: turnInRoom(selected.rotation, angle, -15) })}><RotateCcw size={15} /></button>
    <span>{Math.round((((selected.rotation - angle) % 360) + 360) % 360)}°</span>
    <button aria-label={'+ ' + t('Rotation')} onClick={() => change({ rotation: turnInRoom(selected.rotation, angle, 15) })}><RotateCw size={15} /></button>
  </div>;
  const sizeControl = (key: 'width' | 'depth') => selected && <div className="rp-size">
    <button aria-label={'− ' + (key === 'width' ? t('Width (cm)') : t('Depth (cm)'))} disabled={selected[key] <= 5}
      onClick={() => change({ [key]: selected[key] - 5 })}><Minus size={15} /></button>
    <span>{formatLength(selected[key], units)}</span>
    <button aria-label={'+ ' + (key === 'width' ? t('Width (cm)') : t('Depth (cm)'))}
      onClick={() => change({ [key]: selected[key] + 5 })}><Plus size={15} /></button>
  </div>;

  return <section className="rp" aria-label={t('Room planner')}>
    <header>
      <label><strong>{t(room.name || 'Room')} <ChevronDown size={16} /></strong>
        <small>{t('Room planner')} · {formatArea(Math.abs(polygonArea(room.points)), units)}</small>
        <select aria-label={t('Room planner')} value={room.id} onChange={e => { cancel(); choose(e.target.value); }}>
          {rooms.map(r => <option key={r.id} value={r.id}>{t(r.name || 'Room')} · {formatArea(Math.abs(polygonArea(r.points)), units)}</option>)}
        </select>
      </label>
      <div className="rp-switch">{(['2d','3d'] as const).map(mode => <button key={mode} aria-pressed={view === mode}
        disabled={mode === '3d' && !webgl} onClick={() => setView(mode)}>{mode.toUpperCase()}</button>)}</div>
      <button className="rp-done" aria-label={t('Done')} onClick={close}><Check size={20} /></button>
    </header>
    <div className="rp-stage">
      <Free3DClock active={view === '3d' && !unlimited3D} onSpent={() => { setView('2d'); open3DWall(); }} />
      {view === '2d' ? <RoomPlan2D geom={geom} angle={angle} selected={selected} placing={!!pending} select={select} place={place} drop={drop} /> :
        <RoomScope.Provider value={scope}>
          <Suspense fallback={<div className="stage-loading"><span className="spin" /></div>}><Scene3D /></Suspense>
        </RoomScope.Provider>}
      <div className="rp-history">
        <button aria-label={t('Undo')} disabled={!undo || undo === before.undo} onClick={store.undo}><Undo2 size={18} /></button>
        <button aria-label={t('Redo')} disabled={!redo || redo === before.redo} onClick={store.redo}><Redo2 size={18} /></button>
      </div>
      {(geom.furniture.some(f=>isUnit(f.type)) || room.name==='Kitchen') &&
        <button className="rp-drawing" onClick={()=>setDrawing(true)}>{t('Kitchen drawings')}</button>}
      {(notice || pending || selected) && <div className="rp-hint" role="status">{notice || (pending
        ? t('Tap a floor to place {item}').replace('{item}', t(pending.name)) : t('Drag or tap the floor to move'))}</div>}
    </div>
    <footer>
      {selected ? <>
        <div className="rp-edit">
          {alternatives.length ? <label className="rp-unit">
            <strong>{t(selected.type === 'wall_cabinet' && selected.integratedHood ? 'Extractor Hood' : selected.name)}</strong>
            <ChevronDown size={16}/>
            <select value={selected.type} aria-label={t('Kitchen unit')} onChange={e=>{
              const type = e.target.value;
              if (CATALOG_BY_TYPE[type].pro && !requirePro('catalog','catalog:appliance')) return;
              store.swapFurnitureType(selected.id,type);
            }}>
              {alternatives.map(k=><option key={k.type} value={k.type}>
                {t(CATALOG_BY_TYPE[k.type].name)}{!isPro && selected.type!==k.type && CATALOG_BY_TYPE[k.type].pro?' · PRO':''}
              </option>)}
            </select>
          </label> : <strong>{t(selected.name)}</strong>}
          {selected.type === 'wall_cabinet' && <button aria-pressed={!!selected.integratedHood} aria-label={t('Extractor Hood')}
            onClick={()=>store.updateFurniture(selected.id,{integratedHood:!selected.integratedHood})}><Fan size={16}/></button>}
          {['wall_cabinet','kitchen_upper_corner','kitchen_wall_microwave'].includes(selected.type) && <button aria-pressed={!!selected.underLight} aria-label={t('Under-cabinet LED')}
            onClick={() => store.updateFurniture(selected.id, { underLight: !selected.underLight })}>LED</button>}
          <button aria-label={t('Rotate 90°')} onClick={() => change({ rotation: turnInRoom(selected.rotation, angle, 90) })}><RotateCw size={18} /></button>
          <button aria-label={t('Delete object')} onClick={() => { store.deleteById('furniture', selected.id); cancel(); }}><Trash2 size={18} /></button>
          <button aria-label={t('Done')} onClick={cancel}><Check size={20} /></button>
        </div>
        <div className="rp-edit" aria-label={t('Size (W×D)')}>{sizeControl('width')} × {sizeControl('depth')}</div>
        <div className="rp-edit">{turnControl}{palette(color => store.updateFurniture(selected.id, { color, tinted: true }))}</div>
      </> : <>
        <nav className="rp-strip">{tabs.map(name => <button key={name} aria-pressed={tab === name}
          onClick={() => { arm(undefined); setTab(name); }}>{t(name)}</button>)}</nav>
        {tab === 'Objects' && <>
          <div className="rp-search">
            <input placeholder={t('Search objects…')} value={query} onChange={e => search(e.target.value)} />
            {(pending || query) && <button aria-label={t('Cancel')} onClick={() => { cancel(); search(''); }}><X size={16} /></button>}
          </div>
          <div className="rp-strip rp-samples" key={query}>
            {!matches.length && <small>{t('No objects match')} {query}</small>}
            {matches.map(e => <button key={e.type} data-type={e.type} aria-pressed={pending === e} onClick={() => {
              arm(pending === e ? undefined : e); setNotice(''); selectionTick();
            }}>
              {topPicture(e.type) ? <img loading="lazy" src={e.model?.thumbnailUrl ?? topPicture(e.type)} alt="" /> : <span>{e.icon}</span>}
              {t(e.name)}
            </button>)}
          </div>
        </>}
        {tab === 'Room styles' && <div className="rp-strip rp-samples">
          {ROOM_STYLES.map(style => <button key={style.id} onClick={() => {
            store.finishRoom(room.id, style.wallColor, style.id); setNotice(t('Style applied')); tapMedium();
          }}><span style={floorStyle(style.floorMaterial)}><i style={{ background: style.wallColor }} /></span>{t(style.name)}</button>)}
        </div>}
        {tab === 'Flooring' && <div className="rp-strip rp-samples">
          {FLOOR_MATERIALS.map(mat => <button key={mat.id} aria-pressed={room.floorMaterial === mat.id}
            onClick={() => { store.updateRoom(room.id, { floorMaterial: mat.id, texture: undefined }); selectionTick(); }}>
            <span style={floorStyle(mat.id)} />{t(mat.name)}</button>)}
        </div>}
        {tab === 'Wall paint' && palette(color => store.finishRoom(room.id, color))}
      </>}
    </footer>
    {drawing && <Suspense fallback={null}><KitchenDrawings roomId={room.id} close={()=>setDrawing(false)} /></Suspense>}
  </section>;
}
