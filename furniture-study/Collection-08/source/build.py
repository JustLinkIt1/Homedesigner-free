"""HomeDesigner study. Run in factory background Blender only. Dimensions in cm."""
import sys,pathlib
sys.path.insert(0,str(pathlib.Path(__file__).parent))
from studio import *
from math import *
from mathutils import Euler
import hashlib,struct,csv,numpy as np
assert bpy.app.background
palette={'oak':'be8757','nut':'78452f','edge':'462a22','cream':'f2e7d0','flax':'cfb999','fern':'67765c','rust':'b35939','ink':'2b3130','gold':'bc9252','clay':'9b5039','china':'f4f4ef','chrome':'abb6ba','mirror':'b6c8cf','stone':'d6c6b0','water':'93b1ac','teal':'315552','coal':'292524','honey':'ce8e44'}
def mat(k):
 if k in bpy.data.materials:return bpy.data.materials[k]
 m=bpy.data.materials.new(k);m.use_nodes=True
 bs=m.node_tree.nodes.get('Principled BSDF')
 rgb=[(int(palette[k][i:i+2],16)/255)**2.2 for i in (0,2,4)]
 m.diffuse_color=(*rgb,1);bs.inputs['Base Color'].default_value=m.diffuse_color
 metal=k in ('gold','chrome','mirror','ink','pewter','copper')
 bs.inputs['Metallic'].default_value=.94 if metal else 0
 bs.inputs['Roughness'].default_value={'enamel':.19,'lacquer':.24,'butter':.36,'pewter':.35,'copper':.28,'olive':.28,'mirror':.085,'burl':.31,'wine':.54,'china':.21,'chrome':.16,'gold':.29,'ink':.38,'water':.13,'clay':.33,'nut':.41,'oak':.49}.get(k,.81)
 if k=='mirror':
  # Soft diagonal highlights keep the silver readable without an environment map.
  bs.inputs['Metallic'].default_value=.38
  v,u=np.mgrid[0:128,0:64]
  d=u/64-v/128*1.55
  bright=.58+.27*v/128+.17*np.exp(-((d+.55)/.18)**2)+.13*np.exp(-((d+.86)/.036)**2)
  pix=np.ones((128,64,4),dtype='f')
  pix[:,:,:3]=np.clip(bright[:,:,None]*[.83,.94,1.],0,1)
  img=bpy.data.images.new('Silver wash',width=64,height=128)
  img.pixels.foreach_set(pix.ravel());img.pack()
  tex=m.node_tree.nodes.new('ShaderNodeTexImage');tex.image=img
  m.node_tree.links.new(tex.outputs[0],bs.inputs['Base Color'])
 if k in ('glass','sheer'):
  bs.inputs['Alpha'].default_value=.42 if k=='sheer' else .19
  bs.inputs['Roughness'].default_value=.14
  m.surface_render_method='BLENDED'
 if k in ('led','paper'):
  bs.inputs['Emission Color'].default_value=(1,.61,.27,1)
  bs.inputs['Emission Strength'].default_value=5 if k=='led' else 1.65
 if hi and k in ('nut','oak','cream','fern','flax','rust','teal','stone','wine','blue','cocoa','lichen','denim','rose','burl'):
  n=256; y,x=np.mgrid[0:n,0:n]*tau/n
  noise=np.random.default_rng(42).normal(size=x.shape)
  if k in ('nut','oak'):
   z=y*29+np.sin(x+y*3)*2.6+np.sin(3*x-7*y)*.76+np.cos(8*x+y*11)*.19
   f=.12*np.sin(z)+.07*np.sin(z*3)+.15*np.sin(y*5+np.sin(x)+np.cos(x*2+3*y)*.52)+.065*noise
  elif k=='burl':
   u=x+np.sin(3*y+x)*.45;v=y+np.sin(x*3-y)*.57
   t=np.sin(5*u)+np.cos(v*3)+.3*np.sin(7*v+u)
   f=.16*np.sin(9*t)+.06*np.cos(31*t)+.085*noise+.15*np.sin(3*u+v)
  elif k=='stone':
   seam=2*x+y+1.5*np.sin(y*2+x)+.48*np.sin(7*x+6*y)+.19*np.sin(14*y+5*x)+.07*noise
   f=.07*noise+.08*np.sin(seam*3)-.36*np.exp(-25*np.sin(seam)**2)-.08*np.cos(x+4*y)

  else:f=.12*(np.cos(x*53)+np.cos(y*59))+.13*noise+.045*np.sin(y*7+np.sin(3*x))
  img=bpy.data.images.new(k+' surface',width=n,height=n)
  pix=np.ones((n,n,4),dtype='f');pix[:,:,:3]=np.clip((1+f[:,:,None])*rgb,0,1)**(1/2.2)
  img.pixels.foreach_set(pix.ravel());img.pack()
  tex=m.node_tree.nodes.new('ShaderNodeTexImage');tex.image=img
  m.node_tree.links.new(tex.outputs[0],bs.inputs['Base Color'])
 return m
