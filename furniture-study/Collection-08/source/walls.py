@prop('wall_regulator','Pendulum regulator','Mid-century',(42,12,81),'nut','pendulum-clock','entry dining office','clock face',mode='wall',z=120,shape='wall_art')
def clock():
 box('nut',0,0,35,23,5,70,2)
 box('edge',0,-2.5,26,18,1,45,.4)
 pillar('gold',0,-4,12,53,.62)
 front('gold',0,-5,13,7.5,2,32);front('burl',0,-6,13,5.1,.55)
 front('nut',0,-3,60,21,7,48);front('gold',0,-6.8,60,19.5,1.3,48)
 front('ivory',0,-7.55,60,18,.48,48)
 for i in range(12):
  a=i*pi/6
  box('edge',15*sin(a),-7.9,60+15*cos(a),1 if i%3==0 else .5,.35,3.8 if i%3==0 else 2,.12,(0,30*i,0))
 for x,z in [(-8,66),(12,67)]:rod('ink',(0,-8.6,60),(x,-8.6,z),.7,.35)
 front('gold',0,-8.9,60,1.5,1.4)
@prop('dome_mirror','Cathedral grid mirror','Parisian',(95,6,162),'gold','arched-mirror','entry bedroom living','reflective face',mode='wall',z=56,shape='mirror')
def window():
 def arch(k,r,y,d):
  n=60 if hi else 32
  pts=[(-r,47-r),(r,47-r)]+[(r*cos(i*pi/n),115+r*sin(i*pi/n)) for i in range(n+1)]
  m=len(pts)
  mesh(k,[(x,b,z) for b in [y,y+d] for x,z in pts],[list(range(m)),list(reversed(range(m,m*2)))]+[(i,i+m,m+(i+1)%m,(i+1)%m) for i in range(m)],False)
 arch('gold',47,0,4);arch('mirror',44,-.45,.65)
 for x in [-22,22]:box('gold',x,-.9,59,1.35,1.36,112)
 for z in [40,77,115]:box('gold',0,-.9,z,88,1.36,1.35)
 for a in [pi/4,pi/2,3*pi/4]:rod('gold',(0,-.9,115),(44*cos(a),-.9,115+44*sin(a)),.86)
 for i in range(16):
  a=i*pi/16;b=a+pi/16
  rod('gold',(16*cos(a),-.94,115+16*sin(a)),(16*cos(b),-.94,115+16*sin(b)),.79)
@prop('wall_faience','Cobalt plate arrangement','Mediterranean',(116,7,88),'lapis','plate-wall','kitchen dining pantry','decorated faces',mode='wall',z=125,shape='wall_art')
def majolica():
 for j,(x,z,r) in enumerate([(-40,58,14),(-25,25,17),(0,56,22),(10,15,12),(37,37,17),(39,70,12),(-25,83,10)]):
  front('china',x,0,z,r,2.1,40)
  loop('lapis',x,-1.3,z,r*.95,r*.95,.68)
  loop('lapis',x,-1.32,z,r*.68,r*.68,.4)
  front('butter',x,-1.26,z,r*.19,.68,24)
  n=6 if j%2 else 8
  for i in range(n):
   a=tau*i/n
   rod('lapis' if j%3 else 'teal',(x+r*.23*cos(a),-1.42,z+r*.23*sin(a)),(x+r*.56*cos(a),-1.42,z+r*.56*sin(a)),r*.105,r*.032,7)
   front('lapis',x+.82*r*cos(a+.2),-1.28,z+.82*r*sin(a+.2),r*.05,.48,8)
@prop('wall_novels','Brass rail book ledge','Collected',(123,22,42),'nut','book-ledge','living bedroom office','book spines',mode='wall',z=132,shape='wall_art')
def ledge():
 box('nut',0,0,2,123,22,4)
 for x in [-55,55]:
  pillar('gold',x,-10,2,14,.85)
  box('gold',x,10,20,3,1.8,40)
 axle('gold',0,-10,14,.85,112)
 for j in range(3):
  x=[-50,-14,22][j]
  for i in range(6):
   k=['teal','wine','ivory','denim','rust','butter'][(i+j*3)%6]
   h=23+4*sin(5*i+2*j);w=4+.9*cos(5*i+j);x+=w/2
   box(k,x,.75,4+h/2,w,17,h,.37)
   for z in (8,1+h,h-1):box('gold',x,-7.82,z,w*.81,.18,.46,.08)
   box('bone',x,-7.82,18,w*.66,.17,3.6,.06);x+=w/2+.24
@prop('wall_swifts','Swifts in flight','Organic modern',(142,13,75),'copper','bird-sculpture','entry living bedroom','wing relief',mode='wall',z=125,shape='wall_art')
def birds():
 for j,(x,z,s,a) in enumerate([(-52,17,.81,.19),(-14,38,1.14,.36),(35,61,.81,.28),(23,19,.62,.47),(61,35,.54,.51)]):
  def pt(u,v,y):return (x+s*(u*cos(a)-v*sin(a)),y*s,z+s*(v*cos(a)+u*sin(a)))
  k=['copper','gold','bronze'][j%3]
  outline=[(-26,12),(-9,9),(-2,3),(8,4),(12,1),(18,0),(7,-2),(-1,-6),(-15,-21),(-9,-5),(-13,-3),(-22,-7),(-15,-1),(-23,4),(-9,1)]
  vs=[pt(u,v,-4-abs(v)*.43) for u,v in outline]+[pt(-5,0,-10)]
  mesh(k,vs,[(i,15,(i+1)%15) for i in range(15)],False)
  front('bronze',x,-4*s,z,1.65,8*s)
@prop('wall_weekend','Sunday peg shelf','Nordic',(105,27,79),'oak','entry-organiser','mudroom entry hallway','hooks and bag',mode='wall',z=110,shape='wall_art')
def weekend():
 box('oak',0,0,60,105,4,14);box('oak',0,-8,68,105,21,3.5)
 for x in (-40,-20,0,20,40):
  front('nut',x,-7,61,1.67,12);front('nut',x,-13,61,2.45,1.6)
 for y in [-7,-14]:loop('tobacco',-30,y,44,12,18,1.13)
 pad('flax',-30,-10,19,37,16,36,.22,soft=.19)
 box('tobacco',-30,-18.1,27,12,.8,6,.22)
 for x in [-40,-20]:box('tobacco',x,-18,28,2.3,.7,17)
 for j in range(3):
  x=17+j*4
  pad(['teal','fern','teal'][j],x,-9-j,37+j,7,9,47,.27,(0,-4+j*4,0),.29)
  for i in range(4):pillar('teal',x-2+i,-11-j,8+j,16+j,.53,7)
 disc('clay',27,-7,72,17,17,5);turn('clay',27,-7,[(8,73),(9,76),(9,78),(7.7,78),(7.4,74)])
