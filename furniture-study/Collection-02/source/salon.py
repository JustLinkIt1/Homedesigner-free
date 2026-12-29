import sys,pathlib
sys.path.insert(0,str(pathlib.Path(__file__).parent))
from studio import *
assert bpy.app.background
clear()
cat=json.loads((P/'catalog.json').read_text())
def insert(key,x,y,z=0,angle=0):
 bpy.ops.object.select_all(action='DESELECT')
 f=P/'render1'/(key+'.glb')
 if not f.exists():f=P.parent/'render1'/(key+'.glb')
 for o in read(f):
  o.location+=Vector((x,y,z));o.rotation_euler.z=math.radians(angle)
insert('ladder_library',-1.6,-.39)
for x in [.26,1.76]:
 insert('library_dado',x,-.035)
 insert('tiered_fan',x,-.064,1.48)
insert('reading_chaise',1.25,-1.18,.009,-32)
insert('nesting_ovals',-.10,-1.9,.01)
insert('travertine_mushroom',-.33,-1.99,.45)
insert('washi_beacon',2.24,-.56)
insert('cascade_pendant',-.58,-1.15,1.61)
def slab(pt,sz,c):
 bpy.ops.mesh.primitive_cube_add(size=1,location=pt);o=bpy.context.object;o.dimensions=sz
 m=bpy.data.materials.new('Set');m.use_nodes=True;m.node_tree.nodes.get('Principled BSDF').inputs['Base Color'].default_value=(*c,1);o.data.materials.append(m)
slab((0,.06,1.5),(9,.1,3),(.28,.225,.18))
for j in range(25):slab((0,-.11-j*.22,-.026),(10,.219,.05),(.25+j%3*.02,.14,.08))
slab((0,-1.85,.004),(3.36,1.5,.008),(.42,.33,.23))
slab((0,-2.5,2.65),(10,5,.1),(.48,.4,.32))
bpy.context.view_layer.update()
s,ground=studio([o for o in bpy.context.scene.objects if o.type=='MESH'],True)
ground.hide_render=True
for l in bpy.data.lights:l.energy=0
bpy.ops.object.light_add(type='AREA',location=(-2,-3.6,2.36))
l=bpy.context.object;l.rotation_euler=(Vector((0,0,1.1))-l.location).to_track_quat('-Z','Y').to_euler()
l.data.energy=220;l.data.size=3;l.data.color=(1,.87,.76)
s.camera.data.type='PERSP';s.camera.data.lens=44
s.camera.location=(-.62,-7.2,1.48)
s.camera.rotation_euler=(Vector((-.04,-.18,1.21))-s.camera.location).to_track_quat('-Z','Y').to_euler()
s.render.resolution_x=1100;s.render.resolution_y=645;s.cycles.samples=12
s.render.filepath=str(P/'salon.png')
bpy.ops.render.render(write_still=True)
