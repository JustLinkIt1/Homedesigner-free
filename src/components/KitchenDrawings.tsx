import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Download, Plus, Trash2, X } from 'lucide-react';
import { useDesign } from '../store/designStore';
import { useProStore } from '../store/proStore';
import { useI18n } from '../lib/i18n';
import { requirePro } from '../lib/pro';
import { slugify } from '../lib/appInfo';
import { saveText, saveImage } from '../lib/native';
import { isolateRoom } from '../lib/roomPlanner';
import { at, kitchenFaces, isSocket, isUnit, type Face } from '../lib/kitchenDrawing';
import { kitchenSheets, sheetSvg, sheetPdf } from '../lib/kitchenSheets';
import { pointInPolygon } from '../lib/geometry';
import Modal from './Modal';
import './kitchenDrawings.css';

function Outlet({ face, socket, factor }: { face: Face; socket?: Face['pieces'][number]; factor: number }) {
  const t = useI18n();
  const item = socket?.item;
  const [offset,setOffset] = useState(socket ? String(+((socket.x)/factor).toFixed(2)) : '');
  const [height,setHeight] = useState(socket ? String(+((socket.bottom+socket.item.height/2)/factor).toFixed(2)) : '');
  const [double,setDouble] = useState(false);
  const x = Number(offset)*factor, h = Number(height)*factor;
  const changed = !socket || Math.abs(socket.x-x)>0.015 || Math.abs(socket.bottom+socket.item.height/2-h)>0.015;
  const radius = (item?.type==='elec_socket_double' || double) ? 7.3 : 4.3;
  const valid = x >= radius && x <= face.width-radius && h >= 4.5 && h <= face.height-4.5 &&
    !face.cuts.some(o => Math.abs(x-o.x)<o.width/2+radius && h+4.5>o.bottom && h-4.5<o.bottom+o.height) &&
    !face.pieces.some(p => isSocket(p.item.type) && p.item.id!==item?.id &&
      Math.abs(p.x-x)<radius+(p.item.type==='elec_socket_double'?7.3:4.3) && Math.abs(p.bottom+4.5-h)<9);
  return <form className="kd-outlet" onSubmit={e=>{
    e.preventDefault();
    if(!valid) return;
    const store = useDesign.getState();
    const position = at(face.start, face.u, x, (item?.depth ?? 32)/2);
    const placement = { rotation: (Math.atan2(face.u.y,face.u.x)*180/Math.PI+360)%360, elevation: h-(item?.height ?? 9)/2 };
    if(item) store.updateFurniture(item.id,{position,...placement});
    else {
      store.addFurniture(double?'elec_socket_double':'elec_socket',position,placement);
      setOffset(''); setHeight('');
    }
  }}>
    {socket ? <b>{socket.code}</b> : <select value={double?'2':'1'} onChange={e=>setDouble(e.target.value==='2')} aria-label={t('Socket')}>
      <option value="1">1×</option><option value="2">2×</option></select>}
    <input required type="number" step="any" inputMode="decimal" aria-invalid={!!offset && !!height && !valid} aria-label={t('From left')} value={offset} onChange={e=>setOffset(e.target.value)} />
    <input required type="number" step="any" inputMode="decimal" aria-invalid={!!height && !!offset && !valid} aria-label={t('Above floor')} value={height} onChange={e=>setHeight(e.target.value)} />
    <button className="btn" type="submit" disabled={!valid || !changed} aria-label={item?t('Save'):t('Add socket')}>{item?<Check size={17}/>:<Plus size={17}/>}</button>
    {item && <button className="btn" type="button" aria-label={t('Delete object')} onClick={()=>useDesign.getState().deleteById('furniture',item.id)}><Trash2 size={16}/></button>}
  </form>;
}

