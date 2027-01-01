import type { jsPDF } from 'jspdf';
import type { Point } from '../types';
import type { Units } from './units';
import { boundsOf } from './geometry';
import { at, footprint, isSocket, type Face } from './kitchenDrawing';
import { BASE_LINE, FITTING_SIZE, KITCHEN_UNIT_BY_TYPE, PLINTH_H, WORKTOP_T, cornerArm, unitHeightCm, unitLayout } from './kitchenUnits';

// Both exports and the preview use the same vector primitives in A4 points.
type Stroke = { a: Point; b: Point; width: number; color: string; dashed: boolean };
type Label = { text: string; x: number; y: number; size: number; color: string; bold: boolean; align: 'left' | 'center' | 'right' };
export interface Sheet { title: string; lines: Stroke[]; labels: Label[]; face?: string }
const W = 841.89, H = 595.28;
const ink = '#182b3d', dim = '#526778', accent = '#006e73', rule = '#b7c8ce';
const pt = (x: number, y: number) => ({ x, y });
const pad = (n: number) => String(n).padStart(2, '0');

export function kitchenSheets(faces: Face[], units: Units, name = ''): Sheet[] {
  const sheets: Sheet[] = [];
  const imperial = units === 'imperial';
  const fmt = (n: number) => String(Number((imperial ? n / 2.54 : n).toFixed(imperial ? 2 : 1)));
  const walls = faces.filter(f => !f.island);
  if (!walls.length) return [];
  let page: Sheet;
  const line = (a: Point, b: Point, width = 0.9, color = ink, dashed = false) => page.lines.push({ a, b, width, color, dashed });
  const label = (text: string, x: number, y: number, size = 10, color = ink, bold = false, align: Label['align'] = 'left') =>
    page.labels.push({ text, x, y, size, color, bold, align });
  const box = (x: number, y: number, w: number, h: number, width = 0.9, color = ink, dashed = false) => {
    const corners = [pt(x,y),pt(x+w,y),pt(x+w,y+h),pt(x,y+h)];
    corners.forEach((p,i) => line(p, corners[(i+1)%4], width, color, dashed));
  };
  const begin = (title: string, face?: string) => {
    page = { title, face, lines: [], labels: [] };
    sheets.push(page);
    label('HomeDesigner    /    ' + (name || 'KITCHEN'), 32, 31, 10, accent, true);
    label(title, 32, 60, 21, ink, true);
    label(imperial ? 'INCHES' : 'CENTIMETRES', W-32, 34, 10, dim, true, 'right');
    label('K' + pad(sheets.length), W-32, 60, 17, accent, true, 'right');
    line(pt(32,75),pt(W-32,75),1.2);
    line(pt(32,550),pt(W-32,550),0.7,rule);
    label('Inside faces   /   Dimensions govern. Do not scale.', 32, 572, 9, dim);
    label('Planning only. Have outlet locations verified before installation.', W-32, 572, 9, dim, false, 'right');
  };
  const dimension = (a: Point, b: Point, n: number, bold = false) => {
    line(a,b,0.65,dim);
    for (const p of [a,b]) line(pt(p.x-3,p.y+3),pt(p.x+3,p.y-3),0.85,dim);
    const vertical = Math.abs(b.x-a.x)<0.1;
    if (vertical || Math.abs(b.x-a.x) > fmt(n).length*5+4)
      label(fmt(n), (a.x+b.x)/2-(vertical?6:0), (a.y+b.y)/2+(vertical?3:-5), bold?11:9, dim, bold, vertical?'right':'center');
  };
  const outlet = (x: number, y: number, code: string, double: boolean) => {
    const w = double ? 16 : 10;
    box(x-w/2,y-5,w,10,1.4,accent);
    for (const dx of double ? [-3.6,3.6] : [0]) for (const i of [-1.4,1.4])
      line(pt(x+dx+i,y-2),pt(x+dx+i,y+2),1,accent);
    label(code,x,y+15,8,accent,true,'center');
  };
  begin('Kitchen plan  /  Top view');
  const {min,max} = boundsOf(walls.map(f=>f.start));
  const w = max.x-min.x, h = max.y-min.y;
  const scale = Math.min(430/w,350/h);
  const x = 315-w*scale/2, y = 320-h*scale/2;
  const map = (p: Point) => pt(x+(p.x-min.x)*scale,y+(p.y-min.y)*scale);
  dimension(pt(x,y-34),pt(x+w*scale,y-34),w,true);
  dimension(pt(x-34,y),pt(x-34,y+h*scale),h,true);
  for (const face of faces) {
    const loc = (u: number, v: number) => map(at(face.start, face.u, u, v));
    if (!face.island) {
      line(loc(0,0),loc(face.width,0),2);
      for (const cut of face.cuts) {
        const a = cut.x-cut.width/2, b = a+cut.width;
        line(loc(a,0),loc(b,0),2.3,'#ffffff');
        if (cut.window) for (const offset of [-2,2]) line(loc(a,offset),loc(b,offset),1,accent);
        else line(loc(a,0),loc(b,0),0.7,dim,true);
      }
    }
    const mid = loc(face.width/2, (face.island?8:-15)/scale);
    label(face.id,mid.x,mid.y+3,10,accent,true,'center');
    for (const {item,code,returnArm,x:offset} of face.pieces) {
      if (returnArm) continue;
      const c = map(item.position);
      if (isSocket(item.type)) {
        outlet(c.x,c.y,code,item.type === 'elec_socket_double');
        continue;
      }
      const upper = KITCHEN_UNIT_BY_TYPE[item.type]?.family === 'wall';
      const corners = footprint(item).map(map);
      corners.forEach((a,i)=>line(a,corners[(i+1)%corners.length],upper?1:0.9,upper?accent:ink,upper));
      const local = (dx: number,dy: number) => map(at(item.position,face.u,item.width*dx,item.depth*dy));
      const kind = KITCHEN_UNIT_BY_TYPE[item.type]?.kind;
      const mark = local(0,-.22); // behind the unit's number, whichever way the wall runs
      if (upper && item.integratedHood) {
        for(const y of [-.32,-.22,-.12]) line(local(-.34,y),local(.34,y),.8,accent);
      }
      if (kind==='sink') {
        const basin = [local(-.32,-.35),local(.32,-.35),local(.32,.08),local(-.32,.08)];
        basin.forEach((a,i)=>line(a,basin[(i+1)%4],0.8,dim));
        line(local(0,-.43),local(0,-.21),1.6,dim);
      } else if (kind?.includes('hob')) {
        for (const dx of [-.22,.22]) for (const dy of [-.24,.15]) {
          const ring = Array.from({length:16},(_,i)=>local(dx+.12*Math.cos(i*Math.PI/8),dy+.12*Math.sin(i*Math.PI/8)));
          ring.forEach((a,i)=>line(a,ring[(i+1)%16],0.7,dim));
        }
      } else if (kind==='oven_tower') {
        label('OV',mark.x,mark.y+3,9,accent,true,'center');
      } else if (item.type==='fridge' || kind==='fridge_tall') {
        line(local(-.4,.4),local(.4,.4),1.3,dim);
        label('FF',mark.x,mark.y+3,9,accent,true,'center');
      } else if (kind==='dishwasher') {
        label('DW',mark.x,mark.y+3,9,accent,true,'center');
      }
      if (!upper && item.width*scale>17) {
        // Keep the cabinet number clear of the dashed upper corner return.
        const corner = face.pieces.find(p=>p.item.type==='kitchen_upper_corner' && !p.returnArm
          && Math.abs(p.x-offset)<p.item.width/2);
        const shift = corner ? (corner.item.mirrored ? -1 : 1)*item.width*.2 : 0;
        const center = map(at(item.position,face.u,shift,item.depth*0.23));
        label(code,center.x,center.y+3,9,ink,true,'center');
      }
    }
  }
  label('DRAWING KEY',595,126,11,accent,true);
  for (const [i,text] of ['Base or tall unit','Upper cabinet','Outlet centre'].entries()) {
    const y = 158+i*30;
    if (i===2) outlet(609,y-3,'',true);
    else line(pt(596,y-3),pt(623,y-3),1.2,i?accent:ink,!!i);
    label(text,635,y,10);
  }
  label('FRONT VIEWS',595,270,11,accent,true);
  const fronts = faces.filter(f=>f.pieces.length);
  for (const [i,f] of fronts.slice(0,9).entries()) {
    label((f.island?'Run ':'Wall ')+f.id,595,299+i*24,10,ink,true);
    label(fmt(f.width),715,299+i*24,10,dim,false,'right');
    label('K'+pad(i+2),795,299+i*24,10,accent,true,'right');
  }
  label('Read each front from inside the room.',595,528,9,dim);
  if (fronts.length<=7) {
    const has = (type: string) => fronts.some(f=>f.pieces.some(p=>p.item.type===type));
    if (has('dishwasher')) label('DW    Dishwasher',595,468,9,dim);
    if (has('kitchen_fridge_tall')) label('FF      Fridge-freezer',595,484,9,dim);
    if (has('kitchen_oven_tower')) label('OV     Oven + microwave',595,500,9,dim);
  }

  for (const f of fronts) {
    begin('Front view  /  '+(f.island?'Run ':'Wall ')+f.id,f.id);
    const s = Math.min(420/f.width,310/f.height);
    const left = 310-f.width*s/2, right = left+f.width*s;
    const floor = 318+f.height*s/2, top = floor-f.height*s;
    box(left,top,f.width*s,f.height*s,1.2);
    dimension(pt(left,top-29),pt(right,top-29),f.width,true);
    dimension(pt(left-20,top),pt(left-20,floor),f.height,true);
    for (const cut of f.cuts) {
      const a = left+(cut.x-cut.width/2)*s, b = floor-(cut.bottom+cut.height)*s;
      box(a,b,cut.width*s,cut.height*s,1,dim);
      if (cut.window) box(a+4,b+4,cut.width*s-8,cut.height*s-8,0.6,dim);
      label(cut.window?'Window':'Door',a+cut.width*s/2,b+cut.height*s/2,9,dim,false,'center');
    }
    const ordered = [...f.pieces].sort((a,b)=>a.x-b.x);
    const units = ordered.filter(p=>!isSocket(p.item.type));
    const sockets = ordered.filter(p=>isSocket(p.item.type));
    const levels = [...new Set([0,...units.flatMap(p=>[p.bottom,p.bottom+unitHeightCm(p.item)])])].sort((a,b)=>a-b);
    for (let i=1;i<levels.length;i++) {
      const low = levels[i-1], high = levels[i];
      if ((high-low)*s>13) dimension(pt(right+44,floor-high*s),pt(right+44,floor-low*s),high-low);
    }
    for (const {item,x,bottom,code,returnArm} of units) {
      const span = returnArm ? item.depth : item.width;
      const width = span*s, height = unitHeightCm(item)*s;
      const a = left+x*s, b = floor-bottom*s;
      const unit = KITCHEN_UNIT_BY_TYPE[item.type];
      box(a-width/2,b-height,width,height);
      if (unit?.kind==='upper_corner' || unit?.kind==='corner') {
        const arm = cornerArm(item.width,item.depth,unit.kind==='upper_corner'?35:60)*s;
        const edge = a+((!!item.mirrored!==!!returnArm)?1:-1)*(width/2-arm);
        line(pt(edge,b-height),pt(edge,b),0.7,dim,true);
      }
      if (unit && ['oven_tower','wall_microwave','oven','oven_hob','oven_hob_gas'].includes(unit.kind)) {
        const layout = unitLayout(unit.kind,item.width/100,item.depth/100,item.height/100);
        for (const part of layout.fittings) {
          if (part.id!=='oven_front' && part.id!=='microwave_front') continue;
          const [fw,fh] = FITTING_SIZE[part.id].map(v=>v*part.s*100*s);
          const top = b-part.y*100*s-fh;
          box(a-fw/2,top,fw,fh,0.8,ink);
          box(a-fw*.4,top+fh*.22,fw*.8,fh*.68,0.65,dim);
          if (fw>36 && fh>22) label(part.id==='oven_front'?'Oven':'Micro',a,top+fh*.6,8,accent,true,'center');
        }
      }
      if (unit?.kind==='fridge_tall') {
        const split = b-Math.min(BASE_LINE*100,PLINTH_H*100+(item.height-PLINTH_H*100)*0.45)*s;
        line(pt(a-width/2,split),pt(a+width/2,split));
        line(pt(a+width*.35,split-height*.11),pt(a+width*.35,split+height*.11),1.4);
      }
      if (unit?.kind==='dishwasher') line(pt(a-width*.31,b-height+10*s),pt(a+width*.31,b-height+10*s),1.5);
      if (item.type==='wall_cabinet' && item.integratedHood) {
        box(a-width/2,b-4*s,width,4*s,0.9,accent);
        line(pt(a-width*.35,b-2*s),pt(a+width*.35,b-2*s),0.7,accent);
      }
      if (unit?.worktop) {
        const slab = b-height+WORKTOP_T*100*s, toe = b-PLINTH_H*100*s;
        line(pt(a-width/2,slab),pt(a+width/2,slab));
        line(pt(a-width/2,toe),pt(a+width/2,toe),0.6,dim);
      }
      if (unit?.family==='wall' && item.underLight) line(pt(a-width/2+1,b+2),pt(a+width/2-1,b+2),2,accent);
      const codeY = unit?.kind==='oven_tower' ? b-30*s :
        unit?.kind==='wall_microwave' ? b-height+12 : unit?.kind.startsWith('oven') ? b-16*s : b-height/2+3;
      const codeX = unit?.kind==='upper_corner' || unit?.kind==='corner'
        ? a+((!!item.mirrored!==!!returnArm)?-1:1)*width*.28 : a;
      if (width>18 && height>15) label(code,codeX,codeY,9,ink,true,'center');
      if (unit?.family!=='wall') dimension(pt(a-width/2,floor+21),pt(a+width/2,floor+21),span);
    }
    for (const {item,x,bottom,code} of sockets)
      outlet(left+x*s,floor-(bottom+item.height/2)*s,code,item.type==='elec_socket_double');
    const rows = [...units,...sockets];
    for(let i=0;i<rows.length;i+=14) {
      if(i) begin('Dimensions  /  '+f.id+'  (continued)',f.id);
      const start = i?32:576;
      label('UNITS',start,112,11,accent,true);
      label('Width x depth x height',start,132,9,dim);
      label('Left edge / base above floor',start,146,9,dim);
      let socketHeading = false;
      rows.slice(i,i+14).forEach(({code,item,x,bottom,returnArm},j)=>{
        const socket = isSocket(item.type);
        const y = 171+j*23;
        if(socket && !socketHeading) {
          label('OUTLETS    /    centre from left, floor',start,y,10,accent,true);
          socketHeading = true;
        }
        const baseline = y+(socket?22:0);
        const type = item.type==='wall_cabinet' && item.integratedHood ? 'Extractor' : socket ? (item.type==='elec_socket_double'?'Double':'Single')
          : item.type==='kitchen_fridge_tall' ? 'Built-in FF'
          : item.type==='kitchen_upper_corner' ? 'Corner upper'
          : item.type==='kitchen_wall_microwave' ? 'Microwave'
          : item.type==='kitchen_oven_tower' ? 'Oven + micro'
          : (KITCHEN_UNIT_BY_TYPE[item.type]?.family==='wall'?'Upper':KITCHEN_UNIT_BY_TYPE[item.type]?.label ?? 'Fridge');
        label(code,start,baseline,9,accent,true);
        label(type.slice(0,13),start+23,baseline,9,ink,true);
        const [width,depth] = returnArm ? [item.depth,item.width] : [item.width,item.depth];
        if (!socket) label([width,depth,unitHeightCm(item)].map(fmt).join(' x '),start+88,baseline,imperial?8:9);
        label(socket?[x,bottom+item.height/2].map(fmt).join(' / '):[x-width/2,bottom].map(fmt).join(' / '),
          start+232,baseline,9,dim,false,'right');
        line(pt(start,baseline+6),pt(start+232,baseline+6),0.5,rule);
      });
    }
    if (units.some(p=>KITCHEN_UNIT_BY_TYPE[p.item.type]?.family==='wall' && p.item.underLight)) {
      line(pt(579,524),pt(602,524),2,accent);
      label('Under-cabinet LED',611,527,9,dim);
    }
  }
  return sheets;
}

