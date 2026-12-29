import assert from 'node:assert/strict';
import { build } from 'esbuild';
const bundle = await build({entryPoints:['src/lib/wallPanels.ts'],bundle:true,format:'esm',
  write:false,define:{'import.meta.env.BASE_URL':'"/"'}});
const {newPanel, finishes, panelRects, clipPanel} = await import('data:text/javascript;base64,'+
  Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const wall={start:{x:0,y:0},end:{x:300,y:0},thickness:12,height:275};
const face={side:1,start:0,end:1};
const base={type:'kitchen_sink',position:{x:60,y:36},width:60,depth:60,height:90,rotation:0,worktop:'travertine'};
const upper={...base,type:'wall_cabinet',width:40,depth:35,position:{x:60,y:23.5},elevation:161};
const auto=newPanel('match',face,275,true);
const run=(items)=>panelRects(wall,auto,items);
assert.deepEqual(run([base,upper]).map(r=>[r.a,r.b,r.y0,r.y1,r.image]),[
  [30,40,90,150,'travertine'],[40,80,90,161,'travertine'],[80,90,90,150,'travertine']]);
assert.equal(run([base,{...base,position:{x:120,y:36}}]).length,1);
assert.equal(run([base,{...base,position:{x:130,y:36}}]).length,2);
assert.deepEqual(run([base,{...base,position:{x:120.6,y:36}}]).map(r=>[r.a,r.b]),[[30,150.6]]); // no hairline between two units
assert.equal(run([{...base,position:{x:60,y:86}}]).length,0);
assert.equal(run([{...base,rotation:180}]).length,0);
assert.equal(panelRects(wall,{...auto,side:-1},[{...base,position:{x:60,y:-36},rotation:180}]).length,1);
assert.equal(panelRects({...wall,end:{x:0,y:300}},auto,[{...base,position:{x:-36,y:60},rotation:90}])[0].a,30);
assert.equal(run([{...base,type:'kitchen_larder'}]).length,0);
for(const key of Object.keys(finishes)){
  const panel=newPanel(key,{...face,start:0.25,end:0.75},300);
  const [r]=panelRects(wall,panel,[]);
  assert.deepEqual(r,{a:75,b:225,y0:0,y1:275});
  assert.equal(clipPanel(r,{a:0,b:70,y0:0,y1:210}),null);
  assert.deepEqual(clipPanel(r,{a:60,b:90,y0:210,y1:275}),{a:75,b:90,y0:210,y1:275,image:undefined});
}
console.log('Panel fitting and clipping passed');

// --- one wall, two rooms; damaged saves; the room planner ----------------------
const extra = await build({stdin:{contents:`export * from './src/lib/wallPanels'; export { isolateRoom } from './src/lib/roomPlanner';`,resolveDir:process.cwd(),loader:'ts'},
  bundle:true,format:'esm',write:false,define:{'import.meta.env.BASE_URL':'"/"'}});
const {withPanel, panelOn, soundPanels, cropPanels, hasWorktopOn, isolateRoom} = await import('data:text/javascript;base64,'+
  Buffer.from(extra.outputFiles[0].contents).toString('base64'));
const left={side:1,start:0,end:0.4}, right={side:1,start:0.4,end:1}, behind={side:-1,start:0,end:1};
const both={...wall,panels:withPanel({...wall,panels:withPanel(wall,left,newPanel('jade',left,275))},right,newPanel('subway',right,275))};
assert.equal(panelOn(both,left).finish,'jade'); assert.equal(panelOn(both,right).finish,'subway'); assert.equal(panelOn(both,behind),undefined);
assert.deepEqual(withPanel(both,left,null).map(p=>p.finish),['subway']);
assert.equal(withPanel({...wall,panels:[newPanel('jade',left,275)]},left,null),undefined);
// Tiles over the whole wall: another choice for one room leaves the rest of them.
const cut=withPanel({...wall,panels:[newPanel('jade',face,275)]},left,newPanel('slate',left,275));
assert.deepEqual(cut.map(p=>[p.finish,p.start,p.end]),[['jade',0.4,1],['slate',0,0.4]]);
assert.deepEqual(cropPanels(both,right).map(p=>[p.finish,p.start,p.end]),[['subway',0,1]]);
assert.equal(cropPanels(both,behind),undefined);
assert.equal(hasWorktopOn(wall,face,[base]),true); assert.equal(hasWorktopOn(wall,behind,[base]),false);
assert.deepEqual(soundPanels({panels:'x'}),[]);
assert.deepEqual(soundPanels({panels:[null,{finish:'constructor',side:1},{finish:'jade',side:0}]}),[]);
const [mended]=soundPanels({panels:[{finish:'jade',side:1,start:-3,end:NaN,width:0,tileHeight:'a',joint:99,color:'red',grout:null}]});
assert.deepEqual([mended.start,mended.end,mended.width,mended.tileHeight,mended.joint,mended.color,mended.grout],[0,1,2,10,10,'#33766e','#c4bcb0']);
const roomed={id:'w',...both}; const room={id:'r',name:'Bath',points:[{x:120,y:0},{x:300,y:0},{x:300,y:200},{x:120,y:200}]};
const alone=isolateRoom(room,{walls:[roomed],openings:[],furniture:[]}).walls[0];
assert.deepEqual(alone.panels.map(p=>[p.finish,p.start,p.end]),[['subway',0,1]]);

// --- every finish has a name in every language ---------------------------------
const { readFileSync, readdirSync } = await import('node:fs');
for (const file of readdirSync('src/locales')) {
  const text=readFileSync('src/locales/'+file,'utf8');
  if (!/^[a-z]{2}\.ts$/.test(file)) continue;
  for (const [name] of Object.values(finishes)) assert.ok(text.includes(`'${name}':`),`${file}: ${name}`);
}
console.log('Rooms, damaged saves and names passed');
