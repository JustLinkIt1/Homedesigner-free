import bpy,math,sys,pathlib,json
from mathutils import Vector
P=pathlib.Path(__file__).resolve().parents[1]
W=P.parent/'work'
def clear():
 bpy.ops.wm.read_factory_settings(use_empty=True)
def read(f):
 bpy.ops.import_scene.gltf(filepath=str(f))
 return [o for o in bpy.context.selected_objects if o.type=='MESH']
def bounds(ob):
 pts=[o.matrix_world@v.co for o in ob for v in o.data.vertices]
 return [Vector(fn(p[i] for p in pts) for i in range(3)) for fn in (min,max)]
def studio(ob,night=False):
 a,b=bounds(ob); c=(a+b)/2; d=max(b-a)
 s=bpy.context.scene
 s.render.engine='CYCLES';s.cycles.samples=6;s.cycles.max_bounces=4;s.cycles.use_denoising=True
 s.render.resolution_percentage=100;s.render.image_settings.file_format='PNG'
 s.world=bpy.data.worlds.new('Studio');s.world.color=(.045,.04,.05) if night else (.52,.55,.62)
 bpy.ops.mesh.primitive_plane_add(size=d*100,location=(0,0,a.z-.0004))
 floor=bpy.context.object
 m=bpy.data.materials.new('Paper');m.diffuse_color=(.66,.61,.53,1);floor.data.materials.append(m)
 for x,y,z,p,size in [(-2,-2.5,3.8,380,3),(1.6,2,2.4,240,2)]:
  bpy.ops.object.light_add(type='AREA',location=c+Vector((x,y,z))*d)
  l=bpy.context.object;l.rotation_euler=(c-l.location).to_track_quat('-Z','Y').to_euler()
  l.data.energy=p*d*d*(.42 if night else 1);l.data.size=d*size
  if night:l.data.color=(1,.49,.21) if x<0 else (.23,.4,1)
 bpy.ops.object.camera_add();s.camera=bpy.context.object;s.camera.data.type='ORTHO'
 return s,floor
def shot(ob,path,ang=32,el=23,res=480,transparent=False,night=False,setup=None):
 s,f=setup or studio(ob,night);f.hide_render=transparent;s.render.film_transparent=transparent
 s.render.resolution_x=res;s.render.resolution_y=int(res*.83)
 a,b=bounds(ob);c=(a+b)/2
 t=math.radians(ang);v=Vector((math.sin(t),-math.cos(t),math.tan(math.radians(el)))).normalized()
 cam=s.camera;q=(-v).to_track_quat('-Z','Y');cam.rotation_euler=q.to_euler()
 pts=[q.inverted()@(o.matrix_world@vert.co-c) for o in ob for vert in o.data.vertices]
 lo,hi=[Vector(fn(p[i] for p in pts) for i in range(3)) for fn in (min,max)]
 cam.location=c+q@((lo+hi)/2)+v*max(b-a)*4
 cam.data.ortho_scale=max((hi-lo).x,(hi-lo).y/.83)*1.21
 s.render.filepath=str(path);bpy.ops.render.render(write_still=True)
if __name__=='__main__':
 print('OPTIONS',[x for x in bpy.ops.export_scene.gltf.get_rna_type().properties.keys() if 'meshopt' in x])
 for path in list((W/'old').glob('*.glb'))+[W/'live/public/models'/f'{i}.glb' for i in ('bed_double','chest_of_drawers')]:
  clear();ob=read(path);print('MODEL',path.name,bounds(ob),sum(len(o.data.polygons) for o in ob))
  shot(ob,P/'comparison'/(path.parent.name+'-'+path.stem+'.png'),res=360)
