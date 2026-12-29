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
 metal=k in ('gold','chrome','mirror','ink')
 bs.inputs['Metallic'].default_value=.94 if metal else 0
 bs.inputs['Roughness'].default_value={'mirror':.085,'burl':.31,'wine':.54,'china':.21,'chrome':.16,'gold':.29,'ink':.38,'water':.13,'clay':.33,'nut':.41,'oak':.49}.get(k,.81)
 if k=='glass':
  bs.inputs['Alpha'].default_value=.16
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
 N=8 if hi else 6
 rows=[]
 for i in range(N+1):
  a=(i/N-.5)*3.11;t=cos(a)**soft
  rows.append((w*t,d*t,z+h*.5*sp(sin(a),soft)))
 return loft(k,x,y,rows,p,20 if w<32 else 28,False,rot,z)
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
def legs(w,d,h,k='nut',s=3,x=0,y=0):
 for i in [-1,1]:
  for j in [-1,1]:
   a=x+i*(w/2+s);b=y+j*(d/2+s)
   rod(k,(a,b,0),(x+i*w/2,y+j*d/2,h),1.6,2.7)
   rod('gold',(a,b,0),(a-i*s*2/h,b-j*s*2/h,2),1.68)
palette.update(led='ffe8c5',paper='ffebc1',plum='672c37',sage='79867b',bone='e6d9c5',blue='254659',bronze='745439',ash='bca581')
items=[];spec={}
def ball(x,y,z,r,k='paper'):
 pad(k,x,y,z,2*r,2*r,2*r,1,soft=1)
def rim(k,x,y,z,r,t=1,h=1,n=36):
 loft(k,x,y,[(2*a,2*a,b) for a,b in [(r,z),(r,z+h),(r-t,z+h),(r-t,z)]],1,n,True)
def arch_band(k,x,y,z,r,w,h,d):
 n=32 if hi else 16
 vs=[];fs=[]
 for j in range(n+3):
  a=pi*max(0,min(n,j-1))/n
  for v,t in [(0,0),(w,0),(w,d),(0,d)]:
   vs.append((x+(r-v)*cos(a),y+t,z+((r-v)*sin(a) if j not in (0,n+2) else -h)))
  if j:
   for q in range(4):
    a=4*j-4+q;b=4*j-4+(q+1)%4;fs.append((a,b,b+4,a+4))
 fs.extend([(3,2,1,0),tuple(range(len(vs)-4,len(vs)))])
 mesh(k,vs,[tuple(reversed(f)) for f in fs],False)
def carcass(w,d,h,k='nut',back='edge'):
 box(back,0,d/2-1,h/2,w-6,2,h-6)
 for i in [-1,1]:box(k,i*(w/2-1.5),0,h/2,3,d,h-6)
 for z in [1.5,h-1.5]:box(k,0,0,z,w,d,3)
def led_shelf(x,z,w,d,k='nut'):
 box(k,x,0,z,w,d,3)
 box('led',x,-d/2+2,z-2,w-2,1.8,1,.2)
def door(x,y,z,w,h,k='nut',side=1,raised=True):
 box(k,x,y,z,w,3,h,.5)
 if raised:
  for i in [-1,1]:
   box(k,x+i*(w/2-4),y-2,z,2,1.2,h-6)
   box(k,x,y-2,z+i*(h/2-4),w-6,1.2,2)
 u=x+side*(w/2-8)
 rod('gold',(u,y-4,z-7),(u,y-4,z+7),.8)
 for v in [-7,7]:rod('gold',(u,y-4,z+v),(u,y-1,z+v),.68)
def books(x,y,z,n):
 for i in range(n):
  h=20+((i*7)%11)
  box(['plum','fern','flax','blue','coal','nut'][i%6],x+4*i,y,z+h/2,3.94,19,h,0)
  if i%2:box('gold',x+4*i,y-9.6,z+h-5,3.6,.3,.7,0)
def vessel(x,y,z,k='stone'):
 turn(k,x,y,[(6,z),(9,z+3),(10,z+10),(9,z+14),(4,z+19),(4,z+24),(3,z+24),(3,z+18)],24)
