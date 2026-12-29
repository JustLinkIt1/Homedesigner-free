import type { FurnitureItem, Wall, WallFaceRange, WallPanel } from '../types';
import { CATALOG_BY_TYPE } from '../data/furnitureCatalog';
import { KITCHEN_UNIT_BY_TYPE, unitHeightCm, worktopId } from './kitchenUnits';

export const finishes = {
  limestone: ['Honed limestone', 'grid', 60, 120, '#d6c9b4', 0.56],
  porcelain: ['Warm porcelain', 'grid', 60, 60, '#ded9ce', 0.32],
  zellige: ['Ivory zellige', 'handmade', 10, 10, '#eee8d7', 0.2],
  jade: ['Jade zellige', 'handmade', 10, 10, '#33766e', 0.23],
  finger: ['Vertical kit-kat', 'flute', 3, 24, '#8da79b', 0.28],
  subway: ['Offset subway', 'brick', 20, 10, '#efece3', 0.24],
  herringbone: ['Herringbone', 'herringbone', 20, 10, '#b7c1bc', 0.3],
  ribbed: ['Fluted ceramic', 'flute', 5, 40, '#e2d6c5', 0.35],
  slate: ['Graphite slate', 'grid', 60, 30, '#474749', 0.68],
  marble: ['Calacatta slab', 'marble_calacatta', 160, 160, '#e8e4de', 0.22],
  travertine: ['Travertine slab', 'travertine', 140, 140, '#d9c9ad', 0.5],
  glass: ['Back-painted glass', 'solid', 100, 100, '#96b5af', 0.09],
  bronze: ['Smoked mirror', 'solid', 100, 100, '#987c65', 0.14],
  steel: ['Brushed steel', 'steel_brushed', 100, 100, '#babfc0', 0.35],
  match: ['Match worktop', 'match', 100, 100, '#d6d3cb', 0.35],
} as const;
export type FinishKey = keyof typeof finishes;
export const patternTypes = ['grid','handmade','brick','flute','herringbone'];
/** The joints. On a pale tile they are darker and a little wider, or from across
 *  the room the wall looks merely painted. */
export const jointOf = (finish: FinishKey) => (finish === 'subway' ? { grout: '#8c877f', joint: 3 } : finish === 'herringbone' ? { grout: '#76827d', joint: 3 } : { grout: '#c4bcb0', joint: 2 });
export function newPanel(finish: FinishKey, face: WallFaceRange, height: number, auto = false): WallPanel {
  const [, , width, tileHeight, color] = finishes[finish];
  return { ...face, finish, width, tileHeight, color, ...jointOf(finish),
    bottom: 0, top: height, auto, vertical: false };
}

type Rect = { a: number; b: number; y0: number; y1: number; image?: string };
export function clipPanel(r: Rect, s: Rect): Rect | null {
  const a = Math.max(r.a, s.a), b = Math.min(r.b, s.b);
  const y0 = Math.max(r.y0,s.y0), y1 = Math.min(r.y1,s.y1);
  return b-a > 0.01 && y1-y0 > 0.01 ? { a,b,y0,y1,image:r.image } : null;
}

