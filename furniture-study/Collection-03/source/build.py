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
 bs.inputs['Roughness'].default_value={'mirror':.085,'china':.21,'chrome':.16,'gold':.29,'ink':.38,'water':.13,'clay':.33,'nut':.41,'oak':.49}.get(k,.81)
 if k=='glass':
  bs.inputs['Alpha'].default_value=.16
  bs.inputs['Roughness'].default_value=.14
  m.surface_render_method='BLENDED'
 if k in ('led','paper'):
  bs.inputs['Emission Color'].default_value=(1,.61,.27,1)
  bs.inputs['Emission Strength'].default_value=5 if k=='led' else 1.65
 if hi and k in ('nut','oak','cream','fern','flax','rust','teal','stone'):
  n=256; y,x=np.mgrid[0:n,0:n]*tau/n
  noise=np.random.default_rng(42).normal(size=x.shape)
  if k in ('nut','oak'):
   z=y*34+2*sin(0)+np.sin(x*2+y*3)*1.6+np.sin(4*x-7*y)*.68
   f=.07*np.sin(z)+.055*np.sin(z*3)+.09*np.sin(y*7+np.sin(x))+.04*noise
  elif k=='stone':f=.04*noise+.05*np.sin(9*y+np.sin(x*4+y*4)+x*3)
  else:f=.075*(np.cos(x*83)+np.cos(y*91))+.07*noise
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
 N=12 if hi else 6
 rows=[]
 for i in range(N+1):
  a=(i/N-.5)*3.11;t=cos(a)**soft
  rows.append((w*t,d*t,z+h*.5*sp(sin(a),soft)))
 return loft(k,x,y,rows,p,32,False,rot,z)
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
def piece(key,name,style,dims,color,mode,use,gap=0,z=0,shape='box'):
 def add(fn):
  group='Bathroom' if len(items)<12 else 'Bedroom'
  items.append((key,name,group,shape,fn,dims))
  spec[key]=dict(style=style,group=group,color='#'+palette[color],mode=mode,use=use,gap=gap,z=z)
  return fn
 return add
def faucet(x,y,z,k='gold',h=19):
 rod(k,(x,y,z),(x,y,z+h),1.6,n=20)
 rod(k,(x,y,z+h),(x,y-15,z+h),1.55,n=20)
 rod(k,(x,y-15,z+h),(x,y-15,z+h-3),1.5)
 disc(k,x,y,z+1,6,6,2)
 box(k,x,y-2,z+h+2.8,1.8,9,1.2)
def dish(x,y,z,w=44,k='china'):
 loft(k,x,y,[(w*.62,23,z),(w*.76,27,z+2),(w,36,z+12),(w,36,z+14),(w-3,33,z+14),(w*.75,24,z+4),(w*.55,18,z+2)],.84)
 disc('gold',x,y,z+2.45,5,5,.9)
def folded(x,y,z,k):
 pad(k,x,y,z,34,25,7,.2)
 box('flax',x,-12.1+y,z,29,1,1,.25)
@piece('cedar_soak','Deep cedar soaking bath','Japanese',(126,126,74),'oak','prefer-wall','integrated step faces aisle',85,shape='bathtub')
def cedar():
 loft('oak',0,17,[(120,87,0),(124,91,5),(126,92,72),(125,91,74),(114,80,74),(113,79,71),(111,77,9),(107,73,7)],.32,40)
 for z in [12,61]:loft('bronze',0,17,[(126,93,z),(126,93,z+3),(124,91,z+3),(124,91,z)],.32,40,True)
 for x in [-23,23]:box('nut',x,-45,10,5,34,20)
 for y in [-57,-46,-35]:box('oak',0,y,22,56,10.5,4,1)
 for x in [-10,0,10]:box('cedar',x+28,17,76,9,94,4)
