import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeftRight, Camera, Check, ChevronDown, Fan, Footprints, Minus, Palette, Plus, Redo2, RotateCcw, RotateCw, Sparkles, Trash2, Undo2, WandSparkles, X } from 'lucide-react';
import { useDesign } from '../store/designStore';
import { useProStore } from '../store/proStore';
import { useI18n } from '../lib/i18n';
import { formatArea, formatLength } from '../lib/units';
import { polygonArea } from '../lib/geometry';
import { isolateRoom, roomAngle, refitPiece, settlePiece, turnInRoom } from '../lib/roomPlanner';
import { useRemoteCatalog } from '../lib/remoteCatalog';
import { catalogEntryMatches } from '../lib/catalogSearch';
import { isSurfacePlaceable, supportElevationAt } from '../lib/furniturePlacement';
import { selectionTick, tapMedium } from '../lib/haptics';
import { CATALOG_BY_TYPE, FLOOR_BY_ID, FLOOR_MATERIALS, type CatalogEntry } from '../data/furnitureCatalog';
import { MATERIAL_GROUPS, WALL_PAINTS, floorMaterials, materialOfTexture, materialTexture, materialUrl, swatchUrl, wallMaterials } from '../data/materials';
import { HOME_STYLES } from '../data/homeStyles';
import { ROOM_STYLES } from '../data/roomStyles';
import type { FurnitureItem, Point, Room } from '../types';
import { RoomScope } from './RoomScope';
import RoomPlan2D from './RoomPlan2D';
import './roomPlanner.css';
import { isUnit } from '../lib/kitchenDrawing';
import { swapTargets } from '../lib/kitchenUnits';
import { requirePro } from '../lib/pro';
import Free3DClock, { open3DWall } from './Free3DClock';
import AiBar from './AiBar';
import ProTag from './ProTag';
import { CatalogVisual } from './CatalogSidebar';
import { FURNITURE_THUMBS, thumbUrl } from '../data/furnitureThumbs';
import SwapPicker from './SwapPicker';
import TryBar from './TryBar';
import { closeSwap, openSwap, useCanSwap } from '../lib/swapPick';
import { useAiSide } from '../lib/aiTalk';
import { applyHome, type AiHome } from '../lib/aiHome';
import { homeNow } from '../lib/homeNow';
import { playChange } from '../lib/playPlanChange';
import { ROOM_TYPES, roomLabels, roomTypeOf } from '../lib/planChat';
import { restyleRoom } from '../lib/restyle';

const KitchenDrawings = lazy(() => import('./KitchenDrawings'));
const Scene3D = lazy(() => import('./Viewer3D/Scene3D'));
const paints = ['#fcf9ef','#d4c3a9','#c7957b','#a55b46','#e9c2c6','#b7c5ad','#547668','#294453','#68749c','#303136'];
const wallColors = [...new Set([...paints, ...WALL_PAINTS])];
/** The catalogue's part for each kind of room: what the objects open on. */
const SHELF: Record<string, string> = { bedroom: 'Bedroom', bathroom: 'Bathroom', toilet: 'Bathroom', kitchen: 'Kitchen', dining: 'Dining', living: 'Living', office: 'Office' };
const KIND_NAMES: Record<string, string> = { bedroom: 'Bedroom', bathroom: 'Bathroom', toilet: 'Toilet', kitchen: 'Kitchen', dining: 'Dining room', living: 'Living room', office: 'Office', hallway: 'Hallway', utility: 'Utility', storage: 'Storage', playroom: 'Playroom' };