palette.update(glass='9cd5d3',jade='20544d',wine='6b3035',blush='bd8475',porcelain='e1e4dc',cedar='ddb480',sand='cdbfa3')
palette.update(cocoa='633e35',lichen='929443',denim='415d74',rose='c68174',saffron='c68a36',burl='985334',chalk='e1daca',black='171819',lime='d4dc87',pool='316c60',red='a82824')
def piece(key,name,style,dims,color,mode,use,gap=0,shape='box',cat=None,z=0):
 def add(fn):
  group=['Objects','Dining','Desk'][len(items)//4]
  items.append((key,name,'Decor',shape,fn,dims))
  spec[key]=dict(style=style,group=group,color='#'+palette[color],mode=mode,use=use,gap=gap,z=z)
  return fn
 return add
def barrel(k,x,y,z,r,h,wall,spread=112,lean=5):
 N=44 if hi else 24
 vs=[];fs=[]
 for j in range(N+1):
  a=radians(spread*(j*2/N-1))
  for u,v in [(0,0),(wall,0),(wall,h-2),(wall-2,h),(2,h),(0,h-2)]:
   t=r+u+lean*v/h
   vs.append((x+t*sin(a),y+t*cos(a),z+v))
  if j:
   for q in range(6):
    i=(j-1)*6+q;t=(j-1)*6+(q+1)%6;fs.append((i,t,t+6,i+6))
 fs.extend([(5,4,3,2,1,0),tuple(range(N*6,N*6+6))])
 mesh(k,vs,fs)
def rail(k,x,y,z,r,spread,t):
 n=32 if hi else 20
 path(k,[(x+r*sin(a),y+r*cos(a),z) for a in [radians(spread*(j*2/n-1)) for j in range(n+1)]],t)
def cushion(x,y,z,k,a=0,w=40):
 pad(k,x,y,z,w,15,w,.52,(-14,0,a),.68)
def frame(x,y,z,w,h,k='gold',d=1.5):
 for i in [-1,1]:
  box(k,x+i*(w-d)/2,y,z,d,d,h,.1)
  box(k,x,y,z+i*(h-d)/2,w-d,d,d,.1)
def foot(k,x,y,z,h,r):
 turn(k,x,y,[(r,z),(r,z+2),(r*.56,z+4),(r*.29,z+h*.66),(r*.38,z+h-3),(r*.86,z+h)],24)
def stripe(k,x,y,z,w,d):
 box(k,x,y,z,w,d,.18,.06)
palette.update(mint='8faaa1',apricot='db9068',indigo='233952',frost='c0d8dd',shell='f2cfbf',peach='de7764',haze='9aa9bb',linen='efe6d3',evergreen='2a5046')
def front(k,x,y,z,r,d=1,n=24):
 rod(k,(x,y+d/2,z),(x,y-d/2,z),r,n=n)
def axle(k,x,y,z,r,d=1,n=24):
 rod(k,(x-d/2,y,z),(x+d/2,y,z),r,n=n)
def slats(x,y,z,w,d,n,k='oak',h=3):
 for i in range(n):box(k,x,y+d*((i+.5)/n-.5),z,w,d/n-.65,h,.28)
def pull(x,y,z,w=13,k='gold'):
 rod(k,(x-w/2,y-3,z),(x+w/2,y-3,z),.7)
 for i in [-1,1]:rod(k,(x+i*w*.42,y,z),(x+i*w*.42,y-3,z),.56)
def towel(x,y,z,k):
 for i in range(2):pad(k,x,y,z+3.1+i*6,32,25,6.3,.24)
def pot(x,y,z,k='china'):
 turn(k,x,y,[(6,z),(7,z+1),(9,z+13),(9,z+14),(8,z+14),(7,z+11)],18)
 disc('edge',x,y,z+12,15,15,1,n=14)
 for i in range(5):
  a=tau*i/5
  pad('fern' if i%2 else 'evergreen',x+5*cos(a),y+5*sin(a),z+20,7,3,23,1,(0,34,i*72),.87)
def prop(key,name,style,dims,color,face):
 return piece(key,name,style,dims,color,'surface',face)
def loop(k,x,y,z,rx,rz,r,angle=0):
 n=48 if hi else 32;m=12 if hi else 8
 vs=[];fs=[]
 for i in range(n):
  a=tau*i/n
  for j in range(m):
   b=tau*j/m;u=(rx+r*cos(b))*cos(a);v=r*sin(b)
   vs.append((x+u*cos(angle)-v*sin(angle),y+u*sin(angle)+v*cos(angle),z+(rz+r*cos(b))*sin(a)))
   p=i*m+j;q=i*m+(j+1)%m
   fs.append((p,q,(q+m)%(m*n),(p+m)%(m*n)))
 mesh(k,vs,fs)
@prop('quince_sprig','Quince branch vase','Japandi',(44,28,58),'jade','wide branch display')
def quince():
 turn('jade',0,0,[(5,0),(6,1),(9,9),(8,15),(3,20),(3,24),(2.3,24),(2.3,18)])
 for j,(x,y,z) in enumerate([(-17,-6,42),(7,4,56),(20,1,39),(-7,10,49),(9,-9,45)]):
  a=(0,0,20);q=(x*.27,y*.27,30);b=(x,y,z)
  path('nut',[a,q,b],.31)
  for i in range(5):
   t=.26+.175*i;u=q[0]*(1-t)+x*t;v=q[1]*(1-t)+y*t;w=30*(1-t)+z*t
   d=(-1)**i
   rod('nut',(u,v,w),(u+3*d,v,w+2),.15,n=6)
   pad('fern' if i%2 else 'evergreen',u+3*d,v,w+2,2.4,.58,6,.86,(14,55*d,j*12))
   if i in (2,4):pad('apricot',u+2*d,v-1,w+1,2.8,2.9,3,1,soft=1)
@prop('void_vase','Ring neck ceramic','Sculptural',(22,9,26),'stone','opening on display')
def vase():
 loop('stone',0,0,11,7.2,8,4)
 disc('stone',0,0,1.3,12,8,2.6,.6)
 turn('stone',1,0,[(4,21),(3,22),(3,26),(2.3,26),(2.1,22)])
@prop('reading_stack','Clothbound art books','Collected',(35,26,10),'denim','spines face aisle')
def stack():
 for i,(w,d,k,a) in enumerate([(33,24,'denim',0),(30,22,'rust',-.09),(27,21,'flax',.13)]):
  z=1.6+i*3.2
  def part(material,x,y,h,s,t,u):
   box(material,x*cos(a)-y*sin(a),x*sin(a)+y*cos(a),z+h,s,t,u,.09,(0,0,degrees(a)))
  for j in [-1,1]:part(k,0,0,1.4*j,w,d,.38)
  part('linen',0,0,0,w-1,d-1,2.55)
  part(k,0,-d/2,0,w,.7,3.15)
  for j in [-1,1]:part('gold',j*(w/2-3),-d/2-.36,0,.4,.15,3)
  part('gold',0,-d/2-.36,0,11,.15,.4)
@prop('brass_loops','Interlocked brass study','Gallery',(27,19,30),'gold','sculpture face')
def rings():
 box('coal',0,0,2,20,16,4,.55)
 rod('gold',(0,0,4),(0,0,6),1)
 loop('gold',0,0,16,12,10,1.25)
 loop('gold',3,0,18,8,11,1.4,1.27)
 rod('gold',(3,0,4),(3,0,7),1)
@prop('lemon_compote','Lemon compote','Mediterranean',(32,32,21),'saffron','radial centrepiece')
def citrus():
 turn('china',0,0,[(7,0),(7,1),(3,3),(2,7),(9,9),(14,12),(16,15),(15,15),(13,13),(6,10),(.1,10)])
 for i in range(7):
  a=tau*i/7
  pad('saffron' if i%3 else 'lime',9*cos(a),9*sin(a),15,8,6,6,.96,(0,14,degrees(a)),.89)
 pad('lime',1,0,17,9,7,7,.98,(0,18,60),.91)
@prop('tea_pair','Stoneware tea service','Japanese',(43,27,17),'teal','cups face guests')
def service():
 disc('nut',0,0,1,43,27,2,.41)
 turn('teal',-8,3,[(5,2),(7,4),(7,10),(5,13),(4,14)])
 disc('gold',-8,3,14,9,9,1)
 ball(-8,3,15.4,1.5,'edge')
 loop('edge',-15,3,9,4.2,4.8,.72)
 rod('teal',(-3,3,7),(3,3,13),2.6,1.4)
 for y in [-6,6]:
  disc('edge',12,y,2.4,11,11,.8)
  turn('china',12,y,[(2,2.8),(3,3.4),(4.4,8),(3.8,8),(3,5)])
  disc('nut',12,y,7.4,7.4,7.4,.18)
@prop('opal_setting','Linen place setting','Fine dining',(49,37,18),'flax','diner at front')
def setting():
 box('flax',0,0,.24,48,36,.48,.22)
 for z,r,k in [(.5,13,'china'),(2,9,'porcelain')]:
  turn(k,0,-1,[(r*.62,z),(r,z+1.6),(r,z+2),(r*.58,z+.56),(.1,z+.56)])
 box('fern',0,-1,3.5,7,15,2,.7,(0,0,12))
 for j in [-1,1]:
  rod('gold',(j*16,-12,1),(j*16,3,1),.6)
 box('gold',16,6,1,2,9,.5)
 for x in [-17,-16.3,-15.6,-14.9]:rod('gold',(x,3,1),(x,8,1),.22,n=6)
 box('gold',-16,3,1,2.7,1,.6)
 disc('chrome',18,12,.8,7,7,.6)
 rod('chrome',(18,12,.9),(18,12,10),.28)
 turn('glass',18,12,[(.5,9),(3.8,11),(3,18),(2.8,18),(3.5,11),(.3,10)])
@prop('taper_pair','Two taper tray','Modern classic',(28,14,37),'gold','low candle on right')
def tapers():
 disc('stone',0,0,1,28,14,2,.81)
 for j,h in [(-7,18),(7,10)]:
  turn('gold',j,0,[(5,2),(5,3),(1,5),(.74,h),(3,h+1),(2,h+2),(2,h+4)])
  disc('cream',j,0,h+10,2.8,2.8,15)
  rod('coal',(j,0,h+17),(j,0,h+18.3),.15)
@prop('brass_frames','Pair of landscape frames','Gallery',(33,11,23),'gold','pictures facing viewer')
def frames():
 for x,w,h,k in [(-8,15,22,'teal'),(8,14,17,'rust')]:
  frame(x,-2,h/2,w,h,'gold',.8)
  box('linen',x,-2,h/2,w-1,.4,h-1)
  front('saffron',x-1,-2.36,h*.67,3,.18)
  box(k,x,-2.48,h*.29,w-4,.3,h*.37)
  rod('nut',(x,-2,h*.67),(x,6,0),.55)
@prop('cork_caddy','Pencil and notebook caddy','Atelier',(33,24,21),'oak','stationery at front')
def caddy():
 box('oak',0,0,1,33,24,2,1)
 box('denim',-5,0,3.4,15,20,2.8,.5)
 box('gold',-9,0,4.9,.45,20,.23)
 turn('clay',9,4,[(4,2),(4.4,13),(3.8,13),(3.5,4)])
 for i,k in enumerate(['gold','fern','coal','rust','teal','oak']):
  a=i*1.05;x=9+3*cos(a);y=4+3*sin(a)
  rod(k,(9,4,4),(x,y,19+i%3),.48,n=8)
  rod('oak',(x,y,19+i%3),(x,y,20+i%3),.48,.06,n=8)
@prop('open_notebook_pc','Open aluminium laptop','Minimal',(33,27,22),'chrome','screen and keyboard')
def laptop():
 box('chrome',0,-1,.7,33,22,1.4,.6)
 box('ink',0,2,1.45,30,11,.24,.1)
 for x in range(-13,14,2):box('chrome',x,2,1.59,.12,11,.08,0)
 for y in [-2,0,2,4,6]:box('chrome',0,y,1.59,30,.12,.08,0)
 box('mirror',0,-8,1.48,11,6,.14)
 for k,y,w,h in [('chrome',12.6,33,21),('black',12.13,32.4,20.4),('indigo',11.84,31.2,19)]:
  box(k,0,y,11,w,.64,h,.24,(-14,0,0))
@prop('amber_reeds','Amber reed diffuser','Spa',(16,13,28),'nut','label toward room')
def reeds():
 turn('edge',0,0,[(4,0),(5,1),(5,9),(2,11),(2,12)])
 disc('gold',0,0,12,5,5,2)
 box('cream',0,-5,5,5,.3,5)
 for i in range(8):
  a=tau*i/8
  rod('oak',(0,0,11),(7*cos(a),6*sin(a),26+i%3),.17,n=6)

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
  if hi:
   uv=me.uv_layers.new();k=o.active_material.name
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
 bpy.ops.export_scene.gltf(filepath=str(f),export_format='GLB',export_animations=False,export_meshopt_compression_enable=True,export_meshopt_extension='EXT_meshopt_compression',export_image_format='WEBP',export_image_quality=83,export_texcoords=hi,export_tangents=False)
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
 model={'source':{'name':'Original procedural Blender geometry and surfaces','file':'source/'+key+'.blend','license':None}}
 for tier in ['ui1','render1']:
  hi=tier=='render1'
  if '--' in sys.argv and key not in sys.argv[sys.argv.index('--')+1:]:
   prev=json.loads((P/'catalog.json').read_text())
   r=next(e['model'][tier] for e in prev['entries']+prev['overrides'] if e['type']==key)
  else:r=make(key,fn,dims)
  rows.append(dict(type=key,width=dims[0],depth=dims[1],height=dims[2],**r))
  model[tier]=r
 entry=dict(type=key,name=name,width=dims[0],depth=dims[1],height=dims[2],category=cat,shape=shape,model=model,thumbnail='thumbs/'+key+'.png')
 meta=spec[key]
 entry.update(color=meta['color'],style=meta['style'],group=meta['group'],rule=meta)
 if meta['mode']=='wall':entry.update(placement='wall',mountY=meta['z'])
 if meta['mode']=='surface':entry.update(placement='surface')
 catalog['entries'].append(entry)
(P/'catalog.json').write_text(json.dumps(catalog,indent=2))
with (P/'measurements.csv').open('w',newline='') as f:
 w=csv.DictWriter(f,fieldnames=rows[0]);w.writeheader();w.writerows(rows)