def mesh(k,vs,fs,smooth=True):
 data=bpy.data.meshes.new(k);data.from_pydata([Vector(p)*.01 for p in vs],[],fs);data.update()
 ob=bpy.data.objects.new(k,data);bpy.context.collection.objects.link(ob);data.materials.append(mat(k))
 if smooth:data.polygons.foreach_set('use_smooth',[True]*len(fs))
 return ob
def box(k,x,y,z,w,d,h,r=.45,rot=(0,0,0)):
 q=Euler(tuple(radians(t) for t in rot)).to_matrix()
 o=mesh(k,[Vector((x,y,z))+q@Vector((i*w/2,j*d/2,l*h/2)) for l in (-1,1) for i,j in [(-1,-1),(1,-1),(1,1),(-1,1)]],[(3,2,1,0),(4,5,6,7)]+[(i,(i+1)%4,(i+1)%4+4,i+4) for i in range(4)],False)
 if r:
  m=o.modifiers.new('Roundover','BEVEL');m.width=min(r,w*.48,d*.48,h*.48)*.01;m.segments=(4 if hi else 2) if r>=1 else (2 if hi else 1);m.harden_normals=True
 return o
def sp(a,p):return copysign(abs(a)**p,a)
def loft(k,x,y,rows,p=1,n=32,closed=False,rot=(0,0,0),pivot=0):
 n=n*(2 if hi else 1);vs=[];fs=[]
 q=Euler(tuple(radians(t) for t in rot)).to_matrix()
 for w,d,z,*shift in rows:
  for i in range(n):
   a=tau*i/n;vs.append(Vector((x,y,pivot))+q@Vector((w*.5*sp(cos(a),p),d*.5*sp(sin(a),p)+(shift or [0])[0],z-pivot)))
 for j in range(len(rows) if closed else len(rows)-1):
  for i in range(n):
   a=j*n+i;b=j*n+(i+1)%n;fs.append((a,b,(b+n)%len(vs),(a+n)%len(vs)))
 if not closed:fs.extend([tuple(reversed(range(n))),tuple(range(len(vs)-n,len(vs)))])
 ob=mesh(k,vs,fs)
 if k=='mirror':
  for face in ob.data.polygons[-2:]:face.use_smooth=False
 return ob
def pad(k,x,y,z,w,d,h,p=.33,rot=(0,0,0),soft=.46):
 sparse=key in ('citrus_standard','coral_tulips','moss_islands','french_cloche')
 N=(6 if hi else 4) if sparse else (8 if hi else 6)
 rows=[]
 for i in range(N+1):
  a=(i/N-.5)*3.11;t=cos(a)**soft
  rows.append((w*t,d*t,z+h*.5*sp(sin(a),soft)))
 return loft(k,x,y,rows,p,(14 if hi else 12) if sparse else (20 if w<32 else 28),False,rot,z)
def disc(k,x,y,z,w,d,h,p=1,r=.6,n=32):
 r=min(r,h*.43,w*.2,d*.2)
 return loft(k,x,y,[(w-2*r,d-2*r,z-h/2),(w,d,z-h/2+r),(w,d,z+h/2-r),(w-2*r,d-2*r,z+h/2)],p,n)
def turn(k,x,y,rows,n=32):return loft(k,x,y,[(2*r,2*r,z) for r,z in rows],1,n)
def rod(k,a,b,r,t=None,n=12):
 t=t or r;v=Vector(b)-Vector(a);q=v.to_track_quat('Z','Y')
 vs=[Vector(c)+q@Vector((radius*cos(i*tau/n),radius*sin(i*tau/n),0)) for c,radius in [(a,r),(b,t)] for i in range(n)]
 o=mesh(k,vs,[(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)]+[tuple(reversed(range(n))),tuple(range(n,n*2))])
 for f in o.data.polygons[-2:]:f.use_smooth=False
def path(k,pts,r):
 for a,b in zip(pts,pts[1:]):rod(k,a,b,r,n=10)
palette.update(led='ffe8c5',paper='ffebc1',plum='672c37',sage='79867b',bone='e6d9c5',blue='254659',bronze='745439',ash='bca581')
items=[];spec={}
def ball(x,y,z,r,k='paper'):
 pad(k,x,y,z,2*r,2*r,2*r,1,soft=1)