export function sheetSvg(sheets: Sheet[]) {
  const escape = (text: string) => text.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  const body = sheets.map(({lines,labels},i) => `<g transform="translate(0 ${i*H})">
    ${lines.map(({a,b,width,color,dashed})=>`<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="${color}" stroke-width="${width}"${dashed?' stroke-dasharray="4 3"':''}/>`).join('')}
    ${labels.map(l=>`<text x="${l.x}" y="${l.y}" font-size="${l.size}" font-weight="${l.bold?700:400}" fill="${l.color}" text-anchor="${l.align==='center'?'middle':l.align==='right'?'end':'start'}">${escape(l.text)}</text>`).join('')}
  </g>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H*sheets.length}" viewBox="0 0 ${W} ${H*sheets.length}" font-family="Arial,sans-serif"><rect width="100%" height="100%" fill="white"/>${body}</svg>`;
}

/** One sheet on the PDF's current A4 landscape page. */
export function drawSheet(pdf: jsPDF, {lines,labels}: Sheet) {
  for (const {a,b,color,width,dashed} of lines) {
    pdf.setLineWidth(width).setDrawColor(color).setLineDashPattern(dashed?[4,3]:[],0).line(a.x,a.y,b.x,b.y);
  }
  for (const l of labels) {
    pdf.setFont('helvetica',l.bold?'bold':'normal').setFontSize(l.size).setTextColor(l.color).text(l.text,l.x,l.y,{align:l.align});
  }
}

export async function sheetPdf(sheets: Sheet[]) {
  const { jsPDF } = await import('jspdf');
  const pdf = new jsPDF({orientation:'landscape',unit:'pt',format:'a4',compress:true});
  sheets.forEach((sheet,i)=>{
    if(i) pdf.addPage('a4','landscape');
    drawSheet(pdf, sheet);
  });
  return pdf.output('datauristring');
}
