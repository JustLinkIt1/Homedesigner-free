import sys,pathlib
sys.path.insert(0,str(pathlib.Path(__file__).parent))
from studio import *
assert bpy.app.background
def insert(k,x,y,z=0,deg=0):
 bpy.ops.object.select_all(action='DESELECT')
 for o in read(P/'render1'/(k+'.glb')):
  o.location+=Vector((x,y,z));o.rotation_euler.z=math.radians(deg)
def block(loc,size,color):
 bpy.ops.mesh.primitive_cube_add(size=1,location=loc)
 o=bpy.context.object;o.dimensions=size
 m=bpy.data.materials.new('Studio');m.use_nodes=True;m.node_tree.nodes.get('Principled BSDF').inputs['Base Color'].default_value=(*color,1)
 o.data.materials.append(m)
def light(loc,target,power,col,w,h):
 bpy.ops.object.light_add(type='AREA',location=loc);l=bpy.context.object
 l.rotation_euler=(Vector(target)-l.location).to_track_quat('-Z','Y').to_euler()
 l.data.energy=power;l.data.color=col;l.data.shape='RECTANGLE';l.data.size=w;l.data.size_y=h
for bath in [True,False]:
 clear()
 warm=(1,.63,.36);ivory=(.7,.58,.46);brass=(.37,.19,.08)
 block((0,.09,1.45),(9,.16,2.9),ivory if bath else (.19,.23,.21))
 block((0,-3,2.9),(9,6,.12),ivory)
 if bath:
  for i in range(-5,6):
   for j in range(6):block((i*.85,-.425-j*.85,-.02),(.847,.847,.04),(.46+.01*(i%2),.39,.31))
  for x in [-2.7,-1.1,1.1,2.7]:block((x,0,1.41),(.01,.025,2.82),brass)
  insert('twin_trough',0,-.285)
  insert('suite_mirror',0,-.04,1.12)
  insert('spa_linen',-1.55,-.215)
  insert('brass_warmer',1.72,-.10,.43)
  insert('copper_slipper',1.13,-1.62,0,12)
  insert('hammam_bench',-1.47,-1.38,0,-12)
  light((-2,-2.5,2.55),(0,0,.7),210,(1,.93,.84),2.3,1.8)
  for x in [-.46,.46]:light((x,-.15,2.26),(x,-.32,.82),21,warm,.45,.2)
 else:
  for j in range(28):block((0,-.10-.2*j,-.02),(10,.197,.04),(.23+(j%3)*.016,.134,.072))
  for x in [-2.42,-1.84,-1.14,1.14,1.84,2.42]:block((x,-.01,1.42),(.025,.035,2.85),brass)
  for i in [-1,1]:
   insert('floating_bedbox',1.49*i,-.185,.31)
   block((1.49*i,-.005,1.54),(.48,.03,1.98),(.29,.335,.28))
   light((1.49*i,-.30,2.54),(1.49*i,0,1.16),34,warm,.22,.28)
  block((0,-1.91,.006),(3.1,2.48,.012),(.49,.39,.29))
  insert('cocoon_wing',0,-1.16,.012)
  insert('boucle_end',0,-2.63,.012)
  insert('cane_armoire',-2.51,-.31)
  insert('boudoir_shell',2.24,-1.36,0,-28)
  light((2.8,-3.1,2.55),(0,-1,.87),245,(1,.85,.67),2.2,2.5)
 s,ground=studio([o for o in bpy.context.scene.objects if o.type=='MESH'],True)
 ground.hide_render=True
 for l in list(bpy.data.lights)[-2:]:
  if l.shape=='SQUARE':l.energy=0
 for l in bpy.data.lights:
  if l.shape=='SQUARE':l.energy=0
 light((-1,-4,2.3),(-1,.1,.78),72,(.75,.85,1),2,2)
 cam=s.camera;cam.data.type='PERSP';cam.data.lens=40
 cam.location=(.86,-5.45,1.62) if bath else (1.42,-6.55,1.56)
 cam.rotation_euler=(Vector((0,-.57,1.05) if bath else (-.15,-1.3,1.03))-cam.location).to_track_quat('-Z','Y').to_euler()
 s.render.resolution_x=960;s.render.resolution_y=600;s.cycles.samples=9
 s.render.filepath=str(P/('bath.png' if bath else 'bedroom.png'))
 bpy.ops.render.render(write_still=True)