/** Any colour: taken when the picker closes, so trying shades is one step to undo. */
function OwnColor({ value, pick, label }: { value: string; pick: (color: string) => void; label: string }) {
  const input = useRef<HTMLInputElement>(null);
  const latest = useRef(pick);
  useLayoutEffect(() => { latest.current = pick; });
  useEffect(() => {
    const el = input.current;
    const done = () => { if (el) latest.current(el.value); };
    el?.addEventListener('change', done);
    return () => el?.removeEventListener('change', done);
  }, []);
  return <label className="rp-own" title={label}><Palette size={17} /><input ref={input} type="color" defaultValue={/^#[0-9a-f]{6}$/i.test(value) ? value : '#d4c3a9'} aria-label={label} /></label>;
}
const tabs = ['Objects', 'Room styles', 'Flooring', 'Wall paint'] as const;
const floorStyle = (id: string) => {
  const mat = FLOOR_BY_ID[id];
  return { backgroundColor: mat?.color, backgroundImage: mat?.texture ? 'url(' + swatchUrl(mat.texture) + ')' : undefined };
};

export default function RoomPlanner({ room, rooms, choose, close, webgl, unlimited3D, walk, ai, setAi }: {
  room: Room; rooms: Room[]; choose: (id: string) => void; close: () => void; webgl: boolean;
  /** The competition home: 3D time is not counted (App.tsx). */
  unlimited3D: boolean;
  /** A walk that begins in this room, and comes back here. */
  walk: (start: { roomId: string; camera?: boolean }) => void;
  /** Is the AI bar open; null where there is none. */
  ai: boolean | null;
  setAi: (on: boolean) => void;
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
  /** Which family of floors and walls is listed: the one in use, or the woods and the paints. */
  const [floorGroup, setFloorGroup] = useState<string>(() => materialOfTexture(room?.texture?.src)?.group ?? 'Wood');
  const [wallGroup, setWallGroup] = useState<string>('Paint');
  const kind = roomTypeOf(null, room.name);
  const [shelf, setShelf] = useState(() => (kind && SHELF[kind]) || 'All');
  useEffect(() => { setShelf((kind && SHELF[kind]) || 'All'); }, [room.id, kind]);
  /** Asking what kind of room it is, before furnishing one whose name doesn't say. */
  const [askKind, setAskKind] = useState(false);
  const side = useAiSide(s => s.side);
  const isPro = useProStore(s => s.isPro);
  const catalog = useRemoteCatalog();
  const geom = useMemo(() => isolateRoom(room, { walls, openings, furniture }), [room, walls, openings, furniture]);
  // The way the room faces. A new piece goes in square to the walls, and
  // turning one keeps it on the room's angles, also in a home that was traced
  // or imported at a slant (lib/roomPlanner.ts).
  const angle = useMemo(() => roomAngle(room.points), [room.points]);
  const selected = selection.kind === 'furniture' ? geom.furniture.find(f => f.id === selection.id) : undefined;
  const alternatives = selected ? swapTargets(selected.type) : [];
  const canSwap = useCanSwap(selected?.type);
  const store = useDesign.getState();
  const floors = useMemo(() => [{ id: floor, elevation: 0, name: room.name }], [floor, room.name]);
  const floorGeom = useMemo(() => ({ [floor]: geom }), [floor, geom]);
  const select = (id: string) => { arm(undefined); store.select({ kind: 'furniture', id }); };
  const cancel = () => { arm(undefined); closeSwap(); store.clearSelection(); };
  const objects = catalog.entries.filter(e => !e.opening && e.category !== 'Stairs' && e.category !== 'Shapes');
  const shelves = ['All', ...new Set(objects.map(e => e.category))];
  // A search looks everywhere; what needs Pro stands last, with its tag.
  const matches = objects.filter(e => (query.trim() ? catalogEntryMatches(e, query, t) : shelf === 'All' || e.category === shelf))
    .sort((a, b) => (isPro ? 0 : Number(!!a.pro) - Number(!!b.pro)));
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 1500);
    return () => clearTimeout(timer);
  }, [notice]);

  /** One tap that changes the whole room, shown the way the assistant's changes are. */
  const play = (after: AiHome, trying = false) => {
    cancel();
    playChange(homeNow(), after, () => { if (trying) store.tryHomeEdit(after, false); else store.applyHomeEdit(after); });
    tapMedium();
  };
  const furnish = (style: string | null) => {
    if (!style) { setAskKind(true); return; }
    setAskKind(false);
    const home = homeNow();
    const out = applyHome(home, { ops: [{ op: 'furnish_room', room: roomLabels(home.floorGeom[home.activeFloorId]).get(room.id) ?? room.name, style }], storeys: [] }, { allowPro: isPro });
    if (!out.changed) { setNotice(t('This room is too small or too unusual to furnish by itself')); return; }
    // With a look on trial that only Pro keeps, furnishing it is part of the try.
    play(out.home, !isPro && !!useDesign.getState().styleTry);
    setNotice(t('Room furnished'));
  };
  const restyle = (id: string) => {
    const style = HOME_STYLES.find(s => s.id === id)!;
    // Without Pro each look starts from the customer's own room, as Home style does.
    if (!isPro && store.styleTry) store.endHomeStyle(false);
    const home = homeNow(), now = home.floorGeom[home.activeFloorId], own = now.rooms.find(r => r.id === room.id);
    if (!own) return;
    play({ ...home, floorGeom: { ...home.floorGeom, [home.activeFloorId]: restyleRoom(now, own, style) } }, !isPro);
  };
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
  const groups = (names: string[], now: string, pick: (name: string) => void) => <nav className="rp-strip rp-groups" aria-label={t('Materials')}>
    {names.map(name => <button key={name} aria-pressed={now === name} onClick={() => { pick(name); selectionTick(); }}>{t(name)}</button>)}
  </nav>;
  const palette = (paint: (color: string) => void, colors = paints, value = selected?.color ?? '') => <div className="rp-strip rp-colors">
    <OwnColor value={value} label={t('Your own colour')} pick={color => { paint(color); selectionTick(); }} />
    {colors.map(color => <button key={color} style={{ backgroundColor: color }} aria-label={t('Colour') + ' ' + color}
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

  return <section className={`rp${ai ? ` rp-with-ai ai-${side}` : ''}`} aria-label={t('Room planner')}>
    <header>
      <label><strong>{t(room.name || 'Room')} <ChevronDown size={16} /></strong>
        <small>{t('Room planner')} · {formatArea(Math.abs(polygonArea(room.points)), units)}</small>
        <select aria-label={t('Room planner')} value={room.id} onChange={e => { cancel(); choose(e.target.value); }}>
          {rooms.map(r => <option key={r.id} value={r.id}>{t(r.name || 'Room')} · {formatArea(Math.abs(polygonArea(r.points)), units)}</option>)}
        </select>
      </label>
      <div className="rp-switch">{(['2d','3d'] as const).map(mode => <button key={mode} aria-pressed={view === mode}
        disabled={mode === '3d' && !webgl} onClick={() => setView(mode)}>{mode.toUpperCase()}</button>)}</div>
      {ai !== null && <button className="rp-ai" aria-pressed={ai} aria-label={t('AI assistant')} onClick={() => setAi(!ai)}><Sparkles size={17} />{t('AI')}</button>}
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
      <div className="rp-tools">
        {webgl && <button onClick={() => walk({ roomId: room.id })}><Footprints size={17} />{t('Walk through')}</button>}
        {webgl && <button aria-label={t('Take photo')} onClick={() => walk({ roomId: room.id, camera: true })}><Camera size={18} /></button>}
        {(geom.furniture.some(f=>isUnit(f.type)) || room.name==='Kitchen') &&
          <button className="rp-drawing" onClick={()=>setDrawing(true)}>{t('Kitchen drawings')}</button>}
      </div>
      <SwapPicker />
      {!ai && <TryBar />}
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
          {canSwap && !alternatives.length && <button className="rp-swap" onClick={() => openSwap(selected.id)}><ArrowLeftRight size={17} />{t('Swap')}</button>}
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
            <label className="rp-shelf"><span>{t(shelf)}</span><ChevronDown size={15} />
              <select aria-label={t('Objects')} value={shelf} onChange={e => { search(''); setShelf(e.target.value); }}>
                {shelves.map(s => <option key={s} value={s}>{t(s)}</option>)}
              </select></label>
            {(pending || query) && <button aria-label={t('Cancel')} onClick={() => { cancel(); search(''); }}><X size={16} /></button>}
          </div>
          {askKind ? <div className="rp-strip rp-kinds"><strong>{t('What kind of room is it?')}</strong>
            {ROOM_TYPES.filter(k => KIND_NAMES[k]).map(k => <button key={k} onClick={() => furnish(k)}>{t(KIND_NAMES[k])}</button>)}</div> :
          <div className="rp-strip rp-samples" key={query + shelf}>
            {!query && <button className="rp-furnish" onClick={() => furnish(kind)}><WandSparkles size={24} />{t('Furnish this room')}</button>}
            {!matches.length && <small>{t('No objects match')} {query}</small>}
            {matches.map(e => <button key={e.type} data-type={e.type} aria-pressed={pending === e} onClick={() => {
              if (e.pro && !isPro && !requirePro('catalog', 'catalog:item')) return;
              arm(pending === e ? undefined : e); setNotice(''); selectionTick();
            }}>
              {!e.model?.thumbnailUrl && FURNITURE_THUMBS.has(e.type) ? <img loading="lazy" src={thumbUrl(e.type)} alt="" /> : <CatalogVisual entry={e} className="rp-visual" />}
              {t(e.name)}{!!e.pro && !isPro && <ProTag />}
            </button>)}
          </div>}
        </>}
        {tab === 'Room styles' && <div className="rp-strip rp-samples">
          {HOME_STYLES.map(style => <button key={style.id} className="rp-look" data-look={style.id} onClick={() => restyle(style.id)}>
            <img loading="lazy" src={`${import.meta.env.BASE_URL}styles/${style.id}.webp`} alt="" />{t(style.name)}</button>)}
          {ROOM_STYLES.map(style => <button key={style.id} onClick={() => {
            store.finishRoom(room.id, style.wallColor, style.id); setNotice(t('Style applied')); tapMedium();
          }}><span style={floorStyle(style.floorMaterial)}><i style={{ background: style.wallColor }} /></span>{t(style.name)}</button>)}
        </div>}
        {tab === 'Flooring' && groups(['Basic', ...MATERIAL_GROUPS.filter(g => floorMaterials().some(m => m.group === g))], floorGroup, setFloorGroup)}
        {tab === 'Flooring' && <div className="rp-strip rp-samples" key={floorGroup}>
          {floorGroup === 'Basic' && FLOOR_MATERIALS.map(mat => <button key={mat.id} aria-pressed={room.floorMaterial === mat.id}
            onClick={() => { store.updateRoom(room.id, { floorMaterial: mat.id, texture: undefined }); selectionTick(); }}>
            <span style={floorStyle(mat.id)} />{t(mat.name)}</button>)}
          {floorMaterials().filter(m => m.group === floorGroup).map(m => <button key={m.id} aria-pressed={room.texture?.src === materialUrl(m.id)}
            onClick={() => { store.updateRoom(room.id, { floorMaterial: '', color: m.color, texture: materialTexture(m) }); selectionTick(); }}>
            <span style={{ backgroundImage: `url(${swatchUrl(m.id)})` }} />{t(m.name)}</button>)}
        </div>}
        {tab === 'Wall paint' && <>
          {groups(['Paint', 'Wallpaper', ...MATERIAL_GROUPS.filter(g => g !== 'Wallpaper' && wallMaterials().some(m => m.group === g))], wallGroup, setWallGroup)}
          {wallGroup === 'Paint' ? palette(color => store.finishRoom(room.id, color), wallColors, geom.walls[0]?.faceFinishes?.[0]?.color ?? '') :
          <div className="rp-strip rp-samples" key={wallGroup}>
            {wallMaterials().filter(m => m.group === wallGroup).map(m => <button key={m.id}
              onClick={() => { store.finishRoom(room.id, { color: m.color, texture: materialTexture(m) }); selectionTick(); }}>
              <span style={{ backgroundImage: `url(${swatchUrl(m.id)})` }} />{t(m.name)}</button>)}
          </div>}
        </>}
      </>}
    </footer>
    {ai && <AiBar key={room.id} roomId={room.id} onClose={() => setAi(false)} />}
    {drawing && <Suspense fallback={null}><KitchenDrawings roomId={room.id} close={()=>setDrawing(false)} /></Suspense>}
  </section>;
}
