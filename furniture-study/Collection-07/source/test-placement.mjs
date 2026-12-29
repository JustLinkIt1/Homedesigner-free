import {alignToWall,facePoint} from './placement.mjs'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const get=f=>readFileSync(new URL('../'+f,import.meta.url))
const data=JSON.parse(get('placement.json'))
const cat=JSON.parse(get('catalog.json')).entries
assert.equal(cat.length,30)
const tags=JSON.parse(get('source/tags.json'))
for(const group of ['Accessories','Plants','Artwork','Curtains','Rugs']){
 assert.equal(cat.filter(e=>e.group===group).length,6)
}
for (const e of cat){
 const p=data.items[e.type]
 assert.equal(tags[e.type].id,e.type)
 assert.deepEqual(tags[e.type].rooms,e.rooms)
 assert.ok(e.tags.includes('type:'+e.productType))
 assert.ok(e.rooms.every(r=>e.tags.includes('room:'+r)))
 assert.ok(e.tags.some(t=>t.startsWith('style:')))
 if(e.group==='Artwork')assert.ok(p.avoidOpenings && p.mode==='wall')
 if(e.group==='Rugs')assert.ok(p.allowFurnitureAbove && p.layer==='floor')
 if(e.group==='Curtains'){
  assert.equal(p.align,e.type==='drape_portiere'?'door-centre':'window-centre')
  assert.equal(p.railHeightCm,e.mountY+e.height)
 }
 if(p.mode==='surface')assert.ok(p.supportRequired)
}
let count=0,walls=0
for(const item of Object.values(data.items)){
 for(const tier of ['ui1','render1']){
  const b=get(tier+'/'+item.type+'.glb')
  let j=JSON.parse(b.toString('utf8',20,20+b.readUInt32LE(12)))
  assert.deepEqual(j.asset.extras.homeDesignerPlacement,item)
  assert.deepEqual(j.asset.extras.homeDesignerTags,tags[item.type])
  for(const [x,y,a] of [[0,1,0],[-1,0,90],[0,-1,180],[1,0,270],[-1,1,45]]){
   const origin={x:134,y:222},target={x:134+x,y:222+y}
   assert.equal(facePoint(origin,target),a)
   if(item.backAnchorCm){
    const p=alignToWall(item,origin,{x,y})
    assert.equal(p.rotation,a)
    const r=p.rotation*Math.PI/180
    assert.ok(Math.hypot(p.position.x+Math.sin(r)*item.depthCm/2-origin.x,p.position.y-Math.cos(r)*item.depthCm/2-origin.y)<1e-6)
    assert.ok(Math.abs(Math.hypot(p.accessEnd.x-origin.x,p.accessEnd.y-origin.y)-item.depthCm-item.frontClearCm)<1e-6)
    walls++
   }
   count++
  }
 }
}
console.log(count,'direction checks,',walls,'wall and access checks')
import {resolveBase} from './placement.mjs'
let mounts=0
for(const i of Object.values(data.items)){
 const z=resolveBase(i,270,72)
 if(i.mode==='ceiling')assert.equal(z+i.heightCm,270)
 else if(i.mode==='surface'){
  assert.equal(z,72)
  assert.throws(()=>resolveBase(i,270))
 }else assert.equal(z,i.baseCm)
 assert.throws(()=>resolveBase(i,i.heightCm-1,72))
 mounts++
}
console.log(mounts,'mounts and insufficient headroom cases verified')