def rim(k,x,y,z,r,t=1,h=1,n=36):
 loft(k,x,y,[(2*a,2*a,b) for a,b in [(r,z),(r,z+h),(r-t,z+h),(r-t,z)]],1,n,True)
palette.update(glass='9cd5d3',jade='20544d',wine='6b3035',blush='bd8475',porcelain='e1e4dc',cedar='ddb480',sand='cdbfa3')
palette.update(cocoa='633e35',lichen='929443',denim='415d74',rose='c68174',saffron='c68a36',burl='985334',chalk='e1daca',black='171819',lime='d4dc87',pool='316c60',red='a82824')
def piece(key,name,style,dims,color,mode,use,gap=0,shape='box',cat=None,z=0):
 def add(fn):
  group=section
  items.append((key,name,cat or 'Decor',shape,fn,dims))
  spec[key]=dict(style=style,group=group,color='#'+palette[color],mode=mode,use=use,gap=gap,z=z)
  return fn
 return add
def frame(x,y,z,w,h,k='gold',d=1.5):
 for i in [-1,1]:
  box(k,x+i*(w-d)/2,y,z,d,d,h,.1)
  box(k,x,y,z+i*(h-d)/2,w-d,d,d,.1)
palette.update(mint='8faaa1',apricot='db9068',indigo='233952',frost='c0d8dd',shell='f2cfbf',peach='de7764',haze='9aa9bb',linen='efe6d3',evergreen='2a5046')
def front(k,x,y,z,r,d=1,n=24):
 rod(k,(x,y+d/2,z),(x,y-d/2,z),r,n=n)
def axle(k,x,y,z,r,d=1,n=24):
 rod(k,(x-d/2,y,z),(x+d/2,y,z),r,n=n)
def loop(k,x,y,z,rx,rz,r,angle=0):
 n=48 if hi else 24;m=9 if hi else 5
 vs=[];fs=[]
 for i in range(n):
  a=tau*i/n
  for j in range(m):
   b=tau*j/m;u=(rx+r*cos(b))*cos(a);v=r*sin(b)
   vs.append((x+u*cos(angle)-v*sin(angle),y+u*sin(angle)+v*cos(angle),z+(rz+r*cos(b))*sin(a)))
   p=i*m+j;q=i*m+(j+1)%m
   fs.append((p,q,(q+m)%(m*n),(p+m)%(m*n)))
 mesh(k,vs,fs)

palette.update(sheer='ece1cb',jadeleaf='285141',moss='617943',shoot='a2b660',forest='193f34',sandstone='dfc8a9',ochre='c4893b',ivory='f5eede',petal='d7999e',orchid='f6e8ed',lapis='284775',sloe='4c2431',tobacco='94532e')
def prop(key,name,style,dims,color,kind,rooms,face='display front',mode='surface',z=0,shape='box',gap=0,cat='Decor'):
 def wrap(fn):
  piece(key,name,style,dims,color,mode,face,cat=cat,gap=gap,z=z,shape=shape)(fn)
  spec[key].update(productType=kind,rooms=rooms.split())
  return fn
 return wrap
def fabric(k,vs,fs):
 ob=mesh(k,vs,fs)
 ob.active_material.use_backface_culling=False
 return ob

palette.update(enamel='91b6a5',pewter='a5a09c',copper='c67752',butter='edc464',lacquer='a13528',olive='536029',fig='593343',apricot='ee9577',loaf='c27b3a',biscuit='f8d092',sap='405739',night='172234',peony='d44d56',toffee='a4744b')
def flute(k,rows,count,amp=.6,slope=0):
 n=count*(6 if hi else 4);vs=[];fs=[]
 for z,r,*gain in rows:
  for i in range(n):
   a=tau*i/n;d=r+amp*(gain or [1])[0]*cos(a*count+slope*z)
   vs.append((d*cos(a),d*sin(a),z))
 for t in range(len(rows)-1):
  for i in range(n):
   a=t*n+i;b=t*n+(i+1)%n;fs.append((a,b,b+n,a+n))
 return fabric(k,vs,fs)
def pillar(k,x,y,z1,z2,r,n=16):rod(k,(x,y,z1),(x,y,z2),r,n=n)
for module,section in [('counter','Kitchen'),('glow','Lighting'),('green','Botanicals'),('walls','Walls'),('comfort','Comfort')]:
 src=P/'source'/(module+'.py')
 exec(compile(src.read_text(encoding='utf-8-sig'),str(src),'exec'))
import io_scene_gltf2.io.exp.meshopt as compression
compression.EXP_FILTER_BITS=18


