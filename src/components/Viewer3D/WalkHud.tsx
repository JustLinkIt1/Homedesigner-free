import { shownWalls, viewNow } from '../../lib/wallWork';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, Check, ChevronDown, ChevronsDown, ChevronsUp, DoorClosed, DoorOpen, Footprints, X } from 'lucide-react';
import type { Camera } from 'three';
import { useDesign } from '../../store/designStore';
import { useI18n } from '../../lib/i18n';
import { boundsOf, pointInPolygon, polygonArea } from '../../lib/geometry';
import { buildWalkWallSegments } from '../../lib/walkNavigation';
import { formatArea } from '../../lib/units';
import { walkStart } from '../../lib/walkView';
import { useWalkDoors } from '../../lib/walkDoors';
import { usePieceMotion } from '../../lib/usePieceMotion';
import type { Room } from '../../types';
import type { WalkPhoto } from '../../lib/walkPhotos';
import WalkCamera, { CameraButton } from './WalkCamera';

export type WalkBridge = {
  visit: ((room?: Room) => void) | null;
  report: ((camera: Camera) => void) | null;
};

/** A small SVG plan shares the walk's real collision spans (including doors).
 * Only the direction marker moves. Never render a second Three camera. */
export default function WalkHud({ bridge, touch, onRender }: { bridge: WalkBridge; touch: boolean; onRender?: (p: WalkPhoto) => void }) {
  const [camera, setCamera] = useState(!!walkStart.camera && !!onRender);
  const t = useI18n();
  const rooms = useDesign(s => s.rooms);
  const walls = useDesign(s => shownWalls(s.walls, viewNow(s)));
  const openings = useDesign(s => s.openings);
  const floor = useDesign(s => s.floors.find(f => f.id === s.activeFloorId));
  const units = useDesign(s => s.units);
  const exit = useDesign(s => s.setWalkMode);
  const door = useWalkDoors(s => s.near);
  const piece = usePieceMotion(useDesign(s => (door?.act ? s.furniture.find(f => f.id === door.id) : undefined)));
  const marker = useRef<SVGGElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [current, setCurrent] = useState<Room>();
  const [open, setOpen] = useState(false);
  const places = useMemo(() => rooms.filter(r => r.points.length >= 3), [rooms]);
  const map = useMemo(() => {
    const points = [...walls.flatMap(w => [w.start, w.end]), ...places.flatMap(r => r.points)];
    if (!points.length) return null;
    const { min, max } = boundsOf(points);
    const scale = 82 / Math.max(100, max.x - min.x, max.y - min.y);
    const x = (n: number) => 50 + (n - (min.x + max.x) / 2) * scale;
    const y = (n: number) => 50 + (n - (min.y + max.y) / 2) * scale;
    return {
      x, y,
      outlines: places.map(room => ({ room, points: room.points.map(p => `${x(p.x)},${y(p.y)}`).join(' ') })),
      lines: buildWalkWallSegments(walls, openings).map(w =>
        `M${x(w.ax * 100)} ${y(w.az * 100)}L${x(w.bx * 100)} ${y(w.bz * 100)}`).join(''),
    };
  }, [places, walls, openings]);

  useLayoutEffect(() => {
    let lastX = NaN, lastZ = NaN, angle = NaN;
    let active: Room | undefined;
    bridge.report = camera => {
      const px = camera.position.x * 100, pz = camera.position.z * 100;
      const q = camera.quaternion;
      const yaw = Math.atan2(-2 * (q.x * q.z + q.w * q.y), 1 - 2 * (q.x * q.x + q.y * q.y)) * 180 / Math.PI;
      const moved = px !== lastX || pz !== lastZ;
      if (moved) {
        const point = { x: px, y: pz };
        if (!active || !pointInPolygon(point, active.points)) {
          const next = places.find(r => pointInPolygon(point, r.points));
          if (next !== active || Number.isNaN(lastX)) setCurrent(next);
          active = next;
        }
        lastX = px;
        lastZ = pz;
      }
      if (!map || !marker.current || (!moved && Math.abs(yaw - angle) < 0.6)) return;
      angle = yaw;
      const clamp = (n: number) => Math.min(95, Math.max(5, n)).toFixed(1);
      marker.current.setAttribute('transform', `translate(${clamp(map.x(px))} ${clamp(map.y(pz))}) rotate(${yaw.toFixed(1)})`);
      marker.current.removeAttribute('visibility');
    };
    return () => { bridge.report = null; };
  }, [bridge, places, map]);

  const toggle = () => { if (places.length) setOpen(o => !o); };
  const roomName = (room: Room) => t(room.name || 'Room');
  const area = (room: Room) => formatArea(Math.abs(polygonArea(room.points)), units);
  const floorName = floor ? t(floor.name) : t('Walk through');
  return (
    <>
      <div className="walk-hint" hidden={open || camera}>{touch
        ? t('Left stick to move · drag the right side to look · Exit to leave')
        : t('Click to look · WASD / arrows to move · Shift to run · Esc to exit')}</div>
      {door && !open && !camera && <button className="walk-door" onClick={() => useWalkDoors.getState().toggle()}>
        {piece ? <>{piece.moved ? <ChevronsDown size={19} /> : <ChevronsUp size={19} />}{piece.label}</>
          : <>{door.open ? <DoorClosed size={19} /> : <DoorOpen size={19} />}{door.open ? t('Close door') : t('Open door')}</>}
        {!touch && <kbd>E</kbd>}
      </button>}
      {onRender && <CameraButton active={camera} toggle={() => { setOpen(false); setCamera(!camera); }} />}
      {camera && onRender && <WalkCamera name={current ? roomName(current) : floorName} onRender={onRender} />}
      <div className="walk-top">
        <button ref={trigger} className="walk-room" aria-expanded={open} onClick={toggle} disabled={!places.length}>
          <Footprints size={20} />
          <span><strong>{current ? roomName(current) : floorName}</strong>
            <small>{current ? `${floorName} · ${area(current)}` : t('Walk through')}</small>
          </span>
          {!!places.length && <ChevronDown size={16} />}
        </button>
        <button className="walk-exit" onClick={() => exit(false)} aria-label={t('Exit walk')}>
          <X size={17} />{t('Exit walk')}
        </button>
      </div>
      {map && <button className="walk-map" hidden={camera} onClick={toggle} aria-label={t('Walk through')} disabled={!places.length} aria-expanded={open}>
        <svg viewBox="0 0 100 100" aria-hidden="true">
          {map.outlines.map(({ room, points }) =>
            <polygon key={room.id} points={points} fill={room === current ? '#6198e9' : room.outdoor ? '#486461' : '#687381'} />)}
          <path d={map.lines} fill="none" stroke="#f8fafc" strokeWidth="1.7" strokeLinecap="square" />
          <g ref={marker} visibility="hidden">
            <path d="M0 0L-10 -15Q0 -21 10 -15Z" fill="#ffffff" fillOpacity=".42" />
            <circle r="5.2" fill="#16418a" />
            <path d="M0 -7L4 4L0 2L-4 4Z" fill="white" />
          </g>
        </svg>
      </button>}
      {open && <>
        <div className="walk-dismiss" onClick={toggle} />
        <div className="walk-places" onKeyDown={e => {
          if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); trigger.current?.focus(); }
        }}>
          {places.map(r => <button key={r.id} onClick={() => {
            bridge.visit?.(r);
            setOpen(false);
            trigger.current?.focus();
          }} aria-current={r === current}>
            <span>{roomName(r)}</span><small>{area(r)}</small>
            {r === current ? <Check size={17} /> : <ArrowUpRight size={17} />}
          </button>)}
        </div>
      </>}
    </>
  );
}
