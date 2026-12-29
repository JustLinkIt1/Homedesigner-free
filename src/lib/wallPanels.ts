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
export function newPanel(finish: FinishKey, face: WallFaceRange, height: number, auto = false): WallPanel {
  const [, , width, tileHeight, color] = finishes[finish];
  return { ...face, finish, width, tileHeight, color, grout: '#c4bcb0', joint: 2,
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
    if(prev && prev.b===left && prev.y0===y0 && prev.y1===y1 && prev.image===image) prev.b=right;
    else result.push({a:left,b:right,y0,y1,image});
  }
  return result;
}
