/** Planner helper. Coordinates in plan cm, clockwise degrees from plan south.
 * Pass the point on the finished wall face and an inward unit direction.
 * Caller checks available wall length, openings, other objects and headroom.
 */
export function alignToWall(item, wallFace, inward, ceilingCm=260) {
 const n=Math.hypot(inward.x,inward.y)
 if(!Number.isFinite(n)||n===0) throw Error('Missing inward normal')
 if(!item.backAnchorCm) throw Error('No wall preference')
 const x=inward.x/n,y=inward.y/n
 const rotation=(Math.atan2(-x,y)*180/Math.PI+360)%360
 const at=d=>({x:wallFace.x+x*d,y:wallFace.y+y*d})
 if(item.baseCm+item.heightCm>ceilingCm) throw Error('Insufficient height')
 return {type:item.type,rotation,position:at(item.depthCm/2),elevation:item.baseCm,
  front:at(item.depthCm), accessEnd:at(item.depthCm+item.frontClearCm)}
}
export function facePoint(position, target) {
 if(position.x===target.x&&position.y===target.y) throw Error('Coincident points')
 return (Math.atan2(position.x-target.x,target.y-position.y)*180/Math.PI+360)%360
}
/** Resolve model base above floor in cm. Return an explicit elevation.
 * For ceiling fixtures the app may add its own pendant reach correction.
 * Use this to validate placement, never add both offsets.
 */
export function resolveBase(item,ceilingCm,surfaceCm) {
 if(!Number.isFinite(ceilingCm)||ceilingCm<=0) throw Error('Missing ceiling')
 const z=item.mode==='ceiling'?ceilingCm-item.heightCm:item.mode==='surface'?surfaceCm:item.baseCm
 if(!Number.isFinite(z)||z<0||z+item.heightCm>ceilingCm) throw Error('Invalid support or headroom')
 return z
}