// Partition the run at cupboard edges, so a hood can sit higher than its neighbours.
export function panelRects(wall: Wall, panel: WallPanel, furniture: FurnitureItem[]): Rect[] {
  const dx=wall.end.x-wall.start.x, dy=wall.end.y-wall.start.y;
  const length=Math.hypot(dx,dy);
  if (!length || !Object.prototype.hasOwnProperty.call(finishes,panel.finish)) return [];
  const a=Math.max(0,panel.start)*length, b=Math.min(1,panel.end)*length;
  if (!(b>a)) return [];
  if (!panel.auto) {
    const y0=Math.max(0,panel.bottom), y1=Math.min(wall.height,panel.top);
    return y1>y0 ? [{a,b,y0,y1}] : [];
  }
  const alongX=dx/length, alongY=dy/length;
  const runs: {left:number;right:number;top:number;upper:boolean;id:string}[]=[];
  for(const item of furniture) {
    const def=KITCHEN_UNIT_BY_TYPE[item.type];
    if(!def || def.family==='tall' || def.kind==='island') continue;
    const theta=item.rotation*Math.PI/180;
    const facing=panel.side*(alongX*Math.cos(theta)+alongY*Math.sin(theta));
    const corner=def.kind==='corner'||def.kind==='upper_corner';
    const lateral=corner && Math.abs(facing)<0.02;
    if(facing<0.999 && !lateral) continue;
    const x=item.position.x-wall.start.x, y=item.position.y-wall.start.y;
    const back=panel.side*(y*alongX-x*alongY)-(lateral?item.width:item.depth)/2;
    if(Math.abs(back-wall.thickness/2)>9) continue;
    const mid=x*alongX+y*alongY, half=(lateral?item.depth:item.width)/2;
    const left=Math.max(a,mid-half),right=Math.min(b,mid+half);
    if(right<=left) continue;
    const upper=def.family==='wall';
    const top=upper ? item.elevation??CATALOG_BY_TYPE[item.type]?.mountY??150 : (item.elevation??0)+unitHeightCm(item);
    runs.push({left,right,top,upper,id:worktopId(item)});
  }
  const edges=[...new Set(runs.flatMap(r=>[r.left,r.right]))].sort((x,y)=>x-y);
  const result: Rect[]=[];
  for(let i=1;i<edges.length;i++){
    const left=edges[i-1],right=edges[i];
    const row=runs.filter(r=>r.left<right && r.right>left);
    const base=row.find(r=>!r.upper);
    if(!base) continue;
    const overhead=row.filter(r=>r.upper).map(r=>r.top);
    const y0=base.top, y1=Math.min(wall.height,overhead.length?Math.min(...overhead):y0+60);
    if(y1<=y0) continue;
    const image=panel.finish==='match'?base.id:undefined;
    const prev=result[result.length-1];
    // Units rarely touch to the millimetre, and a fitter closes a gap this small.
    if(prev && left-prev.b<=3) prev.b=left;
    if(prev && prev.b===left && prev.y0===y0 && prev.y1===y1 && prev.image===image) prev.b=right;
    else result.push({a:left,b:right,y0,y1,image});
  }
  return result;
}

/** Saved plans and links are not always whole: a panel that cannot be drawn is left out. */
export function soundPanels(wall: Pick<Wall, 'panels'>): WallPanel[] {
  if (!Array.isArray(wall.panels)) return [];
  const size = (n: unknown, low: number, high: number, or: number) => (typeof n === 'number' && Number.isFinite(n) ? Math.min(high, Math.max(low, n)) : or);
  const hex = (c: unknown, or: string) => (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) ? c : or);
  return wall.panels.flatMap((p) => {
    if (!p || !Object.prototype.hasOwnProperty.call(finishes, p.finish) || (p.side !== 1 && p.side !== -1)) return [];
    const [, , width, tileHeight, color] = finishes[p.finish];
    return [{ ...p, start: size(p.start, 0, 1, 0), end: size(p.end, 0, 1, 1), bottom: size(p.bottom, 0, 1000, 0), top: size(p.top, 0, 1000, 1000),
      width: size(p.width, 2, 200, width), tileHeight: size(p.tileHeight, 2, 200, tileHeight), joint: size(p.joint, 1, 10, 2),
      color: hex(p.color, color), grout: hex(p.grout, '#c4bcb0') }];
  });
}

const EPS = 1e-4;
const overlaps = (p: WallFaceRange, face: WallFaceRange) => p.side === face.side && p.start < face.end - EPS && p.end > face.start + EPS;

/** The tiles on this stretch of the wall, if any. */
export const panelOn = (wall: Wall, face: WallFaceRange): WallPanel | undefined => soundPanels(wall).find((p) => overlaps(p, face));

/** The wall's panels with this stretch given new tiles, or none. The next room's stay. */
export function withPanel(wall: Wall, face: WallFaceRange, panel: WallPanel | null): WallPanel[] | undefined {
  const rest = soundPanels(wall).flatMap((p) => {
    if (!overlaps(p, face)) return [p];
    // Tiles that run on past this stretch keep the part outside it.
    return [...(p.start < face.start - EPS ? [{ ...p, end: face.start }] : []), ...(p.end > face.end + EPS ? [{ ...p, start: face.end }] : [])];
  });
  const next = panel ? [...rest, panel] : rest;
  return next.length ? next : undefined;
}

/** The panels of one stretch when that stretch becomes a wall of its own (the room planner). */
export function cropPanels(wall: Wall, face: WallFaceRange): WallPanel[] | undefined {
  const at = (n: number) => Math.max(0, Math.min(1, (n - face.start) / (face.end - face.start)));
  const kept = soundPanels(wall).filter((p) => overlaps(p, face)).map((p) => ({ ...p, start: at(p.start), end: at(p.end) }));
  return kept.length ? kept : undefined;
}

/** Whether kitchen units stand against this stretch, so a splashback has something to follow. */
export const hasWorktopOn = (wall: Wall, face: WallFaceRange, furniture: FurnitureItem[]): boolean =>
  panelRects(wall, newPanel('subway', face, wall.height, true), furniture).length > 0;
