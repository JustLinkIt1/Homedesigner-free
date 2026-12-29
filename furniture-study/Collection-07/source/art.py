# Flat works have a separate mount, backing board and mitre surround.
def picture(k,w,h,y,z):
 mesh('print_'+k,[(-w/2,y,z-h/2),(w/2,y,z-h/2),(w/2,y,z+h/2),(-w/2,y,z+h/2)],[(0,1,2,3)],False)
def framed(k,w,h,border,trim,mount='ivory'):
 box(mount,0,0,h/2,w-2,1.8,h-2,.2)
 picture(k,w-border*2,h-border*2,-1,h/2)
 frame(0,-.8,h/2,w,h,trim,2.4)
 frame(0,-1.13,h/2,w-4.8,h-4.8,'gold',.5)
@prop('art_vessels','Pears and lapis','Modern still life',(72,4,91),'lapis','framed-print','kitchen dining living','portrait print',mode='wall',z=105,shape='wall_art')
def vessels():framed('vessels',72,91,9,'nut')
@prop('art_estuary','Last light on the inlet','Japandi',(164,4,84),'sage','landscape','bedroom living office','panoramic scene',mode='wall',z=118,shape='wall_art')
def inlet():framed('estuary',164,84,3,'edge')
@prop('art_frond','Indigo herbarium','Botanical',(68,4,103),'indigo','botanical-print','bathroom office bedroom','upright frond',mode='wall',z=98,shape='wall_art')
def frond():framed('frond',68,103,7,'oak','sandstone')
@prop('art_tapestry','Woven archways','Folk modern',(112,5,129),'rust','wall-hanging','living entry bedroom','tassels below',mode='wall',z=91,shape='wall_art')
def hanging():
 axle('nut',0,0,127,1.45,112)
 for i in range(-4,5):box('flax',i*11,0,123,6,3.3,9,.65)
 box('flax',0,0,66,100,.88,108,.3)
 picture('tapestry',99.6,107,-.5,66)
 for i in range(49):
  x=2*i-48
  rod('flax',(x,0,12),(x+.42*sin(i),-.3,1+sin(i*1.9)),.73,.9,7)
  if i%4==0:rod('rust',(x,-.4,11),(x,-.62,4),.45,n=6)
@prop('art_folds','Porcelain tide relief','Sculptural minimal',(128,10,89),'ivory','relief-panel','entry dining office','convex fins out',mode='wall',z=112,shape='wall_art')
def relief():
 box('flax',0,0,44.5,127,2,88,.3)
 frame(0,-1,44.5,128,89,'oak',2)
 for i in range(6):
  for j in range(4):
   x,z=19.5*(i-2.5),44.5+19.5*(j-1.5)
   a=.83*i+j*1.05
   n=32 if hi else 20
   for half in [0,1]:
    vs=[];phi=a+pi*half
    for layer in [0,1]:
     for t in range(n+1):
      b=t*pi/n;u,v=9.25*cos(b),.4+9.25*sin(b)
      vs.append((x+u*cos(phi)-v*sin(phi),-.9-layer*(6.9-.53*v),z+u*sin(phi)+v*cos(phi)))
    m=n+1
    mesh('sandstone' if half else 'ivory',vs,[list(reversed(range(m))),list(range(m,2*m))]+[(l,(l+1)%m,(l+1)%m+m,l+m) for l in range(m)],False)
@prop('art_eclipse','Eclipse wall assemblage','Mid-century',(147,9,92),'gold','wall-sculpture','dining entry living','patinated discs out',mode='wall',z=107,shape='wall_art')
def eclipse():
 for a,b in [((-66,0,30),(64,0,54)),((-43,0,64),(41,0,17)),((-14,0,21),(33,0,77))]:rod('bronze',a,b,1)
 for x,z,r,k,y in [(-50,30,22,'teal',-1),(-32,62,18,'gold',-2),(-15,36,13,'rust',-4),(8,52,24,'nut',-1.4),(32,76,15,'gold',-4),(42,28,21,'teal',-3),(60,51,13,'cocoa',-5)]:
  front(k,x,y,z,r,1.4,44)
  loop('gold',x,y-.78,z,r-.5,r-.5,.48)
  if k=='gold':
   for rr in range(3,r-1,3):loop('bronze',x,y-.76,z,rr,rr,.15)
 loop('gold',-5,-6,25,24,24,.9)
 loop('gold',37,-6,50,27,27,.85)
