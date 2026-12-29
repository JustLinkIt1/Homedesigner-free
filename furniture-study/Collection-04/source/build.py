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
  group=['Salon','Dining','Leisure','Terrace'][len(items)//8]
  items.append((key,name,cat or {'Salon':'Living','Dining':'Dining','Leisure':'Living','Terrace':'Outdoor'}[group],shape,fn,dims))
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
@piece('truffle_pit','Truffle channel pit sofa','1970s revival',(278,119,76),'cocoa','free','seat',90,'sofa')
def pit():
 disc('edge',0,0,5,253,99,10,.22)
 for i in range(-4,5):
  x=27*i
  pad('cocoa',x,-9,24,28,101,36,.26)
  pad('cocoa',x,39,43,28,39,66,.31,(-8,0,0))
 for j in [-1,1]:
  pad('cocoa',130*j,0,33,26,118,57,.29)
  cushion(j*92,10,57,'rust' if j==1 else 'flax',j*18,39)
@piece('pear_swivel','Pear swivel tub','Soft modern',(91,88,82),'lichen','free','seat',65,'chair')
def pear():
 disc('gold',0,0,6,56,56,12)
 pad('lichen',0,0,24,89,85,34,.86)
 barrel('lichen',0,-5,24,31,57,13,113,4)
 pad('lichen',0,-9,40,67,65,16,.86)
 cushion(0,12,58,'cream',0,34)
@piece('pavilion_settee','Pavilion skirted settee','English country',(164,86,88),'denim','prefer-wall','seat',75,'sofa')
def skirt():
 box('denim',0,0,16,158,78,30,3)
 for i in range(-8,9):
  x=i*9.3
  box('denim',x,-39,16,9.5,4,30,1,(4,0,0))
  box('cream',x,-41.7,7,9.32,.7,1,.1)
 for j in [-1,1]:
  box('denim',j*72,0,45,17,82,39,7)
  pad('denim',j*31,-7,38,62,68,17)
  pad('denim',j*35,29,57,74,25,60,.31,(-8,0,0))
  cushion(j*43,4,61,'rose',j*24,35)
 rod('flax',(-78,-41,30),(78,-41,30),1.1)
@piece('loop_sling','Loop chrome sling chair','Bauhaus',(74,83,79),'rust','free','seat',75,'chair')
def sling():
 for j in [-1,1]:
  x=j*34
  path('chrome',[(x,37,2),(x,-29,2),(x,-36,8),(x,-36,54),(x,-31,59),(x,24,59),(x,29,54),(x,29,40),(x,-34,40)],1.65)
  box('edge',x,-3,61,6,45,3,1)
  rod('chrome',(x,15,37),(x,34,78),1.5)
 for y,z in [(36,2),(-34,40),(33,75),(20,38)]:rod('chrome',(-34,y,z),(34,y,z),1.65)
 pad('rust',0,-7,40,66,58,11,.3,(-5,0,0))
 pad('rust',0,24,60,66,10,39,.32,(-23,0,0))
@piece('tripod_nog','Pebble tripod table','Organic modern',(124,86,35),'stone','free','coffee',40,'table')
def tripod():
 for x,y in [(-36,-12),(26,-19),(6,20)]:
  turn('nut',x,y,[(12,0),(13,4),(12,18),(8,29),(10,32)])
 disc('stone',0,0,32,124,86,7,.79,2)
@piece('marquetry_chest','Sunset marquetry credenza','Art Deco',(189,48,80),'burl','prefer-wall','doors',80)
def sunset():
 for i in [-1,1]:
  for j in [-1,1]:rod('gold',(i*80,j*16,0),(i*80,j*16,19),1.8,2.4)
 box('edge',0,0,48,188,42,61,2)
 box('stone',0,0,79,190,47,3,1)
 for x in [-69,-23,23,69]:
  box('burl',x,-22,48,45.4,4,57,.7)
  for i in range(-3,4):
   a=i*.213;rod('gold',(x,-24,20),(x+31*sin(a),-24,20+31*cos(a)),.32,n=7)
  pad('gold',x,-25,59,5,3,5,1)
@piece('lily_ottoman','Lily petal pouffe','Playful modern',(74,74,43),'rose','free','radial seating',45,'chair')
def lily():
 disc('edge',0,0,3,45,45,6)
 for i in range(8):
  a=tau*i/8
  pad('rose',22*cos(a),22*sin(a),23,32,21,40,.72,(0,0,45*i),.55)
 pad('wine',0,0,24,26,26,39,1)
@piece('oxbow_rug','Oxbow contour carpet','Freeform',(279,193,2),'rust','free','floor accent',0,'rug','Decor')
def carpet():
 n=96 if hi else 56
 def loop(t,z):
  return [(t*136*cos(a)*(1+.12*sin(3*a)),t*94*sin(a)*(1+.19*sin(3*a)+.11*cos(5*a)),z) for a in [tau*i/n for i in range(n)]]
 for i,(t,k) in enumerate([(1,'rust'),(.92,'cream'),(.89,'rust'),(.85,'cream'),(.81,'cocoa'),(.62,'rust'),(.48,'saffron')]):
  mesh(k,loop(t,1.3+i*.1),[tuple(range(n))],False)
 mesh('rust',loop(1,0)+loop(1,1.3),[tuple(reversed(range(n)))]+[(i,(i+1)%n,(i+1)%n+n,n+i) for i in range(n)])

@piece('keel_dining','Twin keel dining table','Japandi',(228,100,75),'oak','free','dine along long edges',95,'table')
def keel():
 disc('oak',0,0,72,228,100,6,.58,2)
 for j in [-1,1]:
  disc('edge',j*60,0,2,36,72,4,.6)
  loft('oak',j*60,0,[(34,70,3),(33,68,9),(23,52,55),(24,53,68),(28,61,70)],.59)
  for i in range(-4,5):rod('edge',(j*60+i*2,-34+abs(i)*.45,3),(j*60+i*1.6,-26+abs(i)*.32,68),.58)
@piece('petal_bistro','Scallop bistro table','Parisian',(86,86,74),'stone','free','radial dining',85,'table')
def bistro():
 foot('ink',0,0,0,70,28)
 for z,r in [(8,12),(55,9),(61,10)]:disc('gold',0,0,z,r*2,r*2,2)
 disc('stone',0,0,72,80,80,4)
 for i in range(16):
  a=tau*i/16
  disc('stone',35*cos(a),35*sin(a),71.95,17,17,3.8,1,.65,16)
@piece('crescent_banquette','Crescent dining booth','Supper club',(190,103,103),'wine','prefer-wall','dine inside curve',105,'sofa')
def booth():
 for i in range(13):
  a=radians((i-6)*13)
  x=sin(a);y=cos(a)


  pad('wine',54*x,54*y,40,19,53,16,.21,(0,0,-degrees(a)))
  pad('wine',85*x,85*y,68,21,19,72,.25,(-7,0,-degrees(a)))
 barrel('wine',0,0,34,81,66,8,84,5)
 barrel('wine',0,0,34,33,12,39,84,0)
 barrel('edge',0,0,0,30,34,51,84,0)
 barrel('gold',0,0,5,29.8,2,51.4,84.2,0)
@piece('rattan_medallion','Medallion cane chair','Colonial revival',(49,55,91),'oak','free','seat',75,'chair')
def cameo():
 legs(35,34,43,'nut',4)
 disc('nut',0,0,43,48,47,5,.65)
 pad('flax',0,-2,47,46,45,7,.6)
 for i in [-1,1]:rod('nut',(17*i,16,40),(14*i,24,76),2,1.8)
 n=40 if hi else 24
 path('nut',[(20*cos(a),24,71+19*sin(a)) for a in [tau*i/n for i in range(n+1)]],1.9)
 for j in range(-8,9):
  x=2*j;v=sqrt(19**2-x*x)
  rod('oak',(x,24.3,71-v),(x,24.3,71+v),.49,n=6)
  rod('oak',(-v,23.7,71+x),(v,23.7,71+x),.46,n=6)
@piece('saddle_counter','Saddle counter perch','Nordic',(46,42,69),'edge','free','seat',68,'chair')
def saddle():
 for i in [-1,1]:
  for j in [-1,1]:rod('edge',(i*20,j*18,0),(i*14,j*12,61),2.1,3)
  rod('edge',(i*18,-16,22),(i*18,16,22),1.6)
  rod('gold',(-18,i*16,22),(18,i*16,22),1.6)
 for i in range(-4,5):
  box('nut',i*5,0,62+i*i*.31,5.6,39-abs(i)*.8,5,1.7,(0,-i*6.2,0))
 pad('rust',0,0,65,33,33,5,.55)
@piece('letterpress_bar','Letterpress cocktail bar','Deco revival',(161,65,110),'teal','free','serve guests',90)
def bar():

 for j in [-1,1]:
  box('teal',j*71,0,54,4,47,108)
  box('gold',j*71,-24,54,4,3,106)
  rod('gold',(j*60,-23,18),(j*60,-39,18),1.5)
 for z in [6,55,97]:box('nut',0,0,z,139,44,4)
 # Room side is -Y. Open shelves face the bartender.
 box('teal',0,-22,54,140,4,104)
 for i in range(-16,17):
  rod('jade',(4*i,-24,6),(4*i,-24,104),2.05,n=9)
 box('gold',0,-25,6,145,3,7)
 rod('gold',(-72,-39,18),(72,-39,18),1.7)
 disc('stone',0,0,108,161,53,5,.3)
@piece('spice_hutch','Spice dresser with plate rack','Modern cottage',(145,49,201),'fern','prefer-wall','drawers',92)
def hutch():
 box('fern',0,0,46,142,43,87,1)
 for x in [-46,0,46]:
  door(x,-22,39,45,60,'fern')
  box('fern',x,-22,79,45,3,16)
  rod('gold',(x,-24,79),(x,-27,79),1.6)
 box('oak',0,0,92,145,50,5)
 box('fern',0,20,147,138,3,105)
 for i in [-1,1]:box('fern',68*i,7,147,3,29,106)
 for z in [129,164,199]:
  box('fern',0,7,z,141,32,3)
  if z<199:
   for x in [-49,-17,17,49]:loft('china',x,-8,[(26,26,z-4),(28,28,z-3),(26,26,z-1),(21,21,z+1),(19,19,z)],1,20,False,(82,0,0),z+16)
   rod('gold',(-68,-7,z+9),(68,-7,z+9),.8)
 for x in [-54,-28,31]:vessel(x,1,94.5,'clay' if x==31 else 'china')
@piece('vine_cellar','Diamond wine rack','Contemporary',(91,37,96),'nut','prefer-wall','bottle access',60)
def cellar():
 carcass(90,36,96)
 for i in [-1,1]:
  for j in range(-2,3):
   a=15*j;box('nut',a*i,0,48+a,1.65,33,(84-abs(a)*2)*sqrt(2),.2,(0,45*-i,0))
 for x,z in [(0,33),(-30,33),(15,48),(0,63),(30,63),(-15,78),(-15,18),(15,18)]:
  rod('jade',(x,13,z),(x,-9,z),4.3)
  rod('jade',(x,-9,z),(x,-14,z),4.3,1.6)
  rod('gold',(x,-14,z),(x,-20,z),1.6)


@piece('pocket_billiards','Walnut billiards table','Clubhouse',(254,142,84),'pool','free','cue space',145,'table')
def billiards():
 for i in [-1,1]:
  for j in [-1,1]:
   x,y=91*i,44*j
   turn('nut',x,y,[(9,0),(10,4),(7,8),(6,24),(12,44),(12,52),(9,56),(11,65)])
   disc('gold',x,y,6,18,18,3)
 box('nut',0,0,66,249,136,18,3)
 box('pool',0,0,76,237,126,5,1)
 for i in [-1,1]:
  box('nut',0,65*i,78,254,12,10,2)
  box('nut',121*i,0,78,12,122,10,2)
  box('pool',0,58*i,79,230,5,5,2)
  box('pool',114*i,0,79,5,115,5,2)
  for j in [-1,0,1]:
   disc('black',j*117,i*61,83,12,12,1,1,.1,18)
  for j in [-3,-2,-1,1,2,3]:disc('chalk',j*29,65*i,83.1,1.8,1.8,.25,1,.08,8)
 for i,(x,y,k) in enumerate([(-56,-10,'china'),(11,28,'black'),(-7,-8,'red'),(42,8,'gold'),(69,-31,'blue'),(92,34,'red')]):
  pad(k,x,y,81.4,5.8,5.8,5.8,1,soft=1)
@piece('fan_croupier','Eight place card table','Speakeasy',(144,144,76),'teal','free','player at each edge',90,'table')
def cards():
 foot('nut',0,0,0,69,42)
 disc('gold',0,0,3,82,82,2)
 def octagon(k,r,z,h):
  pts=[(r*cos(tau*(i+.5)/8),r*sin(tau*(i+.5)/8),zz) for zz in [z,z+h] for i in range(8)]
  mesh(k,pts,[tuple(reversed(range(8))),tuple(range(8,16))]+[(i,(i+1)%8,(i+1)%8+8,i+8) for i in range(8)],False)
 octagon('nut',78,66,7)
 octagon('gold',65,73,.3);octagon('teal',64,73.3,.3)
 for i in range(8):
  a=i*45;u,v=cos(radians(a)),sin(radians(a))
  box('edge',67*u,67*v,74,10,54,4,1.9,(0,0,a))
  disc('gold',67*u,67*v,76,8,8,.35,1,.1,16);disc('black',67*u,67*v,76.25,7,7,.2,1,.04,16)
@piece('ebony_draughts','Inlaid games table','Heritage',(73,73,76),'nut','free','play opposite',85,'table')
def draughts():
 legs(54,54,65,'edge',5)
 box('nut',0,0,67,62,62,10,1)
 box('edge',0,0,73,73,73,4,1)
 box('gold',0,0,75,57,57,.4,.1)
 for i in range(8):
  for j in range(8):
   x,y=(i-3.5)*7,(j-3.5)*7
   stripe('cream' if (i+j)%2 else 'edge',x,y,75.3,7,7)
   if (i+j)%2==0 and j in [0,1,2,5,6,7]:disc('rust' if j<3 else 'flax',x,y,76.1,5,5,1.4,1,.28,14)
@piece('club_football','Table football','Italian modern',(145,131,94),'oak','free','two players opposite',90,'table')
def soccer():
 for i in [-1,1]:
  for j in [-1,1]:box('ink',i*55,j*26,36,7,7,76,.8,(0,-i*9,0))
  box('oak',0,35*i,80,145,5,24)
  box('oak',70*i,0,80,5,66,24)
  box('black',67*i,0,79,2,24,14)
 box('pool',0,0,70,139,68,5)
 stripe('china',0,0,72.55,.6,64)
 rim('china',0,0,72.6,11,.6,.18,24)
 for i,n in enumerate([1,2,3,5,5,3,2,1]):
  x=(i-3.5)*16;j=1 if i in (0,1,3,5) else -1
  rod('chrome',(x,-48,85),(x,48,85),.9)
  rod('black',(x,49*j,85),(x,65*j,85),1.9)
  for a in range(n):
   y=(a-(n-1)/2)*54/n
   box('red' if j==1 else 'china',x,y,82,3,3,15,.55)
   rod('black',(x,y,89),(x,y,93),1.8)
@piece('groove_tower','Studio horn loudspeaker','Hi-fi revival',(38,38,104),'nut','prefer-wall','face listening position',65)
def speaker():
 disc('ink',0,0,4,37,35,8,.23)
 box('nut',0,0,55,38,35,98,1.5)
 box('coal',0,-17.5,55,35,1,94)
 for z,r in [(31,14),(65,12),(90,6)]:
  for k,y,d in [('gold',-18,r+1),('black',-18.7,r),('ink',-19.5,r*.84),('coal',-20.2,r*.66),('gold',-21,r*.29)]:
   rod(k,(0,y+1,z),(0,y,z),d,n=32)
@piece('tube_rack','Valve amp listening rack','Analogue',(66,48,79),'edge','prefer-wall','controls',70)
def tube():
 for x in [-29,29]:
  for y in [-20,20]:rod('gold',(x,y,0),(x,y,62),1.9)
 for z in [6,33,60]:
  box('nut',0,0,z,66,48,4)
  box('ink',0,0,z+8,48,38,12)
  box('chrome',0,-19,z+8,48,2,12)
  for x in [-18,18]:rod('coal',(x,-19,z+8),(x,-22,z+8),3,n=20)
  for x in [-6,6]:
   box('black',x,-20.3,z+8,10,1,7)
   box('paper',x,-20.9,z+8,8,.45,5)
   rod('ink',(x,-21.2,z+6),(x+1,-21.2,z+9),.22,n=6)
 for x in [-15,-5,5,15]:
  disc('gold',x,-6,75,6,6,2)
  turn('paper',x,-6,[(2,76),(2.3,78),(2,82),(1,83)],12)
  turn('glass',x,-6,[(3,76),(3.3,81),(3,83),(.2,84)],16)
@piece('vinyl_browser','Flip-through LP bin','Mid-century',(116,42,86),'oak','prefer-wall','browse sleeve fronts',75)
def recordbin():
 legs(98,29,39,'edge')
 box('oak',0,0,40,116,42,4)
 for x in [-56,-19,19,56]:box('oak',x,0,58,3,42,37)
 box('nut',0,20,63,112,3,44)
 box('oak',0,-20,51,114,3,20)
 for i,x in enumerate([-38,0,38]):
  for j in range(9):box(['rust','teal','saffron','wine','bone','edge','blue','chalk','coal'][(j+i)%9],x,-11+j*3,59+j*.6,32,1,33,.12,(-13,0,0))
  rod('chalk',(x,-9,70),(x,-11,70),5,n=20)
  frame(x,-22,51,12,5,'gold',.7)
@piece('stage_keys','Electric stage keys','Seventies',(134,49,87),'coal','prefer-wall','player and bench',90)
def keys():
 legs(108,29,66,'chrome',8)
 box('coal',0,0,68,133,48,8,3)
 box('black',0,10,79,133,28,15,4)
 for i in [-1,1]:box('nut',i*64,0,75,5,49,18,1.3)
 for n in range(52):
  x=(n-25.5)*2.34
  box('china',x,-14,74,2.27,19,4,.12 if hi else 0)
  if n<51 and n%7 not in (1,4):box('black',x+1.17,-10,77,1.3,11,3,.15 if hi else 0)
 box('chrome',0,-4,81,123,1,4)
 for x in [-56,-50,-44]:rod('ink',(x,-4,81),(x,-6,81),1.5)
 rod('chrome',(0,0,4),(0,0,67),1)
 box('coal',0,-5,2,8,21,4,1)

@piece('double_pool','Riviera pool cabana','Resort',(195,218,216),'cream','free','enter at foot',90,'bed')
def canopy():
 for i in [-1,1]:
  for j in [-1,1]:box('oak',i*94,j*105,106,6,6,212)
  for z in [24,205]:
   box('oak',i*94,0,z,6,209,12)
   box('oak',0,i*105,z,189,6,12)
  pad('cream',i*44,0,38,88,201,18,.19)
  pad('cream',i*44,74,63,88,28,54,.36,(-28,0,0))
  cushion(i*49,43,59,'denim',i*7,36)
  for j in range(4):box('flax',i*91,68+j*9,121,5,11,166,2)
 box('nut',0,0,27,184,207,6)
 for i in range(-8,9):box('cream' if i%2==0 else 'denim',i*11,0,212,11,216,3,.6)
@piece('orchard_swing','Orchard swing seat','Garden retreat',(220,135,202),'fern','free','swing forward',90,'sofa')
def swing():
 for i in [-1,1]:
  for j in [-1,1]:rod('oak',(98*i,j*62,2),(98*i,0,195),5)
  rod('oak',(98*i,-40,78),(98*i,40,78),3)
  for j in [-1,1]:rod('flax',(74*i,j*25,39),(74*i,0,193),1.2)
  box('nut',i*70,0,41,7,67,7)
  box('nut',i*70,0,70,8,66,5,1.3)
  box('nut',i*70,-26,55,5,5,28)
  box('nut',i*70,26,63,5,5,45)
 rod('nut',(-109,0,195),(109,0,195),6)
 for z in range(57,95,9):box('oak',0,26,z,144,6,8)
 box('nut',0,0,40,139,60,6)
 pad('fern',0,-2,49,133,53,13)
 cushion(-41,9,71,'cream',8,34);cushion(39,9,71,'saffron',-6,34)
@piece('teak_rinse','Slatted garden shower','Coastal',(99,105,227),'oak','prefer-wall','step onto tray',78)
def rinse():
 for i in range(-5,6):
  box('oak',i*9,0,5,8,105,6,.45)
  box('oak',i*9,49,114,8,4,220)
 for i in [-1,1]:
  box('edge',0,38*i,1.5,97,5,3)
  box('edge',33*i,52,115,5,4,222)
 path('ink',[(0,40,29),(0,40,207),(0,37,215),(0,-4,215),(0,-4,209)],1.9)
 disc('ink',0,-4,208,29,29,3)
 disc('chrome',0,-4,206.5,27,27,1)
 for z in (55,117,185):rod('ink',(0,40,z),(0,48,z),1.5)
 rod('ink',(-15,37,112),(15,37,112),3)
 box('oak',-29,36,95,29,20,4)
@piece('terracotta_oven','Garden pizza oven','Mediterranean',(147,88,184),'clay','prefer-wall','oven mouth',120)
def oven():
 for i in [-1,1]:box('stone',i*62,0,46,16,80,92,1)
 box('stone',0,0,6,121,80,12,2)
 box('edge',0,35,45,115,6,84)
 for i in range(4):
  for j in range(3):
   x=-42+19*i+6*j;z=21+j*15
   rod('nut',(x,15,z),(x,-28,z),8,n=9)
   rod('oak',(x,-28,z),(x,-29,z),6.5,n=9)
 box('stone',0,0,94,147,88,9,2)
 loft('clay',0,5,[(115,76,98),(116,76,111),(106,69,127),(88,58,139),(54,41,150),(27,27,153)],.7)
 box('coal',0,-34,110,56,6,24)
 rod('black',(0,-32,121),(0,-37,121),28,n=32)
 arch_band('stone',0,-42,121,33,6,23,22)
 box('edge',0,-32,100,77,24,4)
 for x in [-12,0,12]:rod('rust',(x,-37,105),(x+8,-37,105),3)
 turn('ink',0,5,[(10,149),(10,177),(13,178),(13,181),(1,184)])
@piece('cocoon_sun','Woven pod lounger','Bohemian',(106,102,131),'flax','free','seat',82,'chair')
def pod():
 turn('nut',0,0,[(36,0),(37,3),(29,18),(36,30)])
 pad('flax',0,0,36,93,89,21,.85)
 for j in range(-10,11):
  t=j*.19
  path('oak',[(sin(t)*r,cos(t)*r+shift,z) for r,z,shift in [(39,29,0),(50,56,0),(51,84,0),(43,107,0),(28,123,3),(5,130,6)]],1.25)
 for z,r,dy in [(41,44,0),(80,51,0),(111,40,1),(124,26,3)]:rail('nut',0,dy,z,r,109,1.55)
 disc('nut',0,6,130,13,13,3)
 pad('cream',0,-12,48,84,76,18,.81)
 pad('cream',0,22,76,74,22,60,.75,(-12,0,0))
 cushion(4,1,71,'teal',0,35)
@piece('azure_mosaic','Azure mosaic cafe table','Andalusian',(76,76,74),'blue','free','radial dining',85,'table')
def mosaic():
 for i in range(4):
  a=i*pi/2
  path('ink',[(r*cos(a),r*sin(a),z) for r,z in [(29,1),(19,5),(11,19),(8,46),(12,61),(26,71)]],1.6)
 rim('ink',0,0,23,12,2,2)
 disc('ink',0,0,71,76,76,4)
 disc('china',0,0,73,73,73,.8)
 for c,r in [(8,8),(16,17),(24,26),(32,34)]:
  for i in range(c):
   a=tau*i/c;w=4.1 if c==32 else 4.65
   box('blue' if i%2 else 'teal',r*cos(a),r*sin(a),73.52,w,w,.27,0,(0,0,45+degrees(a)))
 disc('saffron',0,0,73.6,7,7,.4,1,.1,12)
@piece('ice_pedestal','Pedestal drinks cooler','Pool club',(58,58,78),'chrome','free','radial service',65)
def cooler():
 foot('ink',0,0,0,48,24)
 loft('chrome',0,0,[(34,34,47),(37,37,48),(57,57,72),(58,58,75),(55,55,75),(34,34,51),(33,33,50)])
 rim('gold',0,0,73,29.3,1,2.4)
 disc('water',0,0,66,48,48,2)
 for j in range(6):
  a=j*pi/3;x,y=cos(a),sin(a)
  rod('jade',(12*x,12*y,60),(17*x,17*y,74),4,3.8)
  rod('jade',(17*x,17*y,74),(19*x,19*y,78),3.8,1.45)
  rod('gold',(19*x,19*y,78),(22*x,22*y,86),1.52)
@piece('potting_station','Greenhouse potting bench','English garden',(146,59,162),'sage','prefer-wall','work surface',85)
def potting():
 for i in [-1,1]:
  box('sage',i*67,24,81,6,6,162)
  box('sage',i*67,-24,44,6,6,88)
  box('sage',i*67,13,143,5,21,5)
  box('sage',i*67,0,19,6,55,5)
 for j in range(-3,4):box('oak',0,j*7,23,144,6,3)
 for z in range(97,161,10):box('sage',0,26,z,138,4,9)
 box('oak',0,0,90,146,59,6);box('oak',0,14,147,144,23,3)
 for x in [-35,35]:
  box('sage',x,0,78,68,51,17)
  rod('gold',(x,-25,78),(x,-29,78),2)
 for x,y,z,r in [(-46,0,25,17),(-10,0,25,14),(12,-4,93,11),(37,0,93,9),(-53,13,148,8),(-34,13,148,7),(-15,13,148,6)]:
  turn('clay',x,y,[(r*.68,z),(r*.93,z+r*1.35),(r,z+r*1.35),(r,z+r*1.6),(r*.87,z+r*1.6),(r*.5,z+2)],16)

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
