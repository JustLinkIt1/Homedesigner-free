def track(w,h,k='gold',r=1.5):
 axle(k,0,0,h,r,w-5)
 for j in [-1,1]:
  axle(k,j*(w*.5-3),0,h,r*1.7,4)
  rod(k,(j*(w*.5-10),0,h),(j*(w*.5-10),6,h),r*.78)
def curtain(x,y,z,w,h,folds,k,edge=None,width=4,tie=0,scallop=0,stripe=False,flare=.12):
 # A draped grid with a gently varying wave, relaxed hem and optional gathered waist.
 nx=folds*(12 if hi else 8);ny=20 if hi else 10
 vs=[];fs=[];bands=[]
 for j in range(ny+1):
  t=j/ny;g=exp(-((t-.4)/.2)**2)
  for i in range(nx+1):
   u=i/nx;ph=tau*(u*folds+.05*sin(11*u+3*t))
   f=(1+flare*(1-t))*(1-abs(tie)*.66*g)
   X=x+(u-.5)*w*f+tie*w*.28*g
   Y=y+width*(sin(ph)+.12*sin(2*ph))*(1-abs(tie)*.6*g)+.9*cos(5*t+7*u)
   Z=z+t*h+(1-t)**4*(scallop*(.5+.5*cos(ph))+.58*cos(ph*2))
   vs.append((X,Y,Z))
   if i and j:
    a=(j-1)*(nx+1)+i-1;fs.append((a,a+1,a+nx+2,a+nx+1))
    bands.append((i-1)*folds*3//nx%2 if stripe else int(i<=2 or i>nx-2))
 ob=fabric(k,vs,fs)
 if edge:
  ob.data.materials.append(mat(edge))
  for face,b in zip(ob.data.polygons,bands):face.material_index=b
 if tie:
  a=x+tie*w*.28
  disc('gold',a,y,z+h*.4,w*.42,width*1.7,4,.43)
  cord=a-tie*w*.19
  path('gold',[(cord,y-1,z+h*.4),(cord-2,y-5,z+h*.36),(cord+1,y-6,z+h*.32)],.61)
  turn('gold',cord+1,y-6,[(3,z+h*.32-10),(1,z+h*.32),(1.6,z+h*.32+2)],14)
@prop('drape_suite','Velvet and voile pair','Hotel contemporary',(268,22,248),'cocoa','layered-curtain','living bedroom','sheer behind open panels',mode='wall',z=2,shape='curtains')
def suite():
 track(268,247,'ink')
 curtain(0,4,4,247,242,22,'sheer',width=2.9,flare=0)
 for j in [-1,1]:curtain(98*j,-6,0,52,247,5,'cocoa','flax',4.4)
@prop('drape_cafe','Ticking cafe curtain','Country cottage',(138,10,78),'denim','cafe-curtain','kitchen bathroom utility','lower window privacy',mode='wall',z=97,shape='curtains')
def cafe():
 track(138,77,'gold',1.05)
 for i in [-1,1]:curtain(32*i,-1,0,60,77,6,'cream','denim',2.4,scallop=5,stripe=True,flare=.045)
@prop('drape_portiere','Tassel door portiere','English country',(126,17,232),'wine','door-curtain','entry living dining','stacked to left',mode='wall',z=2,shape='curtains')
def portiere():
 track(126,231)
 curtain(-23,-2,0,71,231,7,'wine','ochre',5,-1)
@prop('drape_roman','Bound Roman shade','Tailored',(148,10,119),'flax','roman-shade','office kitchen bedroom','folded lower edge',mode='wall',z=116,shape='curtains')
def shade():
 box('oak',0,2,117,148,5,4)
 for j in range(6):
  z=18*j;h=25 if j<5 else 28
  vs=[];fs=[]
  for t in range(9):
   v=t/8
   for i,x in enumerate([-73,-68,68,73]):
    vs.append((x,1-7*exp(-((v-.14)/.23)**2)-.18*j,z+v*h))
    if i and t:
     a=4*(t-1)+i-1;fs.append((a,a+1,a+5,a+4))
  ob=fabric('flax',vs,fs);ob.data.materials.append(mat('teal'))
  for i,f in enumerate(ob.data.polygons):f.material_index=int(i%3!=1)
 axle('teal',0,-4,1,1.3,146)
@prop('drape_sage','Sage gathered drapery','Modern classic',(234,19,244),'fern','tieback-curtain','living dining bedroom','paired tiebacks',mode='wall',z=2,shape='curtains')
def sage():
 track(234,243,'gold')
 for s in [-1,1]:curtain(63*s,-3,0,89,243,7,'fern','cream',5,s)
@prop('drape_pelmet','Shell valance and linen','Coastal',(188,22,218),'rose','valance-curtain','nursery bedroom playroom','open with scalloped pelmet',mode='wall',z=3,shape='curtains')
def shell():
 box('oak',0,2,214,186,9,5)
 for j in [-1,1]:curtain(j*64,1,0,45,213,5,'cream','rose',3.7)
 curtain(0,-9,180,188,38,10,'rose',width=2.1,scallop=12,flare=0)