@piece('copper_slipper','Rolled copper slipper bath','Victorian',(179,78,79),'clay','free','entry along long side, raised end left',85,shape='bathtub')
def slipper():
 for x in [-54,54]:
  for y in [-20,20]:
   rod('gold',(x,y,1),(x*.95,y*.9,22),4,7)
   ball(x,y,4,5,'gold')
 for k,rows in [('clay',[(126,49,15),(136,55,18),(157,67,35),(173,73,56)]),('china',[(173,73,56),(179,78,58),(178,77,60),(166,66,60),(162,62,54),(140,51,29),(123,42,21),(100,32,20)])]:
  ob=loft(k,0,0,rows,.78,48)

  import bmesh
  bm=bmesh.new();bm.from_mesh(ob.data);bm.faces.ensure_lookup_table()
  bm.faces.remove(bm.faces[-1 if k=='clay' else -2])
  bm.to_mesh(ob.data);bm.free()
  for v in ob.data.vertices:v.co.z+=max(0,-v.co.x)**2*.26*max(0,(v.co.z-.2)/.4)
 disc('gold',36,0,20.5,6,6,1)
@piece('rain_walkin','Low-curb rain shower','Contemporary',(160,91,225),'stone','wall','enter from front right',90,shape='shower')
def walkin():
 box('stone',0,0,2,160,91,4,1)
 box('stone',0,43,113,160,4,224)
 for x in [-40,40]:box('gold',x,40.8,114,.6,.5,222)
 box('glass',-32,-43,105,95,1.2,202,.12)
 for x in [-79,15]:box('ink',x,-43,105,1.6,2,202)
 for z in [5,206]:box('ink',-32,-43,z,96,2,2)
 rod('ink',(14,-43,205),(14,42,205),1)
 rod('gold',(-36,37,93),(-36,37,213),1.4)
 rod('gold',(-36,37,213),(-36,-3,213),1.4)
 disc('gold',-36,-3,211,32,32,3)
 disc('ink',-36,-3,209,29,29,1)
 for z in [95,109]:rod('gold',(-36,41,z),(-36,32,z),4)
 box('ink',-32,29,4.2,75,4,.4)
 box('nut',52,24,46,51,32,5)
 box('nut',70,24,24,5,32,41)
@piece('twin_trough','Twin stone washstand','Hotel contemporary',(184,57,102),'nut','wall','two users at the basin fronts',110,shape='vanity')
def twin():
 box('edge',0,3,11,166,43,22)
 box('led',0,-19,18,162,2,1)
 box('nut',0,0,46,180,51,52,2)
 for x in [-45,45]:
  for z in [33,59]:
   box('nut',x,-26,z,88,3,24,1)
   box('gold',x,-28,z+8,56,1,1.3)
 box('stone',0,0,75,184,57,6,1.5)
 for x in [-46,46]:dish(x,-4,78,57);faucet(x,20,78,h=21)
@piece('suite_mirror','Paired illuminated mirrors','Hotel contemporary',(178,8,90),'gold','wall','align with twin washstand',0,112,'mirror')
def mirrors():
 for x in [-46,46]:
  for k,w,h,y in [('gold',86,90,2),('paper',83,87,0),('mirror',79,83,-1.6)]:
   loft(k,x,y,[(w,h,45-1.1),(w,h,45+1.1)],.5,40,False,(90,0,0),45)
@piece('onyx_column','Fluted monolith basin','Art Deco',(54,51,107),'jade','wall','faucet and supply at rear',80,shape='sink')
def column():
 disc('gold',0,0,3,42,42,6)
 turn('jade',0,0,[(18,6),(17,63),(21,72)])
 for i in range(24):
  a=tau*i/24
  rod('jade',(17*cos(a),17*sin(a),6),(17*cos(a),17*sin(a),71),1.6,n=8)
 disc('gold',0,0,72,43,43,2)
 dish(0,-4,73,54,'stone');faucet(0,20,72,h=32)
 box('gold',0,17,71,6,12,4)
@piece('smart_bidette','Tankless bidet toilet','Japanese modern',(41,69,49),'china','wall','lid hinge and power at rear',85,shape='toilet')
def bidet():
 loft('china',0,0,[(28,56,0,5),(33,60,3,4),(33,61,17,3),(40,68,35),(41,69,39),(39,68,41)],.66)
 disc('ink',0,0,41,40,67,1,.62)
 disc('china',0,-5,43,40,57,3,.75)
 disc('china',0,-5,45.5,41,58,2,.75)
 box('china',0,27,45,34,13,8,2)
 box('paper',0,20,47,19,.7,.7)
 rod('chrome',(16,25,44),(18,25,44),2.8)
