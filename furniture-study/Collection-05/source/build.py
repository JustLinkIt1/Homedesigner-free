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
 if hi and k in ('nut','oak','cream','fern','flax','rust','teal','stone','wine','blue','cocoa','lichen','denim','rose','saffron','burl'):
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
  group=['Wellness','Studio','Play','Utility'][len(items)//8]
  items.append((key,name,cat or {'Wellness':'Living','Studio':'Office','Play':'Bedroom','Utility':'Bathroom'}[group],shape,fn,dims))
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
@piece('cedar_heat','Cedar glass sauna','Nordic spa',(176,145,211),'oak','prefer-wall','entry and door swing',95,cat='Bathroom')
def sauna():
 box('nut',0,69,105,174,6,210)
 for i in range(-8,9):box('oak',i*9.8,65,108,9.5,2,195,.17)
 for i in [-1,1]:
  box('oak',i*85,0,105,6,143,210)
  box('edge',i*82,-69,105,5,5,210)
  box('oak',0,0,105+101*i,174,144,8)
 for x,w in [(-40,80),(40,77)]:
  box('glass',x,-69,105,w,1.3,194,.13)
  frame(x,-69,105,w+1,198,'ink',2.2)
 rod('nut',(11,-75,103),(11,-75,141),2)
 for z in [107,137]:rod('ink',(11,-75,z),(11,-68,z),1)
 for z,y in [(45,-8),(88,39)]:
  slats(0,y,z,160,50,6)
  box('nut',0,y-23,z-6,160,4,10)
  box('led',0,y-23,z-11,154,1,1)
  for i in [-1,1]:box('oak',i*74,y,z/2,5,45,z)
 for z in (115,129,143):box('cedar',0,61,z,161,5,11)
 box('coal',-55,-48,42,37,29,69,4)
 for i in [-1,1]:
  for j in [-1,1]:pad('ink',-55+8*i,-48+6*j,77,17,14,10,.88)
@piece('plunge_slate','Slate cold plunge','Quiet luxury',(154,81,76),'coal','free','step over long rim',85,cat='Bathroom')
def plunge():
 loft('coal',0,0,[(132,65,0),(141,70,6),(151,80,68),(151,80,74),(149,78,76),(135,64,76),(133,62,74),(122,52,15)],.52,40)
 disc('water',0,0,65,130,60,1,.52)
 for z in [13,63]:disc('bronze',0,0,z,143+(z-13)*.22,72+(z-13)*.22,1.7,.52)
 pad('edge',-63,0,74,16,42,9,.5)
@piece('sand_reformer','Ash Pilates reformer','Boutique studio',(243,71,81),'flax','free','approach carriage from side',85)
def reformer():
 for i in [-1,1]:
  box('oak',0,31*i,24,239,6,17,1)
  box('chrome',0,27*i,29,222,2,2)
  box('nut',115*i,0,24,8,66,17)
  for j in [-1,1]:box('oak',110*j,i*29,10,8,7,20,1)
  rod('chrome',(-112,24*i,28),(-112,24*i,78),1.75)
  rod('edge',(-112,24*i,77),(-35,20*i,49),.5)
  pad('edge',-43,19*i,48,13,9,16)
  rod('ink',(95,30*i,26),(110,30*i,74),2.1)
 rod('coal',(110,-32,74),(110,32,74),3)
 pad('flax',-6,0,37,104,55,10,.21)
 pad('flax',-71,0,37,29,27,9)
 box('edge',100,0,36,22,55,6)
 for i in range(-2,3):rod('gold',(47,i*7,28),(91,i*7,28),1)
@piece('cycle_ash','Flywheel studio bike','Modern athletic',(61,126,126),'ink','free','screen and handlebars at rear',58)
def bike():
 for i in [-1,1]:
  axle('coal',0,48*i,4,3.8,59)
  for j in [-1,1]:axle('ink',25*j,48*i,4,4.6,7)
 path('ink',[(0,-49,5),(0,-13,36),(0,47,5),(0,-47,5)],4.6)
 for x,r,k in [(0,24,'oak'),(-3,19,'ink'),(3,19,'ink')]:axle(k,x,34,32,r,5,32)
 for j in [-1,1]:
  rod('coal',(0,-10,35),(j*6,34,32),2.5)
  rod('ink',(j*6,-10,35),(j*7,-10+14*j,35),1.65)
  box('coal',j*13,-10+14*j,35,13,9,3)
 rod('ink',(0,-11,32),(0,-35,87),3)
 pad('coal',0,-32,89,21,30,7,.6)
 rod('ink',(0,16,22),(0,34,103),3.7)
 axle('coal',0,32,103,2.4,49)
 for i in [-1,1]:rod('coal',(22*i,23,98),(22*i,41,108),2.6)
 box('black',0,39,115,31,3,20,1,(-22,0,0))
@piece('water_rower','Water drum rower','Scandinavian',(211,56,55),'nut','free','approach sliding seat',78)
def rower():
 for j in [-1,1]:
  box('nut',0,j*20,12,210,6,16)
  box('coal',0,j*20,21,206,3,2)
  for x in [-96,96]:box('ink',x,j*20,3,9,6,6)
  box('ink',41,11*j,31,12,17,34,2,(0,29,0))
  box('nut',74,j*23,36,52,4,7)
  rod('nut',(52,23*j,18),(57,23*j,36),2.4)
 for k,z,h,r in [('ink',9,4,25),('frost',21,20,24),('coal',32,3,25)]:disc(k,75,0,z,r*2,r*2,h)
 box('oak',73,0,41,53,54,5)
 rod('coal',(51,-22,46),(51,22,46),2)
 pad('coal',-29,0,26,34,46,10,.53)
 box('ink',63,17,49,4,12,14,.5,(0,25,0))
@piece('iron_pairs','Twin rack free weights','Urban gym',(126,53,82),'ink','prefer-wall','lift from rails',95)
def weights():
 for i in [-1,1]:
  box('ink',57*i,0,3,7,51,6)
  rod('ink',(57*i,-16,3),(57*i,15,73),3)
 for z,y in [(30,-12),(67,10)]:
  for i in [-1,1]:box('ink',0,y+i*7,z,124,5,5)
  for x in [-47,-24,0,24,47]:
   rod('chrome',(x,y-12,z+10),(x,y+12,z+10),1.6)
   for i in [-1,1]:rod('coal',(x,y+7*i,z+10),(x,y+15*i,z+10),8,n=8)
@piece('asana_wall','Yoga and stretch station','Natural studio',(107,43,196),'oak','prefer-wall','reach mats and rails',110)
def stretch():
 for x in [-50,8,50]:box('oak',x,12,98,5,14,196)
 for i in range(13):axle('nut',-21,8,13+14*i,1.9,59)
 for z in [4,101,144,193]:box('oak',29,0,z,43,42,4)
 for x,y,k in [(20,-8,'teal'),(38,-8,'rust'),(29,9,'fern')]:
  disc(k,x,y,43,17,17,74)
  disc('edge',x,y,80,5,5,.3)
 box('nut',29,-20,42,42,4,7)
 towel(29,0,103,'flax');pot(30,0,146)
@piece('wave_spa','Wave relaxation bed','Spa retreat',(72,184,91),'oak','free','foot end',84,'chair')
def wave():
 pts=[(-90,32),(-72,35),(-49,44),(-26,49),(-6,42),(14,37),(31,39),(48,49),(67,72),(82,84)]
 for i in [-1,1]:
  path('nut',[(30*i,y,z) for y,z in pts],3.2)
  path('nut',[(30*i,-42,45),(30*i,-53,3),(30*i,52,3),(30*i,39,44)],3)
 for (y,z),(yy,zz) in zip(pts,pts[1:]):
  a=degrees(atan2(zz-z,yy-y));l=hypot(yy-y,zz-z)
  for j in [-1,1]:box('oak',0,(y+yy)/2+j*(yy-y)/4,(z+zz)/2+4+j*(zz-z)/4,71,l/2-.6,3,.43,(a,0,0))
 pad('cream',0,59,76,51,13,21,.58,(-39,0,0))

@piece('ink_archive','Ink archive wall','Modern classic',(234,49,232),'indigo','prefer-wall','cupboards and files',90)
def archive():
 box('indigo',0,1,44,228,42,87)
 box('nut',0,0,89,231,47,5)
 for j in range(6):door((j-2.5)*37.5,-21,46,37,74,'indigo',1 if j%2==0 else -1)
 box('indigo',0,19,161,226,4,137)
 for x in [-111,-41,41,111]:box('indigo',x,3,160,4,35,140)
 for x in [-76,76]:
  for z in [130,174]:
   box('indigo',x,3,z,68,35,4)
   box('led',x,-11,z-2.5,62,1,1)
  books(x-28,1,92,9);vessel(x+21,0,92,'china')
  books(x-4,2,132,8);pot(x-21,0,132)
  for i in [-1,1]:box('flax',x+15*i,0,188,28,25,24,.55)
 box('indigo',0,1,229,234,44,6)
 box('led',0,-12,225,222,2,2)
 frame(0,15,162,65,87,'gold',2)
 box('linen',0,15,162,62,2,84)
 front('rust',-7,13,172,18)
 box('teal',10,12,153,23,1,38,.22)
@piece('studio_lift','Cantilever sit-stand desk','Soft industrial',(166,77,109),'oak','free','standing work edge',93,'table')
def lift():
 for x in [-59,59]:
  box('chalk',x,0,3,10,69,6,2)
  box('chalk',x,2,34,10,15,62,1)
  box('chrome',x,2,78,8,12,48,.85)
  box('chalk',x,0,103,10,55,5)
 box('chalk',0,2,99,120,8,8)
 box('edge',0,24,96,98,12,10)
 disc('oak',0,0,107,166,77,4,.19,1)
 box('black',54,-34,103,13,5,3)
 for i in [-1,1]:disc('ink',i*61,26,109,6,6,.45)
@piece('harbour_task','Harbour swivel chair','Executive',(68,72,109),'cocoa','free','seat',65,'chair')
def harbour():
 for i in range(5):
  a=tau*i/5;x=31*cos(a);y=31*sin(a)
  rod('chrome',(0,0,14),(x,y,7),2.6,1.9)
  axle('coal',x,y,4,4,5)
 rod('ink',(0,0,11),(0,0,43),4,2.4)
 pad('cocoa',0,-1,46,59,57,13,.4)
 pad('nut',0,29,76,53,8,65,.4,(-9,0,0))
 for i in range(4):pad('cocoa',0,19+2.35*i,56+i*14,53,14,16,.4,(-9,0,0))
 for j in [-1,1]:
  path('chrome',[(0,0,41),(j*31,0,41),(j*31,-12,66),(j*31,18,66),(j*28,22,57)],1.9)
  box('edge',31*j,2,69,7,33,4,1.5)
@piece('paper_draft','Tilting draughting bench','Atelier',(141,89,113),'oak','free','drawing edge',88,'table')
def draft():
 for x in [-51,51]:
  for j in [-1,1]:rod('nut',(x,37*j,0),(x,0,87),3.7)
  rod('ink',(x,22,34),(x,32,104),1.6)
  axle('gold',x,2,87,5,10)
 box('nut',0,0,11,108,13,5)
 for x in [-51,51]:box('nut',x,0,11,6,70,6)
 box('oak',0,0,91,141,94,5,1.3,(26,0,0))
 box('edge',0,-41,75,136,3,6,.7,(26,0,0))
 box('china',-8,-1.3,93.7,92,65,.35,.08,(26,0,0))
 box('ink',48,-1.8,94.3,4,90,1,.2,(26,0,0))
@piece('folio_bank','Flat file cabinet','Industrial vintage',(112,77,84),'evergreen','prefer-wall','extend flat drawers',100)
def folio():
 box('coal',0,0,6,105,66,12)
 box('evergreen',0,0,44,111,70,73)
 box('oak',0,0,82,113,75,4,1)
 for i in range(8):
  z=13+8.8*i
  box('sage',0,-35,z,107,2,8.35,.35)
  frame(0,-36.4,z,15,4,'gold',.7)
  box('linen',0,-36.45,z,13,.3,2.6,0)
  for x in [-32,32]:pull(x,-36,z,16)
@piece('linen_easel','Studio landscape easel','Painterly',(81,91,181),'nut','free','canvas face',100)
def easel():
 for i in [-1,1]:
  rod('nut',(37*i,-38,0),(6*i,-8,166),3.2)
  box('gold',31*i,-35,31,5,6,7)
 rod('nut',(0,49,0),(0,-8,165),3.3)
 box('oak',0,-20,91,9,6,180,.45,(-10,0,0))
 box('nut',0,-33,64,80,18,6)
 box('nut',0,-17,153,25,15,5)
 box('flax',0,-26,109,69,5,85,.3,(-10,0,0))
 # Compose an original sun and overlapping hills in the tilted picture plane.
 def pt(x,v,d):return (x,-26+sin(radians(10))*v-cos(radians(10))*d,109+cos(radians(10))*v+sin(radians(10))*d)
 mesh('apricot',[pt(-10+13*cos(tau*i/32),14+13*sin(tau*i/32),3) for i in range(32)],[tuple(range(32))],False)
 for k,top,d in [('fern',[-8,4,2,-10,0,3],3.2),('teal',[-14,-18,-10,-14,-13,-6],3.4),('rust',[-20,-24,-27,-25,-17,-20],3.6)]:
  pts=[pt(-31,-39,d),pt(31,-39,d)]+[pt(-31+12.4*i,top[i],d) for i in reversed(range(6))]
  mesh(k,pts,[tuple(range(8))],False)
@piece('atelier_sew','Tailor worktable','Craft room',(137,61,113),'mint','prefer-wall','seated sewing',85,'table')
def tailor():
 box('mint',-48,0,36,37,55,72)
 for x in [57,64]:box('mint',x,0,36,4,55,72)
 box('mint',0,25,55,121,4,31)
 for i in range(4):
  box('chalk',-48,-28,14+i*16,34,3,15)
  pull(-48,-29,14+i*16)
 box('oak',0,0,74,137,61,5,1)
 box('china',10,-4,80,52,24,7,2)
 box('china',30,-4,94,13,17,28,3)
 box('china',11,-4,105,49,17,11,3)
 box('china',-7,-4,99,12,17,18,2)
 axle('chrome',38,-4,102,6,3)
 rod('ink',(-7,-8,83),(-7,-8,93),.4)
 for j,k in enumerate(['teal','wine','rust','flax']):
  x=-59+9*j
  disc(k,x,2,82,7,7,11)
  for z in [77,88]:disc('nut',x,2,z,8,8,1)
@piece('ink_screen','Felt privacy divider','Work from home',(128,43,161),'denim','free','soft panel face',30)
def divider():
 for i in [-1,1]:
  box('nut',47*i,0,3,10,43,6,2)
  rod('gold',(47*i,0,3),(47*i,0,46),2)
 for i in [-2,-1,0,1,2]:
  pad('denim' if i in (-2,-1) else 'teal',i*25,0,89-3*i*i,25.9,9,144-6*i*i,.26)

@piece('tree_loft','Treehouse loft with reading den','Woodland',(214,119,204),'evergreen','prefer-wall','ladder and den entry',105,'bed')
def loftbed():
 for i in [-1,1]:
  for j in [-1,1]:box('oak',i*101,j*49,101,7,7,202)
  box('evergreen',i*102,0,166,6,98,63)
  box('evergreen',0,i*49,128,203,6,19)
 box('nut',0,0,126,207,98,7)
 box('evergreen',0,49,164,203,6,66)
 pad('cream',0,0,140,196,93,18,.24)
 pad('flax',-13,1,152,162,94,12,.25)
 pad('shell',77,0,155,37,69,13,.44)
 box('evergreen',-26,-49,164,151,6,15)
 box('evergreen',-26,-49,193,151,6,7)
 for x in range(-95,50,12):box('evergreen',x,-49,182,4,5,29)
 for x in [51,95]:box('oak',x,-56,99,5,6,198,.7,(-4,0,0))
 for j in range(7):axle('oak',73,-62+1.35*j,19+j*19,2.4,45)
 box('evergreen',-27,45,62,149,5,116)
 pad('fern',-27,3,11,140,80,21,.29)
 for x,k in [(-66,'saffron'),(-32,'cream'),(3,'rust')]:cushion(x,25,36,k,4,36)
 box('led',-28,32,118,134,2,1.5)
@piece('lunar_nook','Moon arch reading nook','Soft play',(122,64,151),'peach','prefer-wall','sit inside arch',70,'chair')
def nook():
 arch_band('peach',0,-32,90,61,8,90,64)
 box('shell',0,29,45,112,5,90)
 front('shell',0,29,90,55,5,40)
 box('nut',0,0,13,108,62,26)
 pad('cream',0,-1,30,106,58,14,.32)
 pad('saffron',0,11,58,45,20,45,1,soft=.85)
 cushion(30,8,53,'rust',14,34);cushion(-31,8,53,'teal',-11,34)
 for x in [-26,26]:
  box('oak',x,-31,14,51,3,22)
  front('edge',x,-33,17,2.5)
@piece('cloud_table','Cloud activity table','Playful',(111,75,51),'mint','free','craft surface',47,'table')
def cloud():
 for j in [-1,1]:
  for i in [-1,1]:rod('oak',(33*i,23*j,0),(29*i,19*j,47),3.7,5)
 n=80 if hi else 44;vs=[]
 for z,t in [(45,.96),(46,1),(50,1),(51,.96)]:
  for i in range(n):
   a=tau*i/n;d=t*(1+.09*cos(a*7))
   vs.append((52*cos(a)*d,35*sin(a)*d,z))
 fs=[tuple(reversed(range(n))),tuple(range(3*n,4*n))]
 for j in range(3):
  for i in range(n):
   x=j*n+i;y=j*n+(i+1)%n;fs.append((x,y,y+n,x+n))
 mesh('mint',vs,fs,False)
@piece('bunny_seat','Rabbit ear chair','Nordic nursery',(33,35,59),'oak','free','seat',40,'chair')
def rabbit():
 legs(22,21,26,'oak',2)
 disc('oak',0,0,27,32,32,4,.65,1.4)
 pad('cream',0,-1,30,31,29,4,.59)
 for i in [-1,1]:
  pad('oak',8*i,14,43,11,4,34,.76,(-7,i*11,0))
  pad('shell',8*i,11.9,46,6,1,21,.86,(-7,i*11,0))
@piece('sail_horse','Bent runner rocking horse','Heritage toy',(36,88,64),'nut','free','ride along long axis',60)
def horse():
 for j in [-1,1]:
  pts=[(15*j,y,2+y*y*.006) for y in range(-42,43,6)]
  path('nut',pts,2.2)
  for i in [-1,1]:rod('oak',(j*15,23*i,5),(j*8,17*i,34),2.3,3.8)
  axle('oak',0,26*j,6,2,31)
 pad('oak',0,0,33,23,58,17,.75)
 pad('rust',0,-6,42,24,29,7,.6)
 pad('oak',0,21,45,13,16,34,.59,(-13,0,0))
 pad('oak',0,30,55,15,28,13,.66,(-16,0,0))
 axle('nut',0,20,49,1.7,34)
 axle('black',0,29,58,1.2,15.4)
 for j in [-1,1]:pad('nut',4*j,21,62,4,5,8,.74,(-17,0,0))
 pad('edge',0,-30,29,7,8,19,.78,(-23,0,0))
@piece('story_front','Forward face book ledges','Montessori',(91,34,81),'oak','prefer-wall','choose cover',60)
def story():
 for i in [-1,1]:box('oak',i*44,0,40,4,33,79,1.7)
 box('oak',0,15,40,85,3,80)
 for j in range(3):
  z=4+j*22;y=-13+9*j
  box('oak',0,y+3,z,87,10,3)
  box('oak',0,y-3,z+6,87,2,12)
  for i in [-1,0,1]:
   x=27*i
   box(['teal','saffron','rust','denim','fern'][i+j+1],x,y+1,z+15,23,3,27)
   front('cream',x,y-.8,z+19,6,.76,16)
   box('chalk',x,y-.8,z+26,15,.6,1)
@piece('play_market','Striped play market','Vintage play',(96,49,124),'peach','free','counter front',55)
def market():
 for j in [-1,1]:
  box('oak',44*j,13,61,4,5,122)
  box('mint',43*j,0,30,5,39,58)
 for z in [4,31,58]:box('oak',0,0,z,93,43,4)
 for i in range(-4,5):
  k='peach' if i%2 else 'cream'
  box(k,i*10.55,0,115,10.6,49,3,.4,(16,0,0))
  front(k,10.55*i,-23,108,5.3,2,16)
 for i in [-1,0,1]:
  x=27*i
  box('nut',x,-4,10,24,22,10)
  box('oak',x,-3,36,24,21,8)
  for j in [-1,0,1]:
   for z,k in [(16,'red'),(42,'lichen')]:pad(k,x+7*j,-8,z,7,7,7,1,soft=1)
 box('teal',0,12,93,55,3,18)
 frame(0,10,93,55,18,'oak',2)
@piece('pebble_bins','Pebble toy cubbies','Organised play',(128,41,85),'linen','prefer-wall','pull out bins',68)
def bins():
 carcass(127,40,84,'linen','oak')
 box('linen',0,0,42,124,39,3)
 for i in [-1,1]:box('linen',20*i,0,42,3,39,80)
 for j,k in enumerate(['denim','rust','fern','flax','wine','saffron']):
  x=(j%3-1)*40;z=19+41*(j//3)
  disc(k,x,-1,z,35,37,30,.19,1.3,20)
  disc('edge',x,-1,z+15,30,32,.5,.21,.2,16)
  box('oak',x,-20,z+6,15,2,4,1)
  front('edge',x,-21.5,z+6,1.2)


@piece('laundry_tower','Washer and dryer tower','Fitted utility',(78,73,230),'evergreen','prefer-wall','appliance doors',108)
def tower():
 carcass(78,69,230,'evergreen')
 for z in [10,99,188]:box('oak',0,0,z,73,70,4)
 for z in [54,143]:
  box('china',0,0,z,67,65,84,1.8)
  for k,y,r in [('ink',-33,25),('chrome',-34,23),('black',-35,20),('blue',-36,18),('ink',-37,15)]:
   front(k,0,y,z-4,r,1.6,36)
  box('chalk',0,-33,z+33,65,2,13)
  box('black',14,-34,z+33,27,1,8)
  box('frost',18,-34.6,z+33,10,.4,2)
  front('chrome',-11,-35,z+33,5,3)
  box('chrome',-25,-34,z+33,12,1,1)
 door(0,-34,208,70,35,'evergreen',1)
@piece('linen_island','Linen folding island','Modern farmhouse',(162,82,94),'sage','free','sort and fold',88)
def island():
 box('sage',0,0,9,149,69,16)
 box('oak',0,0,91,162,82,6,1)
 box('sage',0,32,49,154,7,78)
 for x in [-75,-25,25,75]:box('sage',x,0,48,4,73,81)
 for x in [-50,0,50]:
  box('sage',x,-34,78,44,5,17)
  pull(x,-36,78)
  box('sage',x,0,67,47,70,4)
  disc('flax',x,-1,40,41,59,46,.3,2,20)
  disc('nut',x,-1,63,42,60,3,.29,.45,20)
  disc('edge',x,-1,65,37,55,1,.29,.3,20)
  for z in (29,34,39,44,49):box('oak',x,-30.6,z,34,1,1,.1)
  box('edge',x,-31,55,13,1,4,1)
@piece('paws_wash','Tiled dog shower','Boutique utility',(118,78,154),'mint','prefer-wall','low step and spray',98)
def dogwash():
 box('stone',0,0,17,116,76,33,1.4)
 box('mint',0,34,91,117,6,126)
 for i in [-1,1]:box('stone',55*i,0,49,7,77,47)
 for z in range(44,154,20):
  for i in range(-3,4):box('porcelain' if (i+z//20)%4 else 'frost',16*i,30,z,15.65,2,19.65,.3)
 box('china',0,-35,35,111,6,11,1)
 slats(0,-3,34,101,63,11)
 rod('chrome',(-29,20,72),(10,20,72),3)
 for x in [-25,5]:rod('chrome',(x,20,72),(x,30,72),2)
 path('ink',[(0,20,72),(5,13,54),(17,13,50),(24,17,61),(27,19,108)],.95)
 rod('chrome',(27,19,96),(27,19,124),1.85)
 rod('chrome',(27,28,110),(27,18,110),1.85)
 front('ink',27,18,125,6,4)
 box('oak',-29,20,110,37,19,3)
 for x,k in [(-37,'fern'),(-23,'clay')]:turn(k,x,18,[(4,112),(4,126),(2,128),(2,131)],14)
@piece('press_station','Ironing cupboard','Shaker',(71,137,202),'haze','prefer-wall','board extends to room',64)
def press():
 for i in [-1,1]:box('haze',33*i,51,101,4,33,202)
 box('linen',0,66,100,66,4,199)
 for z in [3,89,145,199]:box('haze',0,50,z,69,33,5)
 door(0,34,45,62,81,'haze')
 towel(-13,50,148,'cream');towel(-13,50,161,'flax')
 disc('coal',0,-12,93,42,111,4,.65)
 pad('denim',0,-12,96,44,113,6,.59)
 for x in [-13,13]:rod('chrome',(x,32,51),(x,-35,91),1.55)
 pad('china',0,21,103,16,27,9,.54)
 path('ink',[(0,13,104),(0,18,113),(0,29,113),(0,31,104)],1.8)
@piece('concertina_dry','Concertina airer','Space saving',(99,60,64),'oak','wall','lower drying rods',60,'box','Bathroom',124)
def airer():
 frame(0,28,32,98,63,'nut',4)
 for x in [-45,45]:
  for i in range(3):
   for j in [-1,1]:
    rod('oak',(x,26-18*i,32-14*j),(x,8-18*i,32+14*j),1.65)
   axle('gold',x,17-18*i,32,2.4,6)
 for i in range(4):
  for z in [18,46]:axle('chrome',0,26-18*i,z,1.15,93)
@piece('pantry_pets','Pet pantry with bowls','Country house',(96,56,131),'fern','prefer-wall','feeding side',68)
def pets():
 box('fern',0,9,64,92,35,126,1)
 box('oak',0,9,129,96,37,4,1)
 for x in [-22,22]:door(x,-9,80,43,89,'fern',-1 if x>0 else 1)
 box('nut',0,-10,8,90,35,14,2)
 box('oak',0,-10,17,94,37,4,1)
 for x in [-23,23]:
  loft('chrome',x,-12,[(19,19,19),(25,25,24),(26,26,26),(23,23,26),(18,18,20)],1,24)
  disc('water' if x<0 else 'edge',x,-12,23,20,20,.5)
@piece('boot_dryer','Boot and coat stand','Alpine',(93,44,182),'nut','prefer-wall','reach coats',76,cat='Living')
def boots():
 for x in [-42,42]:
  box('nut',x,0,3,7,44,6)
  rod('ink',(x,12,3),(x,12,179),2)
  rod('ink',(x,-16,3),(x,-16,31),2)
 for z in [8,31,180]:slats(0,0,z,92,41,5)
 axle('gold',0,10,162,1.4,87)
 for x in [-29,-3,24]:
  path('gold',[(x-3,10,162),(x-2,10,165),(x+1,10,165),(x,10,155)],.62)
  path('oak',[(x,10,155),(x-15,0,145),(x+15,20,145),(x,10,155)],1)
 for x in [-27,-12,13,28]:
  disc('edge',x,-1,34,13,32,5,.53)
  pad('cocoa',x,-3,39,13,29,11,.46)
  disc('cocoa',x,5,51,13,17,27,.56)
  disc('black',x,5,65,10,14,.5,.5)
@piece('bike_dock','Bicycle storage dock','Urban loft',(182,53,117),'teal','prefer-wall','remove cycle',105,cat='Living')
def dock():
 box('oak',0,0,4,180,24,7,1.6)
 for j in [-1,1]:
  x=j*56
  n=48 if hi else 32
  vs=[];fs=[]
  for i in range(n):
   a=tau*i/n
   for u,y in [(31,-1.7),(34,-1.7),(34,1.7),(31,1.7)]:vs.append((x+u*cos(a),y,41+u*sin(a)))
  for i in range(n):
   for l in range(4):
    a=4*i+l;b=4*i+(l+1)%4;fs.append((a,b,(b+4)%(4*n),(a+4)%(4*n)))
  mesh('black',vs,fs)
  for i in range(12):rod('chrome',(x,0,41),(x+32*cos(tau*i/12),0,41+32*sin(tau*i/12)),.27,n=6)
  front('chrome',x,0,41,3,9)
  for y in [-4,4]:rod('ink',(x-15,y,6),(x,y,29),1.4)
 path('teal',[(-56,0,41),(-10,0,39),(41,0,77),(-23,0,80),(-56,0,41)],2.3)
 rod('teal',(-10,0,39),(-23,0,80),2.6)
 rod('chrome',(-23,0,80),(-27,0,95),1.7)
 pad('cocoa',-24,0,96,28,15,7,.64)
 path('ink',[(56,0,41),(41,0,77),(38,0,96),(49,0,102)],2.1)
 rod('ink',(49,-25,102),(49,25,102),1.7)
 for j in [-1,1]:rod('cocoa',(49,14*j,102),(49,26*j,102),2.3)
 front('chrome',-10,-3,39,9,2)
 rod('edge',(-10,-5,39),(-19,-5,29),1.4)
 box('black',-19,-9,29,8,10,2)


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
