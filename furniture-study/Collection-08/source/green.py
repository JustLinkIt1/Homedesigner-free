def planter(k,r,h,z=0):
 turn(k,0,0,[(r*.68,z),(r*.72,z+h*.06),(r,z+h*.9),(r,z+h),(r*.89,z+h),(r*.86,z+h*.83)],28)
 disc('edge',0,0,z+h*.91,r*1.78,r*1.78,h*.045,n=24)
def blade(k,start,a,reach,lift,arch,w,tilt=0,heart=False,n=6):
 x,y,z=start;vs=[];fs=[]
 n=n*2 if hi else n
 for i in range(n+1):
  t=i/n;d=reach*t;u=sin(pi*t)**.65
  if heart:u=(sin(pi*t**.58))**.61
  v=w*max(.007,u)*.5;h=z+lift*t+arch*sin(pi*t)
  for j in [-1,0,1]:
   side=j*v*cos(tilt+t*.3);up=j*v*sin(tilt+t*.3)+abs(j)*v*.23
   vs.append((x+d*cos(a)-side*sin(a),y+d*sin(a)+side*cos(a),h+up))
  if i:
   for j in (0,1):
    q=(i-1)*3+j;fs.append((q,q+3,q+4,q+1))
 fabric(k,vs,fs)
 if hi and w>10:path('moss',vs[1::3],.19)
green=['forest','jadeleaf','moss','evergreen','shoot']
@prop('coral_tulips','Coral market tulips','Dutch modern',(42,37,48),'peony','tulip-vase','dining entry living','blooms facing room',shape='plant')
def bouquet():
 turn('china',0,0,[(6,0),(7,1),(8,7),(9,14),(7,19),(5.4,21),(5.4,24),(4.8,24),(4.7,21)])
 flute('china',[(1,7),(7,8),(14,9),(19,7),(21,5.4)],18,.26)
 for i in range(9):
  a=i*2.4;d=3+1.6*i;x,y=d*cos(a),d*sin(a);z=46-.9*i+sin(i)*3
  rod('moss',(2*cos(a),2*sin(a),21),(x,y,z),.38,n=7)
  blade('sap' if i%2 else 'moss',(2*cos(a),2*sin(a),23),a+.38,11+i,10-i,6+i*.31,5.9,.45)
  for j in range(3):
   b=a+j*tau/3;c=['peony','petal','apricot'][i%3]
   pad(c,x+1.1*cos(b),y+1.1*sin(b),z,2.95,4,6.8,.87,(0,10,degrees(b)),.79)
@prop('citrus_standard','Amalfi lemon standard','Mediterranean',(94,88,161),'moss','fruit-tree','kitchen terrace conservatory','citrus canopy',mode='free',shape='plant')
def citrus():
 planter('clay',23,41)
 for z,r in [(36,24),(31,22.9),(5,17.2)]:rim('clay',0,0,z,r,2.8,2.5)
 rod('nut',(0,0,37),(1,-1,107),2.7,1.3)
 for i in range(16):
  a=i*2.4;r=30-i*.93
  u=Vector((cos(a),sin(a),0));p=Vector((1,-1,78+1.8*i))
  q=Vector((0,0,98+i*3.1))+r*u
  rod('nut',p,q,1.15,.42,8)
  for j in range(9):
   t=j*2.4+a;v=q if j<6 else q*.71+p*.29
   blade(['moss','sap','forest','shoot'][j%4],v,t,13+4*sin(t),12*cos(j*2.16),4,7.8,.4*sin(j),n=4)
  if i%3!=1:
   rod('sap',q,q-Vector((0,0,5)),.25,n=6)
   pad('butter',q.x,q.y,q.z-7,7,7,10,1,soft=1)
@prop('fan_salon','Salon fan palm','Tropical',(143,119,189),'sap','fan-palm','living entry conservatory','open fan crowns',mode='free',shape='plant')
def palm():
 planter('sandstone',27,46)
 for i in range(9):
  a=i*2.4;r=8+4.5*i;z=156-7*i
  x,y=r*cos(a),r*sin(a)
  rod('moss',(6*cos(a),6*sin(a),40),(x,y,z),1.2,.51)
  for j in range(-10,11):
   t=j*.131;l=35+6*cos(4*j+i);tangent=Vector((-sin(a),cos(a),0));u=Vector((cos(a),sin(a),0))
   def tip(b,length):
    return Vector((x,y,z))+length*(tangent*sin(b)+u*(cos(b)*(.22+.065*i))+Vector((0,0,cos(b)*.92))) - Vector((0,0,(length/l)**4*9))
   verts=[(x,y,z),tip(t-.07,l*.65),tip(t,l*.74)+u*1.6,tip(t+.07,l*.65),tip(t,l)]
   fabric(['moss','forest','sap','jadeleaf'][(i+j%2)%4],verts,[(0,1,2),(0,2,3),(1,4,2),(2,4,3)])
@prop('moss_islands','Kokedama garden','Japanese',(53,27,34),'forest','moss-garden','office living bathroom','stone tray',shape='plant')
def mossgarden():
 disc('ink',0,0,1.5,53,27,3,.54,1)
 for i,(x,y,r) in enumerate([(-15,-1,7),(0,3,9),(16,-3,6)]):
  pad('moss',x,y,r+2,r*2,r*2,r*1.85,1,soft=.85)
  for t in (0,.8,1.7,2.5):loop('toffee',x,y,r+2,r*1.02,r*.94,.22,t)
  for j in range(12):
   a=j*2.4
   blade(green[(j+i)%5],(x,y,1.7*r+1),a,4+j*.79,r*2.3-j*1.3,4,3.8,.4)
@prop('sill_herbs','Kitchen herb trough','Farmhouse',(59,22,32),'fern','herb-box','kitchen pantry dining','herbs along width',shape='plant')
def herbs():
 box('oak',0,0,6.2,54,18,12.4,.7);box('edge',0,0,12.4,51,15,.8)
 for x in [-24,24]:
  for z in [3,9]:front('ink',x,-9,z,.51,.28,10)
 for j in range(3):
  for i in range(8):
   a=i*2.4;r=i*.85;x=(j-1)*17+r*cos(a);y=r*sin(a);z=30-i*.99
   rod('moss',((j-1)*17,y/3,12),(x,y,z),.29,n=6)
   for l in range(5):blade(['moss','forest','sap'][j],(x,y,z-2.1*l),a+pi*l,6,3,1,[3.2,1.2,4.7][j],.48,True,4)
@prop('wall_fern','Staghorn on oak','Biophilic',(71,37,80),'moss','mounted-fern','living bathroom conservatory','fronds forward',mode='wall',z=124,shape='wall_art')
def staghorn():
 front('oak',0,1,42,23,4,40);front('nut',0,-1.2,42,18,.73,40)
 pad('fern',0,-6,42,34,14,31,.91,soft=.9)
 for i in range(16):
  j=i%8;x=(j-3.5)*7.3;z=30*cos((j-3.5)*.29)*(1 if i<8 else -1)
  a=atan2(-14,x);r=hypot(14,x)
  blade(green[i%4],(0,-10,42),a,r,z,5,8,.95)
  for side in (-1,1):
   blade(green[i%4],(x*.70,-19.8,42+z*.70+5*sin(pi*.7)),a+.48*side,13,z*.62,3,4,.83)
