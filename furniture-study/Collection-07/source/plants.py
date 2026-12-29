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
@prop('pothos_cascade','Pothos hanging garden','Biophilic',(60,58,116),'moss','hanging-plant','living kitchen bathroom','trailing vines',mode='ceiling',shape='hung')
def pothos():
 planter('ivory',14,21,59)
 for i in range(3):
  a=tau*i/3;rod('tobacco',(13*cos(a),13*sin(a),69),(0,0,114),.45,n=7)
 disc('gold',0,0,115,7,7,2)
 for i in range(8):
  a=i*2.4;h=37+(i*19)%39;d=16+i%4
  p=(0,0,78)
  for j in range(8):
   t=j/7;v=a+.15*sin(7*t+i);r=d+4*sin(4*t+i)*t
   q=(r*cos(v),r*sin(v),81-t*h+4*sin(5*t))
   rod('jadeleaf',p,q,.39,n=6)
   blade(green[(i+2*j)%5],q,v+(-1)**j*.94,10,-10,2,10,(-1)**j*.47,True,4)
   p=q
 for i in range(11):blade(green[i%4],(0,0,78),i*2.4,19,3,10+i%6,13,.4,True)
@prop('broad_strelitzia','Fan of paradise','Tropical modern',(124,98,204),'jadeleaf','floor-plant','living dining wellness','wide leaf fan',mode='free',shape='plant')
def strelitzia():
 planter('stone',25,46)
 for i in range(11):
  a=i*2.4;h=66+i*8.6;d=23-i*1.5
  p=(d*cos(a),d*sin(a),h)
  rod('jadeleaf',(8*cos(a),8*sin(a),40),p,1.65,.96,n=9)
  blade(green[i%4],p,a,50-i*2.6,-14+i*7.4,16,24+i%3*3,(-1)**i*.46,False,11)
@prop('opal_orchid','Moth orchid in crackle pot','Minimal',(51,38,66),'orchid','flowering-plant','bathroom entry dining','blooms facing room',shape='plant')
def orchid():
 planter('china',10,16)
 for i in range(7):blade(green[i%3],(0,0,15),2.4*i,17+i,1-i,5+i,8)
 for s in [-1,1]:
  path('forest',[(0,0,14),(3*s,0,39),(s*7,0,55+5*s),(s*14,-2,56+5*s),(22*s,-4,51+5*s)],.4)
  for j in range(4):
   x=s*(6+4.8*j);y=-3-j;z=53+5*s+sin(j*1.35)*4
   for i in range(5):
    a=tau*i/5
    pad('orchid',x+2.6*sin(a),y,z+2.6*cos(a),4.4,1.1,5.7,.93,(8,degrees(a),0),.8)
   front('petal',x,y-1,z,1.55,1.5,12);front('ochre',x,y-2,z,.79,.69,9)
@prop('desert_pads','Prickly pear in ribbed clay','Mediterranean',(62,43,117),'sage','cactus','entry living terrace','broad side',mode='free',shape='plant')
def cactus():
 planter('clay',20,31)
 for i in range(27):
  a=i*tau/27;rod('clay',(14*cos(a),14*sin(a),1),(20*cos(a),20*sin(a),30),.9,n=7)
 for x,y,z,w,h,ang in [(0,0,49,22,44,0),(-15,1,69,18,33,-42),(13,-1,76,21,38,27),(-25,0,88,14,24,0),(24,0,98,15,34,13),(5,0,92,13,27,-26)]:
  pad('sage',x,y,z,w,8,h,.95,(0,ang,0),.79)
  a=radians(ang)
  for i in [-1,0,1]:
   for j in [-1,0,1]:
    u=i*w*.24;v=j*h*.25
    front('bone',x+u*cos(a)+v*sin(a),y-3.68,z-u*sin(a)+v*cos(a),.52,1.1,6)
 for x,z in [(-26,100),(24,114),(29,113)]:pad('peach',x,0,z,4,4,7,.82)
@prop('bonsai_cloud','Cloud pruned tabletop pine','Japanese',(65,39,47),'forest','bonsai','office living entry','trunk silhouette',shape='plant')
def pine():
 disc('jade',0,0,5,45,29,9,.48)
 disc('edge',0,0,9,42,26,2,.48)
 path('edge',[(-8,0,8),(-9,0,17),(5,0,25),(-3,0,36),(2,0,42)],3.8)
 for j,(x,y,z,w) in enumerate([(-19,1,23,26),(21,0,31,24),(4,7,28,21),(-12,-3,36,19),(1,0,44,21)]):
  rod('edge',(-4,0,z-8),(x,y,z),1.6,.8)
  for i in range(6):
   a=tau*i/6
   pad(green[(i+j)%3],x+.27*w*cos(a),y+5*sin(a),z+sin(2*a),w*.56,11,7,.81,soft=.85)
@prop('ribbon_blades','Striped snake plant','Desert modern',(51,51,108),'moss','floor-plant','office living bedroom','radial foliage',mode='free',shape='plant')
def snake():
 planter('coal',19,34)
 rim('gold',0,0,30,19.5,1.2,2)
 for i in range(16):
  a=i*2.4;r=13*(1-i/18);x=r*cos(a);y=r*sin(a);h=34+i*2.1+10*sin(i*3)
  vs=[];fs=[]
  for j in range(11):
   t=j/10;b=a+.6*t;d=t*(16-i*.8);w=4.8*(1-t**6)
   for u in [-1,-.82,0,.82,1]:
    vs.append((x+d*cos(a)-u*w*sin(b),y+d*sin(a)+u*w*cos(b),32+t*h+.2*w*abs(u)))
   if j:
    for m in range(4):
     q=(j-1)*5+m;fs.append((q,q+5,q+6,q+1))
  ob=fabric('jadeleaf' if i%2 else 'moss',vs,fs)
  ob.data.materials.append(mat('lime'))
  for j,f in enumerate(ob.data.polygons):f.material_index=int(j%4 in (0,3))
