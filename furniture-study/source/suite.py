import sys,pathlib
sys.path.insert(0,str(pathlib.Path(__file__).parent))
from studio import *
assert bpy.app.background
clear()
cat=json.loads((P/'catalog.json').read_text())
def insert(key,x,y,z=0):
 bpy.ops.object.select_all(action='DESELECT')
 obs=read(P/'render1'/(key+'.glb'))
 for o in obs:o.location+=Vector((x,y,z))
for k,x,y,z in [('dressing_wall',-1.54,-.315,0),('reed_panel',.11,-.025,0),('salon_panel',1.06,-.025,0),('gallery_cupboard',2.10,-.21,0),('opal_sconce',1.06,-.115,1.35),('hall_bench',.54,-.35,0),('orbit_pendant',-.74,-1.13,1.85),('suit_valet',-2.25,-1.23,0)]:
 insert(k,x,y,z)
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
l.data.energy=106;l.data.size=3;l.data.color=(.79,.86,1)
s.camera.data.type='PERSP';s.camera.data.lens=44
s.camera.location=(.98,-6.84,1.48)
s.camera.rotation_euler=(Vector((-.04,-.18,1.21))-s.camera.location).to_track_quat('-Z','Y').to_euler()
s.render.resolution_x=960;s.render.resolution_y=555;s.cycles.samples=12
s.render.filepath=str(P/'dressing-suite.png')
bpy.ops.render.render(write_still=True)
