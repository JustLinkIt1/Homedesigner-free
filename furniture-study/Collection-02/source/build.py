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
def design(key,name,style,group,dims,color,mode,use,gap=0,z=0,shape='box'):
 def add(fn):
  items.append((key,name,{'Lights':'Lighting','Walls':'Decor','Cabinetry':'Living'}[group],shape,fn,dims))
  spec[key]=dict(style=style,group=group,color='#'+palette[color],mode=mode,use=use,gap=gap,z=z)
  return fn
 return add
def ball(x,y,z,r,k='paper'):
 pad(k,x,y,z,2*r,2*r,2*r,1,soft=1)
def rim(k,x,y,z,r,t=1,h=1,n=36):
 loft(k,x,y,[(2*a,2*a,b) for a,b in [(r,z),(r,z+h),(r-t,z+h),(r-t,z)]],1,n,True)
def globe_rose(z):
 disc('gold',0,0,z-1.6,17,17,3.2)
@design('constellation_drop','Constellation drop','Mid-century','Lights',(104,38,86),'gold','ceiling','long axis follows dining table',shape='pendant')
def drop():
 box('ink',0,0,84,66,8,4,1)
 for x in [-26,26]:rod('gold',(x,0,29),(x,0,82),.62)
 rod('gold',(-45,0,29),(45,0,29),1.2)
 for j in range(7):
  x=14*j-42;y=8*(-1)**j;z=[17,38,12,43,20,36,14][j]
  rod('gold',(x,0,29),(x,y,z),1)
  ball(x,y,z,9 if j%2 else 10)
@design('washi_beacon','Ribbed paper beacon','Japanese','Lights',(44,44,124),'bone','free','radial floor lantern',shape='lamp')
def beacon():
 disc('ink',0,0,2,34,34,4)
 rod('nut',(0,0,3),(0,0,115),2)
 turn('paper',0,0,[(10,17),(17,19),(21,26),(22,44),(22,95),(20,111),(16,118),(10,120)])
 for j in range(20):
  z=22+5*j;r=22 if 26<=z<=95 else (19 if z<26 else 22-(z-95)**2*.012)
  rim('flax',0,0,z,r+.23,1,.55,32)
 for z in [15,120]:disc('nut',0,0,z+1,23,23,3)
@design('shell_uplight','Plaster shell uplight','Mediterranean','Lights',(38,17,22),'bone','wall','open bowl throws light up',0,164,'sconce')
def shell():
 box('bone',0,6,9,21,3,14,1)
 loft('bone',0,0,[(8,5,0),(21,10,5),(33,15,14),(38,17,22),(35,14,22),(30,12,15),(16,7,9)],.65)
 disc('led',0,0,18,29,10,1)
 disc('gold',0,0,1.3,12,6,1)
@design('gallery_beam','Library picture light','Traditional','Lights',(74,23,15),'gold','wall','aim down over framed artwork',0,192,'sconce')
def beam():
 box('gold',0,9,7,28,2,10,1)
 for x in [-10,10]:
  path('gold',[(x,8,7),(x,2,13),(x,-8,13),(x,-8,9)],.8)
 rod('gold',(-36,-8,8),(36,-8,8),3.7,n=24)
 box('led',0,-9,4.6,68,3,1,.4)
 for x in [-36,36]:rod('bronze',(x-1,-8,8),(x+1,-8,8),4,n=24)
@design('tiered_fan','Stepped fan sconce','Art Deco','Lights',(36,12,51),'gold','wall','fan opens upward into room',0,136,'sconce')
def fan():
 box('ink',0,4,18,14,3,32,1)
 for i in range(-3,4):
  a=(i*4.9,-2+abs(i)*.8,46-abs(i)*4);b=(i*2.7,-2,7)
  rod('paper',b,a,1.35,2.38,20)
  rod('gold',a,(a[0],a[1],a[2]+2),2.42)
 for j in range(3):box('gold',0,-2,2+j*3,14+j*4,7,3,.6)
@design('travertine_mushroom','Travertine dome lamp','Italian modern','Lights',(40,40,47),'stone','surface','radial bedside lamp',shape='desk_lamp')
def dome():
 turn('stone',0,0,[(10,0),(11,1),(11,5),(7,22),(6,28),(6,33)])
 disc('gold',0,0,28,14,14,2)
 ball(0,0,34,6)
 loft('plum',0,0,[(40,40,31),(40,40,33),(37,37,38),(31,31,42),(22,22,45),(9,9,47)],1,40)
 disc('paper',0,0,30.9,39,39,.7)
 rim('gold',0,0,31,20.1,.7,.7)
