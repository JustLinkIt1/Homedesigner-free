@prop('orbit_mobile','Balancing table mobile','Mid-century',(45,20,48),'ink','kinetic-sculpture','living office entry')
def mobile():
 turn('stone',0,0,[(7,0),(7,1),(5,7),(4,8)])
 rod('ink',(0,0,7),(0,0,37),.42)
 path('gold',[(-18,1,29),(-10,1,35),(0,0,37),(10,1,39),(19,3,44)],.34)
 pad('rust',-17,1,27,11,2,15,.92,(0,27,-16))
 pad('coal',17,3,43,12,2,8,1,(0,-32,23))
 rod('gold',(7,.8,38),(7,-1,24),.24)
 rod('gold',(-1,-3,27),(17,0,21),.28)
 pad('ochre',15,-.3,20,10,1,10,1)
 pad('teal',0,-2.8,27,6,1,6,1)
@prop('arch_clock','Arched mantel clock','Art Deco',(24,10,29),'burl','clock','living bedroom office')
def clock():
 box('edge',0,0,2,24,10,4,1)
 box('burl',0,0,10,21,8,15,.25)
 front('burl',0,0,17,10.5,8,40)
 for k,y,r in [('gold',-4,9),('cream',-4.5,8.35)]:front(k,0,y,17,r,.7,40)
 for i in range(12):
  a=i*pi/6
  box('edge',7*sin(a),-5,17+7*cos(a),.28,.25,1.3,0,(0,30*i,0))
 rod('coal',(0,-5.3,17),(5.4,-5.3,20),.22)
 rod('coal',(0,-5.3,17),(-3.7,-5.3,19.5),.35)
 front('gold',0,-5.55,17,.6,.35)
@prop('vanity_ritual','Perfume and fluted tray','Boutique hotel',(32,19,18),'rose','vanity-tray','bedroom dressing-room bathroom')
def perfume():
 disc('stone',0,0,1,32,19,2,.61)
 for x,y,r,h,k in [(-8,2,4.7,12,'petal'),(3,3,3,15,'sloe'),(9,-3,3.8,7,'china')]:
  turn(k,x,y,[(r*.9,2),(r,3),(r,h-1),(r*.5,h),(r*.32,h+1)])
  disc('gold',x,y,h+1,r*.97,r*.97,1.9)
  disc('coal',x,y,h+2.6,r*1.35,r*1.35,1.8,.5)
  for i in range(14):
   a=tau*i/14
   rod(k,(x+r*cos(a),y+r*sin(a),3),(x+r*cos(a),y+r*sin(a),h-1),.2,n=6)
 box('ivory',-8,-2.85,7,5,.3,4,.14)
@prop('iris_bowl','Iris footed bowl','Organic modern',(38,38,16),'ivory','centrepiece','dining entry living','radial centrepiece')
def iris():
 turn('tobacco',0,0,[(8,0),(9,1),(5,4),(5,7)])
 n=112 if hi else 64
 vs=[];fs=[]
 for j,(r,z,a) in enumerate([(4,6,0),(9,6.6,.2),(16,11,.8),(18,15,1),(17,15,1),(15,12,.8),(9,8,.2),(.1,7.5,0)]):
  for i in range(n):
   t=tau*i/n;d=r+a*cos(8*t)
   vs.append((d*cos(t),d*sin(t),z+1.4*a*cos(8*t)))
   if j:
    u=(j-1)*n+i;v=(j-1)*n+(i+1)%n;fs.append((u,v,v+n,u+n))
 fs.append(tuple(range(n*7,n*8)))
 mesh('ivory',vs,fs)
@prop('lacquer_catchall','Lacquer valet tray and keys','Collected',(25,20,5),'wine','catchall','entry bedroom office')
def keys():
 disc('wine',0,0,1.5,25,20,3,.37,1)
 disc('gold',0,0,3,24,19,.35,.37)
 disc('cocoa',0,0,3.3,22,17,.45,.37)
 rim('chrome',-5,1,3.65,2.1,.4,.35)
 for j in [-1,1]:
  rod('gold',(-3,1,4),(4,1+j*3,4),.45,n=8)
  for x in [2,3.4]:box('gold',x,1+j*(x+3)*.43,4,.65,1.8,.6,.1,(0,0,j*20))
 pad('coal',-5,4,4.2,3.6,4.4,1.2,.46)
@prop('woven_magazines','Rush magazine sling','Warm modern',(44,28,40),'oak','magazine-holder','living bedroom office','open top',mode='free')
def magazines():
 for i in [-1,1]:
  for j in [-1,1]:rod('nut',(20*i,-12*j,1),(20*i,12*j,38),1)
  axle('nut',0,i*12,38,1.3,42)
  axle('nut',0,i*12,1,1,42)
  front('gold',20*i,-.6,19,1,1)
 for j in [-1,1]:
  box('flax',0,7*j,22,38,1,32,.4,(-18*j,0,0))
  for x in range(-18,19,3):rod('oak',(x,2.6*j,7),(x,12.7*j,37),.38,n=7)
 box('flax',0,0,7,38,6,2)
 for i,k in enumerate(['teal','rust','linen','denim']):
  box(k,(i%2-.5)*7,i*2-3,23,26,1.7,31,.45,(-7*(i-1),0,0))