def make(key,fn,dims):
 clear();fn()
 bpy.ops.object.select_all(action='SELECT')
 bpy.context.view_layer.objects.active=bpy.context.selected_objects[0]
 bpy.ops.object.convert(target='MESH')
 objs=list(bpy.context.selected_objects);a,b=bounds(objs)
 for o in objs:
  for v in o.data.vertices:
   for i in range(3):v.co[i]=((v.co[i]-a[i])/(b[i]-a[i])-(.5 if i<2 else 0))*dims[i]*.01
  me=o.data;me.update()
  k=o.active_material.name
  if k=='mirror':
   uv=me.uv_layers.new()
   low,high=bounds([o])
   for j,l in enumerate(me.loops):
    v=me.vertices[l.vertex_index].co-low
    uv.data[j].uv=(v.x/(high.x-low.x),v.z/(high.z-low.z))
  elif hi:
   uv=me.uv_layers.new()
   for f in me.polygons:
    axis=max(range(3),key=lambda j:abs(f.normal[j]))
    u,v=[j for j in range(3) if j!=axis]
    if o.dimensions[v]>o.dimensions[u]:u,v=v,u
    for j in f.loop_indices:
     co=me.vertices[me.loops[j].vertex_index].co
     uv.data[j].uv=(co[u]*1.3,co[v]*2) if k in ['oak','nut','stone','burl'] else (co[u]*3,co[v]*3)
 if hi:
  bpy.context.preferences.filepaths.save_version=0
  bpy.ops.wm.save_as_mainfile(filepath=str(P/'source'/(key+'.blend')),compress=True)
 bpy.ops.object.join();o=bpy.context.object;o.name=key;o.data.name=key
 f=P/tier/(key+'.glb')
 bpy.ops.export_scene.gltf(filepath=str(f),export_format='GLB',export_animations=False,export_meshopt_compression_enable=True,export_meshopt_extension='EXT_meshopt_compression',export_image_format='WEBP',export_image_quality=85 if hi else 68,export_texcoords=hi or key=='dome_mirror',export_tangents=False)
 raw=f.read_bytes();doc=json.loads(raw[20:20+struct.unpack_from('<I',raw,12)[0]])
 assert not any(k in doc for k in ('cameras','animations','skins'))
 assert 'EXT_meshopt_compression' in doc['extensionsUsed']
 clear();obs=read(f);lo,up=bounds(obs);size=up-lo
 tri=sum(len(o.data.polygons) for o in obs)
 print('PASS',key,tier,tri,len(raw),tuple(size),tuple(lo),flush=True)
 assert max(abs(size[i]*100-dims[i]) for i in range(3))<.1 and max(abs(lo.z),abs(lo.x+up.x),abs(lo.y+up.y))<.001
 assert tri<(60000 if hi else 15000) and len(raw)<(2500000 if hi else 500000)
 return dict(file=tier+'/'+f.name,bytes=len(raw),triangles=tri,materials=len(doc['materials']),textures=len(doc.get('images',[])),sha256=hashlib.sha256(raw).hexdigest())
rows=[];catalog={'status':'Local design review only. Unsupported provenance. No price tier assigned.','entries':[],'overrides':[]}
for index,(key,name,cat,shape,fn,dims) in enumerate(items):
 if '--' in sys.argv and key not in sys.argv[sys.argv.index('--')+1:]:continue
 model={'source':{'name':'Original procedural Blender geometry and surfaces','file':'source/'+key+'.blend','license':None}}
 for tier in ['ui1','render1']:
  hi=tier=='render1'
  r=make(key,fn,dims)
  rows.append(dict(type=key,width=dims[0],depth=dims[1],height=dims[2],**r))
  model[tier]=r
 entry=dict(type=key,name=name,width=dims[0],depth=dims[1],height=dims[2],category=cat,shape=shape,model=model,thumbnail='thumbs/'+key+'.png')
 meta=spec[key]
 entry.update(color=meta['color'],style=meta['style'],group=meta['group'],rule=meta)
 if meta['mode']=='wall':entry.update(placement='wall',mountY=meta['z'])
 if meta['mode']=='surface':entry.update(placement='surface')
 catalog['entries'].append(entry)
if '--' in sys.argv:
 dest=P/('partial-'+sys.argv[sys.argv.index('--')+1]+'.json')
 dest.write_text(json.dumps(catalog,indent=2))
 sys.exit(0)
(P/'catalog.json').write_text(json.dumps(catalog,indent=2))
with (P/'measurements.csv').open('w',newline='') as f:
 w=csv.DictWriter(f,fieldnames=rows[0]);w.writeheader();w.writerows(rows)
