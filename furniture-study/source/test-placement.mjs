import {alignToWall,facePoint} from './placement.mjs'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const get=f=>readFileSync(new URL('../'+f,import.meta.url))
const data=JSON.parse(get('placement.json'))
let count=0,walls=0
for(const item of Object.values(data.items)){
 for(const tier of ['ui1','render1']){
  const b=get(tier+'/'+item.type+'.glb')
  let j=JSON.parse(b.toString('utf8',20,20+b.readUInt32LE(12)))
  assert.deepEqual(j.asset.extras.homeDesignerPlacement,item)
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