@design('cascade_pendant','Cascade chandelier','Art Deco','Lights',(65,65,99),'gold','ceiling','radial tiered chandelier',shape='pendant')
def cascade():
 globe_rose(99)
 rod('gold',(0,0,8),(0,0,97),1.1)
 for j in range(3):
  r=13+j*9;z=j*14
  rim('gold',0,0,z+20,r+1.6,3,4)
  for i in range(12+8*j):
   a=tau*i/(12+8*j);x=r*cos(a);y=r*sin(a)
   rod('paper',(x,y,z),(x,y,z+21),1.54,n=8)
   if i%4==0:rod('gold',(0,0,z+22),(x,y,z+22),.55)
@design('cantilever_reader','Counterweight reading lamp','Bauhaus','Lights',(34,96,152),'ink','free','shade extends over reading seat',30,0,'lamp')
def reader():
 disc('ink',0,12,2,34,34,4)
 rod('ink',(0,12,4),(0,12,135),1.55)
 rod('gold',(0,33,127),(0,-47,150),1.1)
 rod('ink',(0,34,127),(0,24,130),4)
 rod('gold',(-3,12,133),(3,12,133),3.4)
 rod('ink',(0,-47,150),(0,-47,143),1.5)
 turn('ink',0,-47,[(13,129),(13,131),(10,139),(5,144),(2,145)])
 disc('paper',0,-47,129,25,25,1)

def wall(k,w=100,h=240):box(k,0,1,h/2,w,2,h,.16)
def bar(k,x,z,x2,z2,y=-.7,t=1,d=1):
 box(k,(x+x2)/2,y,(z+z2)/2,t,d,hypot(x2-x,z2-z)+.06,min(t,d)*.19,(0,degrees(atan2(x2-x,z2-z)),0))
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
@design('shoji_inset','Paper lattice inset','Japanese','Walls',(96,5,240),'oak','wall','paper grid toward room')
def shoji():
 wall('cream',96)
 for x in [-46,-23,0,23,46]:box('oak',x,-1.2,120,4 if abs(x)==46 else 1.8,2.4,240,.2)
 for z in range(0,241,20):box('oak',0,-1,z,92,1.9,1.5,.15)
 for z in [6,234]:box('nut',0,-1.5,z,96,3,7,.25)
 for x in [-34.5,-11.5,11.5,34.5]:
  for z in [30,110,190]:
   for i in [-1,1]:bar('nut',x-11,z,x,z+i*10,-2.1,.8,.7);bar('nut',x+11,z,x,z+i*10,-2.1,.8,.7)
@design('dune_arch','Stepped plaster arch','Mediterranean','Walls',(120,10,240),'bone','wall','layered arch toward room')
def dune():
 wall('bone',120)
 for i in range(4):arch_band('bone' if i!=2 else 'flax',0,-8+i*2,167,57-i*6,6.1,167,8-i*2)
 box('stone',0,-3,4,70,7,8)
@design('chevron_marquetry','Chevron marquetry','French modern','Walls',(100,4,240),'nut','wall','chevrons point up')
def chevron():
 wall('edge')
 for j in range(-1,12):
  for i in [-1,1]:
   for u in [-25,25]:
    base=8+j*18
    outer=u+24.8*i
    points=[(outer,base),(u,base+16),(u,base+33.7),(outer,base+17.7)]
    if i>0:points.reverse()
    vs=[(x,y,min(239,max(1,z))) for y in [-1.6,0] for x,z in points]
    mesh('nut' if (j+(u>0))%3 else 'oak',vs,[(0,1,2,3),(7,6,5,4)]+[(r,r+4,(r+1)%4+4,(r+1)%4) for r in range(4)],False)
 for x in [-49,0,49]:box('gold',x,-2,120,1,1,240,.15)
 for z in [6,230]:box('nut',0,-2.05,z,100,2.8,12 if z==6 else 20)
@design('padded_headwall','Upholstered headwall','Hotel contemporary','Walls',(280,14,148),'flax','wall','centre behind mattress')
def headwall():
 wall('nut',280,148)
 for i in range(7):
  x=39*(i-3)
  pad('flax',x,-5,71,38.8,132,13,.23,(90,0,0))
 box('gold',0,-3,140,278,6,2)
 box('led',0,-1,142,276,2,1)
@design('bookmatch_stone','Inlaid stone wall','Italian modern','Walls',(160,6,240),'stone','wall','veined stone faces room')
def slab():
 wall('edge',160)
 for i in [-1,1]:
  box('stone',i*40,-1,120,79,2,240,.35)
  for j in range(3):
   pts=[(0,22+j*65),(25,40+j*65),(38,42+j*65),(66,69+j*65),(79,74+j*65)]
   for (x,z),(u,v) in zip(pts,pts[1:]):bar('gold',x*i,z,u*i,v,-2.2,.6,.4)
  box('bronze',i*76,-2.8,120,3,2,240)
  box('led',i*74,-2.7,120,.8,.8,237,.1)
 box('gold',0,-2.2,120,1,1,240)