@piece('brass_warmer','Heated towel rail','Traditional',(63,20,117),'gold','wall','towel hangs into room',35,43,'radiator')
def warmer():
 for x in [-29,29]:
  rod('gold',(x,0,0),(x,0,117),1.9)
  for z in [8,109]:rod('gold',(x,0,z),(x,10,z),1.5);rod('gold',(x,9,z),(x,11,z),3)
 for z in [6,14,22,30,45,53,61,69,84,92,100,108]:rod('gold',(-29,0,z),(29,0,z),1.2)
 for x,k,z in [(-12,'cream',75),(13,'fern',82)]:
  box(k,x,-4,z,22,4,(110-z)*2,1.6)
  box('flax',x,-6,2*z-104,21,.5,2)
  box(k,x,0,109,22,9,4,1.8)
@piece('spa_linen','Spa linen tower','Scandinavian',(62,43,198),'oak','wall','pulls and open towels toward room',85)
def linen():
 carcass(62,41,198,'oak','nut')
 door(0,-19,40,54,72,'oak')
 for z in [79,118,157,194]:led_shelf(0,z,56,39,'oak')
 for z in [85,92,99,124,131,137]:folded(0,-4,z,'cream' if z%2 else 'flax')
 vessel(0,0,158.5,'china')
@piece('hammam_bench','Arched hammam bench','Mediterranean',(114,43,68),'stone','prefer-wall','seat opens toward bathing area',65,shape='ottoman')
def hammam():
 for x in [-28,28]:arch_band('stone',x,-19,13,28,8,13,38)
 box('stone',0,0,43,114,43,7,2)
 for j in range(3):folded(-27,0,50+7*j,'teal' if j==1 else 'cream')
@piece('bath_butler','Bathside towel stand','Italian modern',(51,37,86),'gold','free','tiered arms toward bath',35)
def butler():
 disc('stone',0,0,3,48,37,6,.58)
 for j in range(2):
  y=j*19-9;z=62+j*23
  for x in [-22,22]:rod('gold',(x,y,6),(x,y,z),1.3)
  rod('gold',(-23,y,z),(23,y,z),1.4)
 box('flax',-3,-9,45,30,7,39,2)
 box('cream',3,10,63,32,7,47,2)
@piece('tile_niche','Glazed tile bath niche','Moroccan inspired',(84,18,75),'teal','wall','open shelves toward bath',0,106,'shelf')
def niche():
 box('edge',0,8,37,82,2,73)
 for i in range(10):
  for j in range(8):box(['jade','teal','fern','teal'][(i*3+j*j+i*j)%4],i*8-36,6,7+j*8,7.85,1.6,7.85,.35)
 for x in [-41,41]:box('stone',x,0,37,3,18,74)
 for z in [2,37,73]:led_shelf(0,z,80,18,'stone')
 for x in [-26,-15,17,27]:
  z=3.5 if x<0 else 38.5
  turn('clay' if x in [-26,17] else 'cream',x,-1,[(4,z),(4,z+14),(2,z+16),(2,z+18)],16)
  disc('gold',x,-1,z+19,4,4,2,n=16)




def linen_set(w,z,k='flax',top='cream'):
 pad('cream',0,-4,z+10,w,201,23,.18)
 pad(top,0,-29,z+23,w+5,156,15,.2)
 pad(k,0,-72,z+29,w+6,53,8,.21)
 for i in [-1,1]:
  pad(top,i*w*.247,65,z+35,w*.477,61,23,.45,(13,0,i*3))
  pad(k,i*w*.21,43,z+39,w*.39,37,17,.47,(17,0,-i*4))
 for y in [-88,-84,-56]:box(top,0,y,z+32.88,w-7,1.3,.55,.25)
