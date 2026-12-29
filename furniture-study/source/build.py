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
 if k=='led':
  bs.inputs['Emission Color'].default_value=(1,.61,.27,1)
  bs.inputs['Emission Strength'].default_value=5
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
def bed():
 legs(136,183,12,'nut',0)
 box('nut',0,0,14,160,210,10,3)
 pad('flax',0,0,26,157,207,18,.18)
 pad('cream',0,-24,36,160,162,12,.19)
 pad('fern',0,-69,41,160,55,5,.16)
 for i in [-1,1]:
  pad('cream',i*38,72,42,73,53,16,.45,(0,0,i*3))
  pad('flax',i*34,49,43,64,32,14,.5,(0,0,-i*4))
 for y in [-88,-85,-52,-49]:box('flax',0,y,43.32,149,1,.28,.1)
def bath():
 loft('china',0,0,[(132,51,0),(138,56,1),(143,59,5),(169,74,51),(170,75,54),(169,74,55),(161,66,55),(159,64,54),(158,63,51),(135,47,13),(130,44,10),(120,39,9),(100,30,9)],.60,48)
 disc('chrome',46,0,9.3,6,6,.6)
 disc('ink',46,0,9.65,4,4,.2)
def basin():
 loft('china',0,3,[(25,27,0),(26,28,2),(21,22,10),(16,17,50),(20,21,59),(34,30,64)],.65)
 loft('china',0,0,[(32,29,60),(42,34,62),(59,44,71),(60,45,73),(60,45,74),(59,44,75),(52,33,75,-3),(51,32,74,-3),(43,26,66,-3),(35,22,64,-3),(24,17,63,-3)],.48)
 disc('chrome',0,-3,63.4,5,5,.8)
 rod('chrome',(0,17,75),(0,17,83.5),2)
 box('chrome',0,10,82,3.8,16,2,.75);box('chrome',0,14,84.5,2.6,9,1)
def wc():
 loft('china',0,-7,[(24,39,0,5),(27,41,2,5),(25,39,16,4),(30,43,23,2),(39,50,33),(40,51,39),(39,50,40),(31,41,40),(27,36,34),(14,17,21,4)],.82)
 box('china',0,20,20,29,23,40,4)
 box('china',0,24,55,36,17,36,3)
 box('china',0,24,73.6,37,17,2,1)
 disc('chrome',0,24,74.8,6,4,.4)
 disc('china',0,-8,41.5,38,48,2,.85)
 disc('china',0,-8,44,39,49,2.5,.85)
def lamp():
 turn('gold',0,0,[(8,0),(8,.9),(7.5,1.3)])
 turn('clay',0,0,[(7,1),(7,3),(10,7),(10.7,11),(10.6,14),(10,17),(8,20),(4,24),(3,26),(3,30)])
 rod('gold',(0,0,29),(0,0,49),1.45)
 n=144 if hi else 96
 mesh('cream',[((r+i%2*.67)*cos(tau*i/n),(r+i%2*.67)*sin(tau*i/n),z) for r,z in [(13.33,32),(9,55)] for i in range(n)],[(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)],False)
 for z,r in [(32.3,14),(54.7,9.7)]:loft('flax',0,0,[(2*r,2*r,z-.3),(2*r,2*r,z+.3),(2*r-1,2*r-1,z+.3),(2*r-1,2*r-1,z-.3)],1,48,True)
 pad('cream',0,0,43,8,8,11,1,soft=1)
 for i in range(3):rod('gold',(0,0,38),(12.4*cos(tau*i/3),12.4*sin(tau*i/3),38),.15)

def arc():
 # Three radial bays around a common centre
 for i in [-1,0,1]:
  a=radians(i*24);x=205*sin(a);y=205*cos(a)-187
  for s in [-1,1]:
   rod('nut',(x+s*26,y-20,0),(x+s*26,y-20,13),4)
   rod('nut',(x+s*26,y+20,0),(x+s*26,y+20,13),4)
  pad('rust',x,y,19,88,88,24,.29,(0,0,-24*i))
  pad('rust',194*sin(a),194*cos(a)-187,36,82,70,20,.34,(0,0,-24*i))
  pad('rust',238*sin(a),238*cos(a)-187,52,101,28,65,.4,(-8,0,-24*i))
  if i:pad('cream',x,y+5,57,42,18,40,.48,(-14,i*12,-24*i))
def chaise():
 for s in [-1,1]:
  path('nut',[(s*32,-71,0),(s*32,-55,26),(s*32,55,26),(s*32,69,0)],3)
  rod('nut',(s*32,20,25),(s*32,73,81),3)
 box('nut',0,-24,27,72,109,5,2)
 pad('fern',0,-24,37,77,115,19)
 pad('fern',0,42,59,77,87,20,.34,(51,0,0))
 pad('flax',0,52,87,65,21,13,.64,(51,0,0))
