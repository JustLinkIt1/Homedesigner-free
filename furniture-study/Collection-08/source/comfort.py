@prop('saffron_pouf','Saffron fringe stool','Maximalist',(54,54,46),'ochre','fringed-ottoman','bedroom living dressing-room','radial skirt',mode='free',shape='ottoman',cat='Living')
def fringe():
 disc('tobacco',0,0,14,47,47,28)
 flute('ochre',[(1,26),(12,25.3),(25,24.8)],81,.56)
 for z in [24,26,28]:rim('fig' if z==26 else 'butter',0,0,z,25.4,1.9,1.8)
 pad('ochre',0,0,37,54,54,19,1,soft=.51)
 rim('fig',0,0,36.8,27.18,1,.6)
 disc('fig',0,0,46,3.8,3.8,.73)
@prop('valance_chair','Skirted slipper chair','English country',(76,84,86),'rose','slipper-chair','living bedroom reading','seat access',mode='free',shape='chair',gap=55,cat='Living')
def slipper():
 box('fig',0,0,13,56,56,26,4)
 n=224 if hi else 128
 vs=[];fs=[]
 for z,s in [(1,1.04),(15,1),(29,.98)]:
  for i in range(n):
   a=tau*i/n;d=s+.026*cos(32*a)
   vs.append((35*d*sp(cos(a),.33),36*d*sp(sin(a),.33),z+.53*sin(16*a)))
   if z!=1:
    p=len(vs)-1;q=p+1 if i<n-1 else p-n+1;fs.append((p-n,q-n,q,p))
 fabric('rose',vs,fs)
 pad('rose',0,28,58,74,19,60,.38,(-14,0,0),.56)
 pad('rose',0,-5,35,75,68,20,.36,soft=.45)
 pad('wine',0,-5,34,75.6,68.6,1.23,.36)
 pad('flax',1,12,56,48,17,26,.42,(-13,0,0),.48)
 for x in [-16,18]:box('wine',x,4.15,56,1.67,1,21,.48,(-13,0,0))
@prop('ticking_stack','Striped floor cushions','Coastal',(76,68,32),'denim','floor-cushion','living playroom reading','grab handles',mode='free',shape='ottoman',cat='Living')
def stack():
 for i,(z,a,k) in enumerate([(8,0,'denim'),(23,-13,'ivory')]):
  pad(k,0,0,z,66,55,17,.26,(0,0,a),.46)
  pad('ivory' if not i else 'denim',0,0,z,66.4,55.4,1,.26,(0,0,a),.3)
  t=radians(a)
  if i:
   for j in range(-4,5):
    vs=[];fs=[]
    for l in range(25):
     for b in (-1,1):
      x=j*6.8+1.15*b;y=26.4*(l/12-1)
      q=max(.001,1-(abs(x)/33)**(2/.26)-(abs(y)/27.5)**(2/.26))
      vs.append((x*cos(t)-y*sin(t),x*sin(t)+y*cos(t),z+8.5*q**(.46/2)+.18))
     if l:fs.append((2*l-2,2*l-1,2*l+1,2*l))
    fabric('denim',vs,fs)
  path('tobacco',[(x*cos(t)-y*sin(t),x*sin(t)+y*cos(t),z) for x,y in [(-8,-27),(-6,-30),(6,-30),(8,-27)]],1.13)
@prop('cove_pet','Oatmeal bolster pet bed','Organic modern',(91,68,24),'flax','pet-bed','living mudroom bedroom','low entry',mode='free',shape='ottoman',gap=35,cat='Living')
def pet():
 pad('flax',0,0,5,90,67,10,.63)
 vs=[];fs=[];n=80 if hi else 48;m=18 if hi else 12
 for i in range(n):
  a=tau*i/n;h=9-6*max(0,-sin(a))**12
  for j in range(m):
   b=tau*j/m
   vs.append(((38+7*cos(b))*sp(cos(a),.72),(26+7*cos(b))*sp(sin(a),.72),6+h*(1+sin(b))))
   p=i*m+j;q=i*m+(j+1)%m;fs.append((p,(p+m)%(m*n),(q+m)%(m*n),q))
 mesh('cream',vs,fs)
 pad('fern',0,1,10,63,40,9,.68)
 pad('rust',15,3,16,15,4,4,.65)
 for x in [8,22]:
  for y in [1,5]:ball(x,y,16,2.6,'rust')
@prop('throw_rail','Blanket ladder','Nordic',(60,38,172),'oak','blanket-ladder','bedroom living bathroom','blankets into room',mode='prefer-wall',shape='box',gap=40,cat='Living')
def ladder():
 for x in [-28,28]:rod('oak',(x,-18,0),(x,16,172),2.1)
 for z in [24,55,86,117,148]:axle('oak',0,z*.198-18,z,1.57,56)
 for z,w,k,h in [(117,42,'teal',55),(55,38,'flax',38)]:
  vs=[];fs=[];n=44 if hi else 26
  for t,(v,u) in enumerate([(4,-29),(3,0),(1,3),(-1,3),(-3,1),(-7,-16),(-12,-h+5),(-13,-h)]):
   for j in range(n+1):
    x=w*(j/n-.5);y=z*.198-18+v+cos(5*tau*j/n+.05*t)*(.44+.08*t)
    vs.append((x,y,z+u+sin(x*.35)*.58))
    if t and j:
     p=len(vs)-1;fs.append((p-n-2,p-n-1,p,p-1))
  fabric(k,vs,fs)
  for j in range(25):
   x=w*(j/24-.5);y=z*.198-31+cos(5*tau*j/24+.35)
   rod(k,(x,y,z-h+sin(x*.35)*.58),(x,y-.5,z-h-6+sin(j)),.38,.69,6)
@prop('spindle_settle','Windsor hall settle','Modern heritage',(143,53,92),'evergreen','spindle-bench','entry dining mudroom','bench access',mode='prefer-wall',shape='sofa',gap=64,cat='Living')
def settle():
 for x in [-1,1]:
  for y in [-1,1]:rod('evergreen',(x*64,y*22,0),(x*57,y*17,41),1.69,2.72)
  rod('evergreen',(x*61,-20,18),(x*61,20,18),1.4)
 axle('evergreen',0,0,18,1.62,124)
 disc('evergreen',0,0,42,142,48,5,.25,1)
 for j in range(-9,10):
  x=7*j;rod('evergreen',(x,19,42),(x,26,90),1,1.59)
 box('evergreen',0,26,89,139,5,8,2.4)
 for x in [-65,65]:
  pillar('evergreen',x,-17,43,64,1.95)
  box('evergreen',x,3,65,6,46,4,1.7)
 pad('flax',0,-3,48,124,39,9,.27)
 pad('rust',40,8,64,35,15,33,.52,(-11,9,0),.51)