export default function KitchenDrawings({ roomId, close }: { roomId?: string; close: () => void }) {
  const t = useI18n();
  const rooms = useDesign(s=>s.rooms);
  const walls = useDesign(s=>s.walls);
  const furniture = useDesign(s=>s.furniture);
  const openings = useDesign(s=>s.openings);
  const units = useDesign(s=>s.units);
  const pro = useProStore(s=>s.isPro);
  const [id,choose] = useState(roomId);
  const [wall,setWall] = useState('');
  const [preview,setPreview] = useState(0);
  const [zoom,setZoom] = useState(false);
  const [busy,setBusy] = useState(false);
  const [failed,setFailed] = useState(false);
  const room = rooms.find(r=>r.id===id) ?? rooms.find(r=>furniture.some(f=>isUnit(f.type) && pointInPolygon(f.position,r.points))) ?? rooms[0];
  const faces = useMemo(()=>room ? kitchenFaces(isolateRoom(room,{walls,furniture,openings})) : [],[room,walls,furniture,openings]);
  const facesWithWalls = faces.filter(f=>!f.island);
  const face = facesWithWalls.find(f=>f.id===wall) ?? facesWithWalls.find(f=>f.pieces.length) ?? facesWithWalls[0];
  const sheets = useMemo(()=>kitchenSheets(faces,units),[faces,units]);
  const index = sheets[preview]?preview:0;
  const factor = units==='imperial'?2.54:1;
  const save = async (pdf: boolean) => {
    if(pdf && !pro) { close(); requirePro('pdfExport','pdfExport:pdf'); return; }
    setBusy(true); setFailed(false);
    try {
      const prefix = slugify(useDesign.getState().projectName)+'-kitchen';
      if(pdf) await saveImage(await sheetPdf(sheets),prefix+'.pdf');
      else await saveText(sheetSvg(sheets),prefix+'.svg','image/svg+xml');
    } catch { setFailed(true); } finally { setBusy(false); }
  };
  return createPortal(<Modal open onClose={close} className="kd" labelledBy="kd-title">
    <div className="modal-head"><h2 id="kd-title">{t('Kitchen drawings')}</h2>
      <button className="btn" onClick={close} aria-label={t('Close')}><X size={18}/></button></div>
    <div className="modal-body">
      {!roomId && <select aria-label={t('Room')} value={room?.id} onChange={e=>{choose(e.target.value); setWall(''); setPreview(0);}}>
        {rooms.map(r=><option key={r.id} value={r.id}>{r.name || t('Room')}</option>)}</select>}
      {face && sheets.length ? <>
        <nav>{sheets.map((sheet,i)=><button className="btn" key={i} onClick={()=>{
          setPreview(i);
          if(sheet.face && facesWithWalls.some(f=>f.id===sheet.face)) setWall(sheet.face);
        }} aria-pressed={i===index}>
          {i===0?t('Top view'):t('Front view')+' '+sheet.face}</button>)}</nav>
        <div className="kd-preview"><button aria-pressed={zoom} onClick={()=>setZoom(!zoom)}>
          <img src={'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(sheetSvg([sheets[index]]))} alt={sheets[index].title}/>
        </button></div>
        <div className="kd-legend"><strong>{t('Outlet centres')} ({factor===1?'cm':'in'})</strong>
          <select aria-label={t('wall')} value={face.id} onChange={e=>{
            setWall(e.target.value);
            setPreview(Math.max(0,sheets.findIndex(s=>s.face===e.target.value)));
          }}>
            {facesWithWalls.map(f=><option value={f.id} key={f.id}>{t('wall')} {f.id} · {+(f.width/factor).toFixed(2)}</option>)}
          </select></div>
        <div className="kd-outlet"><span/><small>{t('From left')}</small><small>{t('Above floor')}</small></div>
        {face.pieces.filter(p=>isSocket(p.item.type)).map(p=><Outlet face={face} socket={p} factor={factor} key={p.item.id+'-'+p.x+'-'+p.bottom}/>)}
        <Outlet key={room.id+face.id} face={face} factor={factor}/>
      </> : <p>{t('No room detected')}</p>}
      {failed && <p role="alert">{t('Export failed')}</p>}
    </div>
    <div className="modal-foot">
      <button className="btn primary" disabled={!sheets.length||busy} onClick={()=>save(false)}><Download size={16}/> SVG</button>
      <button className="btn" disabled={!sheets.length||busy} onClick={()=>save(true)}><Download size={16}/> PDF {!pro && 'PRO'}</button>
    </div>
  </Modal>,document.body);
}
