"""Comparison suite. Run after generating candidates. Baselines live in work/old and work/live."""
import sys,pathlib
sys.path.insert(0,str(pathlib.Path(__file__).parent))
from studio import *
from mathutils import Matrix
assert bpy.app.background
def place(key,x,y,w,d,z=0):
 f=W/'old'/(key+'.glb') if old else (W/'live/public/models/chest_of_drawers.glb' if key=='chest_of_drawers' else P/'render1'/(key+'.glb'))
 bpy.ops.object.select_all(action='DESELECT')
 obs=read(f);lo,up=bounds(obs);ext=up-lo
 s=min(w/ext.x,d/ext.y)
 tr=Matrix.Translation((x,y,z))@Matrix.Scale(s,4)@Matrix.Translation((-(lo.x+up.x)/2,-(lo.y+up.y)/2,-lo.z))
 world=[(o,tr@o.matrix_world.copy()) for o in obs]
 for o,m in world:o.parent=None;o.matrix_world=m
def slab(x,y,z,w,d,h,col):
 bpy.ops.mesh.primitive_cube_add(size=1,location=(x,y,z));o=bpy.context.object
 o.dimensions=(w,d,h);m=bpy.data.materials.new('Studio');m.diffuse_color=(*col,1);m.use_nodes=True;m.node_tree.nodes.get('Principled BSDF').inputs['Base Color'].default_value=(*col,1);o.data.materials.append(m)
def light(pt,power,tone,r):
 bpy.ops.object.light_add(type='POINT',location=pt);l=bpy.context.object.data;l.energy=power;l.color=tone;l.shadow_soft_size=r
for old in (True,False):
 for night in (False,True):
  clear()
  oak=(.32,.19,.105);ivory=(.79,.72,.56);green=(.14,.24,.21)
  slab(-1.35,0,-.055,3.8,3.3,.1,oak)
  for i in range(19):slab(-3.15+.2*i,0,-.004,.197,3.3,.008,tuple(v*(1+.07*(i%3)) for v in oak))
  slab(1.9,0,-.05,2.7,3.3,.1,(.49,.44,.38))
  slab(0,1.66,1.15,6.5,.1,2.3,ivory)
  slab(-1.35,1.585,1.15,3.8,.06,2.3,green)
  slab(.55,.53,1.15,.095,2.25,2.3,ivory)
  for i in range(3):
   slab(-1.76+i*.51,1.53,1.56,.44,.05,.64,oak)
   slab(-1.76+i*.51,1.49,1.56,.39,.04,.58,[ivory,(.5,.19,.09),(.4,.45,.28)][i])
  slab(-1.25,-.36,.007,2.32,2.18,.014,(.56,.44,.31))
  place('bed_double',-1.25,.36,1.6,2.1,.014)
  place('chest_of_drawers',-2.67,1.26,.9,.45)
  slab(-.09,1.23,.25,.49,.5,.5,oak)
  place('table_lamp',-.09,1.23,.28,.28,.5)
  place('bathtub',2.08,1.15,1.7,.75)
  place('sink',1.18,-.34,.6,.45)
  place('toilet',2.63,-.44,.4,.65)
  bpy.context.view_layer.update()
  objs=[o for o in bpy.context.scene.objects if o.type=='MESH']
  st=studio(objs,night);s,f=st;f.hide_render=True
  for l in bpy.data.lights:l.energy*=.36
  if night:
   light((-.09,1.01,1),44,(1,.47,.16),.15)
   light((2.1,.45,2.1),84,(1,.7,.41),.45)
  else:light((-3,-2,4),490,(1,.89,.75),1.1)
  s.cycles.samples=6
  shot(objs,P/'rooms'/(('1-day' if not night else '2-evening')+('-a-live' if old else '-b-study')+'.png'),12,31,680,setup=st)