def nests():
 for x,y,z,w,d,k in [(-23,9,44,92,59,'stone'),(38,-13,31,61,46,'nut')]:
  disc(k,x,y,z-2,w,d,4,1,1.1,48)
  for i in range(3):
   a=tau*i/3+(pi if x<0 else 0)
   u=x+cos(a)*w*.29;v=y+sin(a)*d*.29
   rod('nut',(u,v,0),(u,v,z-4),5.4,6.6,24)
def console():
 legs(128,29,19)
 for z in [20,62]:box('nut',0,0,z,154,44,4,1)
 for x in [-75,-28,28,75]:box('nut',x,0,41,3,43,39)
 box('edge',0,21,41,149,2,39)
 for i in [-1,1]:
  box('nut',i*51,-20,41,43,3,37)
  for j in range(14):box('oak',i*51+3*j-19.5,-22,41,2,1.6,36,.75)
  rod('gold',(i*34,-24,34),(i*34,-24,48),.8)
  for z in [34,48]:rod('gold',(i*34,-24,z),(i*34,-21,z),.7)
 for j in range(19):box(['coal','cream','rust','fern','edge'][j%5],-23+j*1.35,-1,38,1.25,32,32,.1)
 box('ink',35,0,66,46,34,4,1)
 disc('coal',31,0,68.6,30,30,1.2);disc('honey',31,0,69.3,9,9,.3)
 path('chrome',[(53,12,68),(53,12,71),(51,-7,71),(47,-10,69)],.55)
def cheval():
 for i in [-1,1]:
  box('nut',i*33,0,3,6,48,6,2)
  box('nut',i*33,0,57,4,5,108,1)
  rod('gold',(i*28,0,94),(i*37,0,94),2)
 box('nut',0,0,14,66,4,5)
 for k,y,w,h,d in [('nut',0,60,158,5),('gold',-2.5,56,154,1),('mirror',-3,54,152,.7)]:
  loft(k,0,y,[(w,h,94-d/2),(w,h,94+d/2)],.57,48,False,(84,0,0),94)
def entry():
 for i in [-1,1]:box('oak',i*56,0,21,4,38,42,1)
 box('oak',0,0,40,124,42,4,1)
 for j in range(7):box('nut',0,-15+j*5,10,110,3.8,2)
 pad('teal',-16,0,46,89,41,10,.21)
 for x in [30,60]:box('oak',x,0,44,2,40,5)
 for y in [-19,19]:box('oak',45,y,44,30,2,5)
def cart():
 for i in [-1,1]:
  for j in [-1,1]:
   x=34*i;y=19*j
   rod('gold',(x,y,5),(x,y,83),1.25)
   rod('ink',(x-1.6,y,5),(x+1.6,y,5),5,n=24)
   rod('gold',(x-2,y,5),(x+2,y,5),2)
  rod('gold',(34*i,-19,83),(34*i,19,83),1.25)
 for z in [15,72]:
  box('nut',0,0,z,71,41,3,1)
  for i in [-1,1]:
   rod('gold',(-34,19*i,z+6),(34,19*i,z+6),.75)
   rod('gold',(34*i,-19,z+6),(34*i,19,z+6),.75)
def valet():
 disc('nut',0,0,2,45,34,4,.63)
 for i in [-1,1]:
  rod('gold',(i*15,-10,4),(i*15,-10,88),1.1)
  rod('nut',(i*9,8,4),(i*9,8,111),1.8)
 rod('nut',(-21,-10,88),(21,-10,88),2)
 n=20 if hi else 12
 steps=24 if hi else 12
 vs=[];fs=[]
 for j in range(steps+1):
  x=50*j/steps-25
  slope=-12*x/625
  up=Vector((-slope,0,1)).normalized()
  for i in range(n):
   vs.append(Vector((x,8,112-6*(x/25)**2))+2.3*(up*sin(tau*i/n)+Vector((0,cos(tau*i/n),0))))
   a=j*n+i;b=j*n+(i+1)%n
   if j<steps:fs.append((a,b,b+n,a+n))
 fs.extend([tuple(reversed(range(n))),tuple(range(n*steps,n*(steps+1)))])
 rail=mesh('nut',vs,fs)
 for f in rail.data.polygons[-2:]:f.use_smooth=False
 disc('oak',0,5,95,34,20,3,.52)
def bureau():
 legs(98,43,73,'oak',5)
 box('oak',0,0,74,116,62,4,1)
 box('nut',0,29,88,116,3,26)
 for x in [-56,-10,56]:box('oak',x,18,88,3,22,25)
 box('oak',0,18,101,116,25,3)
 for z in [82,94]:
  box('teal',-33,16,z,42,21,11)
  rod('gold',(-33,4,z),(-33,7,z),1.7)
 for x in [24,31,38,45]:box('nut',x,18,88,1.4,20,24)
 box('fern',0,-12,76.3,75,31,.6)
