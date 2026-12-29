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