@design('library_dado','Library wainscot','English traditional','Walls',(150,7,106),'blue','wall','cap rail toward room')
def dado():
 wall('blue',150,106)
 for x in [-50,0,50]:
  for i in [-1,1]:
   box('blue',x+i*20,-1.5,52,3,3,72)
   box('blue',x,-1.5,52+i*36,43,3,3)
  box('blue',x,-.7,52,32,1.5,61,.7)
 for z,w,d in [(6,12,4),(94,4,3),(100,7,5),(105,2,7)]:box('blue',0,-d/2+1,z,150,d,w)
 box('gold',0,-2,96,150,1,1)
@design('sunburst_inlay','Sunburst relief','Art Deco','Walls',(140,6,240),'plum','wall','brass rays face room')
def rays():
 wall('plum',140)
 for i in range(25):
  a=pi*(i+.35)/24.7;r=min(67/max(.001,abs(cos(a))),185/max(.001,sin(a)))
  bar('gold',0,40,r*cos(a),40+r*sin(a),-1,1.1 if i%2 else .55,1)
 for r,y,k in [(28,-2,'gold'),(25,-3,'plum'),(18,-4,'gold')]:rod(k,(0,y+1,40),(0,y,40),r,n=48)
 for i in [-1,1]:box('gold',i*68,-.5,120,1,1,240)
@design('peg_rail','Oak peg and display rail','Scandinavian','Walls',(120,21,116),'oak','wall','pegs and shelf toward room',45,78)
def pegs():
 wall('sage',120,116)
 for x in range(-50,51,20):
  for z in [22,52,82]:
   rod('edge',(x,0,z),(x,-.6,z),1.7)
   if (z==82 and abs(x)<40) or z==22:rod('oak',(x,0,z),(x,-11,z+2),1.45)
 box('oak',0,-9,105,120,18,3)
 for i in [-1,1]:bar('oak',i*49,95,i*49,105,-6,3,12)
 box('oak',-20,-8,55,72,16,3)
 for x in [-50,10]:rod('oak',(x,0,52),(x,-15,52),1.5)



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
@design('coffee_alcove','Arched coffee alcove','Mediterranean','Cabinetry',(136,59,240),'bone','wall','coffee station and doors',110)
def coffee():
 carcass(136,54,240,'bone','clay')
 for i in range(4):door(-48+32*i,-26,45,31,82,'bone',(-1)**i)
 box('stone',0,-1,89,136,56,5)
 led_shelf(0,149,130,34,'oak')
 arch_band('bone',0,-28,169,66,8,78,10)
 for i in [-1,1]:
  box('bone',i*61,-4,128,8,42,73)
  vessel(i*36,0,150.5)
 box('ink',-24,-4,108,38,34,33,3)
 box('chrome',-24,-22,118,35,3,9,1)
 box('ink',-24,-23,93,37,11,3)
 for i in [-32,-16]:rod('gold',(i,-24,113),(i,-24,110),1.7)
 for x in [15,33]:turn('cream',x,-8,[(5,91.5),(6,101),(5,101),(4,94)],20)
 for x in [16,34]:disc('oak',x,9,93,16,16,3)