@piece('cocoon_wing','Winged upholstered king','Contemporary',(215,232,114),'teal','prefer-wall','foot faces room, wings enclose pillows',85,shape='bed')
def cocoon():
 box('edge',0,0,9,175,194,18,3)
 pad('teal',0,0,26,202,223,31,.18)
 pad('teal',0,108,61,212,105,24,.23,(90,0,0))
 for i in [-1,1]:
  pad('teal',i*99,79,63,53,98,17,.33,(90,0,90))
 linen_set(181,36,'fern','teal')
 pad('flax',0,21,73,75,24,17,.5,(12,0,0))
@piece('bronze_canopy','Bronze canopy queen','Modern classic',(178,222,215),'nut','prefer-wall','open foot rail toward room',80,shape='bed')
def canopy():
 for i in [-1,1]:
  for j in [-1,1]:
   x=i*86;y=j*108
   box('nut',x,y,107,5,5,214)
   box('gold',x,y,7,5.3,5.3,14)
   box('gold',x,y,209,5.3,5.3,12)
  box('nut',0,i*108,212,169,4,4)
  box('nut',i*86,0,212,4,213,4)
 box('nut',0,0,28,173,217,18,2)
 box('nut',0,106,69,171,5,84)
 for i in [-1,1]:pad('flax',i*41,101,76,80,65,10,.21,(90,0,0))
 linen_set(158,35,'rust')
@piece('tatami_island','Tatami sleep platform','Japanese',(254,228,82),'oak','prefer-wall','open foot, integral side ledges',75,shape='bed')
def island():
 box('edge',0,0,7,216,190,14)
 box('oak',0,0,17,254,228,7,1)
 for i in [-1,1]:
  box('flax',i*45,0,21,89,208,3,.8)
  for j in [-1,1]:box('nut',i*45+j*43,0,22.5,2,208,.5)
 box('nut',0,108,50,254,6,64)
 for i in range(-12,13):box('oak',10*i,104,53,8,2,54)
 for x in [-111,111]:
  disc('nut',x,78,23,20,20,5)
  ball(x,78,35,10)
 linen_set(164,19,'fern','flax')
@piece('bedside_cantilever','Cantilever bedside shelf','Bauhaus',(49,39,57),'nut','free','open side slides over mattress edge',30,shape='table')
def ctable():
 for y in [-16,16]:
  path('ink',[(22,y,1.4),(-22,y,1.4),(-22,y,52),(22,y,52)],1.5)
 rod('ink',(-22,-17,2),(-22,17,2),1.6)
 box('nut',0,0,55,49,39,4,1.6)
 disc('gold',-11,6,57.5,14,14,1)
@piece('floating_bedbox','Suspended bedside drawer','Scandinavian',(58,37,31),'oak','wall','drawer opens toward room',55,31)
def bedbox():
 box('oak',0,0,11,58,35,21,2)
 box('cream',0,-17.5,11,55,2,17,1)
 rod('nut',(0,-20,11),(0,-18,11),2.3)
 for i in [-1,1]:box('oak',i*28,0,25,2,35,10)
 box('oak',0,16,25,56,2,10)
 box('led',0,-14,.4,50,2,.8)
@piece('deco_powder','Triptych dressing desk','Art Deco',(136,54,151),'wine','wall','chair under centre mirror',100)
def powder():
 for i in [-1,1]:
  x=i*52
  disc('gold',x,0,3,28,44,6,.46)
  disc('wine',x,0,37,29,44,65,.48)
  for z in [24,48]:disc('gold',x,0,z,29.3,44.3,1,.48)
  for z in [14,37,60]:rod('gold',(x,-24,z),(x,-21,z),1.6)
 disc('stone',0,0,72,136,54,6,.28,1.4)
 for i in [-1,0,1]:
  x=i*44;y=19-6*abs(i);w=30 if i else 56;h=66 if i else 76
  for k,o in [('gold',0),('mirror',1)]:
   loft(k,x,y-o*1.6,[(w-o*3,h-o*3,75+h/2-1),(w-o*3,h-o*3,75+h/2+1)],.44,36,False,(90,0,-i*19),75+h/2)
  rod('bronze',(x,y,74),(x,y,98),1.5)