def divider():
 for i in [-1,0,1]:
  a=radians(27 if i else -27);cx=i*48*cos(a)
  def slat(k,x,z,w,d,h):box(k,cx+x*cos(a),x*sin(a),z,w,d,h,.65,(0,0,degrees(a)))
  for x in [-22.5,22.5]:slat('nut',x,87,3,4,174)
  for z in [10,72,172]:slat('nut',0,z,43,4,4)
  slat('teal',0,41,42,2,58)
  for x in range(-18,19,4):slat('oak',x,122,1.6,2.4,97)
def booth():
 box('edge',0,0,6,161,51,12,1)
 box('oak',0,0,22,172,60,23,2)
 box('nut',0,26,57,172,7,67,2)
 pad('flax',0,-5,40,174,55,15,.2)
 for j in range(12):pad('teal',-79.2+14.4*j,17,66,14.7,16,52,.51,(-8,0,0))
 for x in [-43,43]:
  box('nut',x,-30,22,83,1,19)
  box('gold',x,-31,26,17,2,1)
items=[
('bed_double','Platform double','Bedroom','bed',bed,(160,210,50)),
('bathtub','Oval bath','Bathroom','bathtub',bath,(170,75,55)),
('sink','Pedestal basin','Bathroom','sink',basin,(60,45,85)),
('toilet','Skirted toilet','Bathroom','toilet',wc,(40,65,75)),
('table_lamp','Pleated lamp','Lighting','desk_lamp',lamp,(28,28,55)),
('arc_settee','Arc conversation sofa','Living','sofa',arc,(248,121,84)),
('reading_chaise','Reading chaise','Living','chair',chaise,(77,158,99)),
('nesting_ovals','Nested oval tables','Living','table',nests,(138,75,44)),
('vinyl_console','Record player console','Living','box',console,(154,47,72)),
('cheval_mirror','Pivot mirror','Decor','mirror',cheval,(74,48,173)),
('hall_bench','Shoe bench with tray','Living','sofa',entry,(124,42,51)),
('drinks_cart','Serving trolley','Living','shelf',cart,(72,48,85)),
('suit_valet','Suit valet','Bedroom','box',valet,(52,34,115)),
('letter_bureau','Correspondence desk','Office','table',bureau,(116,62,103)),
('folding_screen','Slatted folding screen','Living','box',divider,(129,26,174)),
('channel_banquette','Storage banquette','Living','sofa',booth,(174,62,92))]

palette['led']='ffe8c5'
def panel():
 box('fern',0,1.5,120,100,2,240)
 for z,h in [(52,62),(162,126)]:
  for w,r in [(82,2.4),(73,1.3)]:
   v=h-(82-w)
   for i in [-1,1]:
    box('fern',i*w/2,-.4,z,r,2,v,.55)
    box('fern',0,-.4,z+i*v/2,w+r,2,r,.55)
 for z,h in [(6,12),(90,4),(237,6)]:box('fern',0,0,z,100,5,h,.45)
 box('gold',0,-2.5,90,100,.4,.7)
def flute():
 box('edge',0,2,120,90,2,240)
 for j in range(18):
  x=5*j-42.5
  box('nut',x,-.45,120,3.8,3,240,.85)
 for x in [-35,35]:box('led',x,-.8,120,1,1,235,.2)
def wardrobe():
 box('edge',0,28.5,120,238,2,221)
 for x in [-118,-40,40,118]:box('nut',x,0,120.5,4,60,223)
 for z in [5,236]:box('nut',0,0,z,240,60,8)
 for i in [-1,1]:
  for j in [-1,1]:
   x=79*i+18.5*j
   box('teal',x,-29,120,36.4,3,223)
   box('gold',79*i+4*j,-31.2,110,1.4,2,93)
 for z in [21,47,73]:
  box('nut',0,-2,z,75,54,25)
  box('gold',0,-30,z,26,2,1.3)
 for z in [87,185,231]:
  box('oak',0,0,z,76,58,3)
  box('led',0,-25,z-1.9,74,2,.8)
 rod('gold',(-39,0,175),(39,0,175),1.6)
 for x in [-24,-8,8,24]:
  rod('gold',(x,0,175),(x,0,167),.5)
  path('oak',[(x,-21,159),(x,0,168),(x,21,159),(x,-21,159)],1)
 for z in [192,200,208]:pad('cream' if z!=200 else 'flax',0,0,z,55,43,9,.25)
 for x in [-36,36]:box('led',x,-24,133,1,1,88)