@design('ladder_library','Library with sliding ladder','English traditional','Cabinetry',(222,78,252),'blue','wall','ladder projects toward reader',90,0,'bookshelf')
def library():
 carcass(222,38,252,'blue','nut')
 for i in [-1,1]:box('blue',i*36,0,127,3,37,244)
 for x in [-72,0,72]:
  for i in [-1,1]:door(x+i*17,-18,30,33,52,'blue',-i)
  for j in range(5):
   z=59+j*38;box('blue',x,0,z,69,37,3)
   if (j+x//72)%3:books(x-29,-3,z+1.5,8+j%3)
   else:vessel(x,-3,z+1.5,'cream')
 for z in [244,249]:box('blue',0,-2,z,225,45,5)
 rod('gold',(-110,-24,218),(110,-24,218),1.7)
 for x in [-105,105]:rod('gold',(x,-24,218),(x,-15,218),1.5)
 for x in [29,68]:rod('oak',(x,-57,0),(x,-24,220),2.3)
 for z in range(18,216,25):box('oak',48.5,-57+z*.15,z,39,9,3)
@design('mudroom_lockers','Entry lockers and bench','Shaker','Cabinetry',(196,56,232),'sage','wall','shoe cubbies open into entry',95)
def lockers():
 carcass(196,52,232,'sage','oak')
 for x in [-63,0,63]:
  door(x,-25,202,61,52,'sage')
  for i in [-1,1]:
   u=x+i*15
   rod('ink',(u,23,148),(u,14,148),1.1)
   rod('ink',(u,14,148),(u,14,154),1.2)
  pad('flax',x,-1,47,59,50,9,.27)
  box('sage',x,0,22,60,49,2)
 for x in [-31.5,31.5]:box('sage',x,0,116,3,51,226)
 box('oak',0,-1,40,190,54,5)
 led_shelf(0,173,190,52,'sage')
@design('hideaway_study','Fitted writing nook','Scandinavian','Cabinetry',(170,65,238),'oak','wall','chair space under desk',110,0,'table')
def nook():
 carcass(170,38,238,'oak','sage')
 box('oak',0,-12,74,170,64,5,1.2)
 for i in [-1,1]:
  for z in [14,36,58]:box('cream',i*62,-10,z,39,55,21,1);box('nut',i*62,-38,z+3,14,2,2)
  door(i*41,-18,209,80,49,'oak',-i,False)
 for z in [143,182]:led_shelf(0,z,164,37,'oak')
 books(-67,0,144.5,11);vessel(56,0,144.5,'clay')
 box('teal',0,-20,77,78,38,1)
 box('nut',0,10,109,66,2,39)
 for i in [-1,1]:box('flax',i*14,8,111,19,1,29,.1,(0,i*7,0))
@design('hearth_wall','Stone hearth and media wall','Hotel contemporary','Cabinetry',(280,40,240),'stone','wall','screen faces seating',100)
def hearth():
 carcass(280,36,240,'nut','edge')
 box('stone',0,0,120,176,35,239,1)
 box('ink',0,-18,143,148,5,85,2)
 box('coal',0,-21,143,145,1,82)
 box('ink',0,-18,44,154,5,41)
 box('edge',0,-21,44,148,2,34)
 for j in range(13):
  x=-65+j*10
  rod('coal',(x-6,-23,32),(x+6,-23,36),3.7)
  rod('clay',(x-4,-23,31),(x+4,-23,35),2.3,1.9,10)
 box('led',0,-22.6,38,141,1,1.8)
 box('bronze',0,-23,29,148,3,3)
 box('stone',0,-18,15,176,18,8)
 for i in [-1,1]:
  for j in range(5):
   led_shelf(i*112,47+j*47,48,35)
   if j%2:vessel(i*112,-3,1.5+j*47,'stone')
@design('tea_tansu','Sliding tea cupboard','Japanese','Cabinetry',(180,43,162),'nut','wall','low sliding doors facing room',85)
def tea():
 carcass(180,42,162)
 for z in [47,112]:led_shelf(0,z,174,42)
 for x in [-43,43]:
  box('oak',x,-18,24,85,3,41)
  box('cream',x,-18,136,85,3,44)
  for j in range(9):box('nut',x+j*10-40,-20,136,1.6,2,45)
  for h in [116,136,156]:box('nut',x,-21,h,85,2,2)
  rod('ink',(x,-21,25),(x,-19,25),4,n=20)
 disc('nut',0,-5,50,66,27,3,.44)
 for x in [-19,0,19]:turn('stone',x,-6,[(4,51.5),(8,58),(7,58),(4,54)],20)
 vessel(62,1,48.5,'fern')
@design('curve_end','Rounded end cupboard','Italian modern','Cabinetry',(90,48,224),'nut','wall','curved right end, join on left',85)
def curve():
 box('nut',-21,0,112,48,46,224)
 for z in [56,168]:door(-21,-23,z,47,110,'nut',1,False)
 box('nut',17,21,112,32,4,224)
 for z in [2,46,90,134,178,222]:
  N=32 if hi else 16
  poly=[(2,-23)]+[(21+24*cos(pi*i/N-pi/2),23*sin(pi*i/N-pi/2)) for i in range(N+1)]+[(2,23)]
  count=len(poly)
  mesh('oak',[(x,y,h) for h in [z-2,z+2] for x,y in poly],[tuple(reversed(range(count))),tuple(range(count,count*2))]+[(i,(i+1)%count,(i+1)%count+count,i+count) for i in range(count)],False)
  if z<220:vessel(21,0,z+2,'stone' if z%3 else 'teal')
@design('window_drawers','Window seat with drawers','Coastal','Cabinetry',(210,60,52),'blue','wall','seat toward room below sill',85,0,'sofa')
def seat():
 box('edge',0,0,4,202,50,8)
 box('blue',0,0,24,210,56,33,1)
 for x in [-69,0,69]:
  box('blue',x,-28,24,67,3,28)
  box('sage',x,-30,24,57,1,19)
  rod('gold',(x,-33,24),(x,-30,24),2.5)
  pad('cream',x,0,46,69,58,13,.24)
 box('oak',0,0,40,210,59,3)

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