@piece('linen_chiffonier','Bow-front chiffonier','French traditional',(73,49,137),'nut','prefer-wall','six drawers open toward aisle',85)
def chiffonier():
 legs(56,32,14,'nut',2)
 box('edge',0,1,73,68,41,119,1)
 for i in [-1,1]:box('nut',i*33,0,74,4,45,120)
 for i in range(6):
  z=24+i*19
  disc('nut',0,-17,z,64,16,18,.48,1)
  for x in [-18,18]:
   rod('gold',(x,-26,z),(x,-23,z),1)
   ball(x,-26,z,1.9,'gold')
 for z in [14,134]:disc('nut',0,0,z,73,49,5,.24,1)
@piece('campaign_trunk','Campaign blanket trunk','Heritage',(136,50,51),'clay','free','latches face away from bed',65)
def trunk():
 box('nut',0,0,21,134,48,41,2)
 box('edge',0,0,41,135,49,2)
 box('clay',0,0,46,136,50,9,2)
 for x in [-48,48]:
  for y in [-24,24]:box('edge',x,y,26,7,2,49)
  box('edge',x,0,50,7,49,2)
  box('gold',x,-25,40,5,2,9)
 for i in [-1,1]:
  for y in [-23,23]:
   for z in [4,46]:box('gold',i*64,y,z,8,5,7,.6)
 box('gold',0,-25,39,10,2,10)
 box('ink',0,-26,39,1.2,1,4)
@piece('luggage_sling','Folding suitcase stand','Boutique hotel',(72,45,56),'nut','free','long side toward aisle',70)
def luggage():
 for x in [-31,31]:
  for i in [-1,1]:
   rod('nut',(x+i*1.6,i*21,0),(x+i*1.6,-i*21,52),1.7)
   rod('gold',(x-3,0,26),(x+3,0,26),2.2)
 for i in [-1,1]:rod('nut',(-35,i*21,52),(35,i*21,52),2.1)
 for x in range(-24,25,12):box('clay',x,0,54,8,45,1.7,.6)
@piece('boudoir_shell','Scalloped slipper chair','Art Deco',(76,73,84),'rust','free','seat opens toward dressing area',65,shape='chair')
def slipper_seat():
 legs(46,45,26,'gold',5)
 disc('gold',0,0,26,68,64,5,.78)
 pad('rust',0,-3,36,74,68,21,.78)
 for i in range(-3,4):
  a=i*.39
  pad('rust',34*sin(a),30*cos(a),53-abs(i)*2,18,61-abs(i)*5,14,.64,(82,0,-degrees(a)))
@piece('cane_armoire','Cane inset armoire','Tropical modern',(124,62,212),'oak','wall','hinged doors face open floor',110)
def cane():
 carcass(124,59,212,'nut','edge')
 for x in [-29,29]:
  door(x,-28,118,57,179,'oak',1 if x<0 else -1)
  box('flax',x,-30,118,38,1.2,163)
  for j in range(12):box('oak',x+j*3-16.5,-31,118,.8,.6,162,.1)
  for j in range(19):box('cedar',x,-31.4,42+8.4*j,37,.5,1.2,.1)
 box('nut',0,-28,15,117,4,22)
 box('gold',0,-31,15,28,2,1.7)
@piece('boucle_end','Bolster end bench','Parisian',(148,48,62),'cream','free','centre at bed foot, long side out',65,shape='ottoman')
def endbench():
 for x in [-53,53]:
  disc('nut',x,0,15,15,42,30,.53)
  disc('gold',x,0,2,15.5,42.5,4,.53)
 box('nut',0,0,31,145,44,6,2)
 pad('cream',0,0,40,148,48,17,.31)
 for i in [-1,1]:
  rod('flax',(i*62,-22,54),(i*62,22,54),9,n=32)
  for y in [-22,22]:rod('cream',(i*62,y,54),(i*62,y*1.04,54),8.6,n=32)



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
     uv.data[j].uv=(co[u]*1.3,co[v]*2) if k in ['oak','nut','stone'] else (co[u]*5,co[v]*5)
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