def vitrine():
 box('edge',0,18,115,100,3,222)
 for x in [-52,52]:box('nut',x,0,116,4,40,220)
 for z in [4,70,111,152,193,228]:
  box('nut',0,0,z,108 if z in (4,228) else 100,40,4)
  if z>70:box('led',0,-16,z-2.5,98,1.8,1)
 for x in [-25,25]:
  box('nut',x,-18,37,49,4,61)
  box('gold',x/5,-21,40,1.6,2,28)
 for x,z,k in [(-26,72,'stone'),(19,113,'clay'),(-18,154,'cream'),(16,195,'teal')]:
  turn(k,x,0,[(6,z),(11,z+5),(12,z+12),(10,z+16),(4,z+23),(4,z+27),(3,z+27),(3,z+21)])
  for i in range(3):box(['flax','fern','edge'][i],-x,0,z+2+i*4,32+i,25,4)
def hung():
 box('stone',0,26,58,59,16,116,1)
 box('nut',0,26,117,60,18,3,.6)
 box('ink',0,17,93,24,1.7,14,.8)
 for x,r in [(-4,3.5),(4,2.5)]:rod('gold',(x,16,93),(x,15.5,93),r,n=28)
 loft('china',0,-8,[(24,35,13,9),(30,40,16,7),(36,52,30),(38,54,38),(37,53,40),(29,42,40),(25,35,30)],.69)
 disc('china',0,-8,41.5,37,53,2,.7)
 disc('china',0,-8,44,38,53,2.6,.7)
def sconce():
 rod('gold',(0,3,27),(0,6,27),7,n=36)
 rod('gold',(0,-3,27),(0,4,27),2)
 rod('led',(0,-3,2),(0,-3,52),3,n=32)
 for z in [1,27,53]:disc('gold',0,-3,z,7,7,2)
def halo():
 disc('gold',0,0,73,18,18,4)
 for r,z in [(43,19),(28,1)]:
  for k,h in [('led',z),('gold',z+1.8)]:
   loft(k,0,0,[(2*r,2*r,h-1),(2*r,2*r,h+1),(2*r-5,2*r-5,h+1),(2*r-5,2*r-5,h-1)],1,56,True)
  for j in range(3):
   a=j*tau/3+z*.1;rod('ink',((r-1)*cos(a),(r-1)*sin(a),z+2),(6*cos(a),6*sin(a),72),.16)
def vanity():
 box('nut',0,0,22,118,48,42,1)
 for x in [-29,29]:
  for z in [12,32]:box('nut',x,-24,z,57,3,19,.7)
  for j in range(14):box('oak',x+j*4-26,-26,22,3,2,39,1)
  box('gold',x,-27,34,27,1.5,1)
 box('led',0,-20,.5,112,2,1)
 box('stone',0,0,45,120,54,4,1)
 loft('china',0,-4,[(39,25,47),(47,30,50),(56,36,59),(53,33,59),(44,27,51),(33,20,49)],.8)
 disc('chrome',0,-4,49.4,6,6,.8)
 rod('gold',(0,19,47),(0,19,68),1.9)
 box('gold',0,10,67,3,20,2,.5)
items.extend([
('salon_panel','Moulded wall panel','Decor','box',panel,(100,5,240)),
('reed_panel','Linear light panel','Decor','box',flute,(90,5,240)),
('dressing_wall','Illuminated fitted wardrobe','Bedroom','box',wardrobe,(240,63,240)),
('gallery_cupboard','Illuminated display cupboard','Living','bookshelf',vitrine,(108,42,230)),
('concealed_wc','Wall-hung toilet and cistern','Bathroom','toilet',hung,(60,70,119)),
('opal_sconce','Brass baton sconce','Lighting','sconce',sconce,(14,13,54)),
('orbit_pendant','Double halo pendant','Lighting','pendant',halo,(86,86,75)),
('floating_vanity','Underlit fluted vanity','Bathroom','vanity',vanity,(120,55,68))])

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
 entry['color']='#'+palette[['flax','china','china','china','clay','rust','fern','stone','nut','nut','oak','nut','nut','oak','teal','teal','fern','nut','teal','nut','stone','gold','gold','oak'][index]]
 if key in ['salon_panel','reed_panel','opal_sconce','floating_vanity']:
  entry.update(placement='wall',mountY={'opal_sconce':135,'floating_vanity':28}.get(key,0))
 if key=='table_lamp':entry.update(placement='surface')
 catalog['overrides' if index<5 else 'entries'].append(entry)
(P/'catalog.json').write_text(json.dumps(catalog,indent=2))
with (P/'measurements.csv').open('w',newline='') as f:
 w=csv.DictWriter(f,fieldnames=rows[0]);w.writeheader();w.writerows(rows)


