palette.update(led='fffdf8',white='f9f8f6',grape='a11f58',trim='e4e3e1',shadow='777b7a',soffit='f9f6f1')
def wall(key,title,dims,z,kind,col='china',gap=0):
 return prop('maison_'+key,title,'Contemporary',dims,col,kind,'bathroom','room side',mode='wall',z=z,gap=gap,cat='Bathroom')
@wall('suspendu','Maison / Ceramic WC and dual flush',(37,54,104),9,'wall-hung-toilet',gap=55)
def bowl():
 loft('china',0,0,[(18,25,0,9),(24,34,2,8),(29,43,9,5),(34,49,17,2),(37,54,28),(37,54,30),(36,53,31),(30,40,31,-5),(29,39,30,-5),(29,38,28,-5),(26,33,26,-5),(19,24,17,-2),(10,13,12,2),(9,12,8,2)],.85)
 box('china',0,20,16,30,14,30,5)
 disc('water',0,1.5,12,10,12,.3)
 for i in [-10,10]:
  disc('chrome',i,19,31.6,4,4,1)
  pillar('chrome',i,19,31,34,1)
  axle('chrome',i,19,34,1.25,4)
 # two hinged leaves
 ob=loft('white',0,20,[(33,40,0),(35,43,.5),(35,43,1.7),(34,42,2.4)],.82,32,False,(84,0,0),0)
 for v in ob.data.vertices:v.co.z+=.54
 ob=loft('china',0,17,[(32,40,0),(34,42,.8),(34,42,2),(32,41,2.9),(25,32,2.9),(24,31,2),(24,31,.6),(25,32,0)],.82,32,True,(84,0,0),0)
 for v in ob.data.vertices:v.co.z+=.54
 for x in [-12,12]:
  for z in [45,63]:box('trim',x,16+(z-54)*.105,z,2,1.4,4,.65,(6,0,0))
 box('white',0,26,96,24,1.5,16,.5)
 for x,r in [(-4.2,5),(5.5,3.8)]:
  front('shadow',x,25.2,96,r,.2,48);front('white',x,25,96,r-.17,.35,48)
@wall('lave','Maison / Petite wall basin',(43,33,65),33,'wall-basin',gap=50)
def basin():
 pillar('white',0,-2,0,43,1.95)
 front('white',0,7,5,2,18)
 front('trim',0,15,5,3.2,1)
 for z in [3,11,30]:pillar('white',0,-2,z,z+2,2.34)
 loft('china',0,0,[(9,9,35,-2),(25,18,38,-2),(38,28,42),(43,33,48),(43,33,51),(42,32,52),(39,29,52),(36,21,51,-3.6),(35,20,50,-3.6),(29,16,45,-3),(10,7,42,-2)],.65)
 box('china',0,11.8,48,38,9,8,1.6)
 disc('chrome',0,-2,42.4,5.3,5.3,.5);disc('ink',0,-2,42.7,3,3,.4)
 front('shadow',0,6.6,48,.85,1.5)
 disc('chrome',0,11,52.4,5.7,5.7,.8)
 pillar('chrome',0,11,52,63,2.1,32);pillar('ink',0,11,62.9,63.2,2.03)
 pillar('chrome',0,11,63.2,65,2.1,32)
 rod('chrome',(0,11,60),(0,1,57.8),1.45,1.14,24)
 rod('chrome',(0,11,64),(0,4,63),.65,.5)
 turn('trim',-10,11,[(3,52),(3.1,53),(3.1,59),(2.6,60),(1.2,61),(1.2,62),(.6,62),(.6,64)])
 box('white',-10,10,64,1.5,4,1)
@wall('triptych','Maison / Three mirrors and open shelf',(68,14,76),113,'mirror-cabinet','mirror')
def cabinet():
 box('white',0,6.5,38,68,1,76)
 for x in [-33.4,33.4]:box('white',x,0,38,1.2,14,76,.12)
 for z in [.6,15,75.4]:box('white',0,0,z,68,14,1.2,.12)
 for x,w in [(-25,17.7),(0,31.5),(25,17.7)]:
  box('trim',x,-5.7,45.7,w,1.3,60.3,.1)
  box('mirror',x,-6.8,45.7,w,.45,60.3,.12)
 for x in [9,20]:
  rim('white',x,-.4,1.25,5.3,3.3,10)
  rim('flax',x,-.4,1.25,2.01,.12,10.05)
@wall('lin','Maison / Hand towel and tissue rail',(104,16,61),44,'bathroom-accessories','grape')
def accessories():
 # left end mounted near toilet, right end alongside basin
 box('chrome',-45,7,17,10,2,4)
 box('chrome',-51,0,17,1,15,3)
 axle('chrome',-45,-2,17,1,14)
 axle('white',-45,-2,17,5.5,10)
 box('white',-45,-7.2,14,9.95,.28,6,.06)
 box('chrome',42,6,57,14,1,4)
 box('chrome',42,3,57,19,2,2)
 box('chrome',34,5,57,2,6,2)
 for i in range(7):
  box('grape',35+2.35*i,1+sin(i*3),29+sin(i)*1.6,3.8,3,56,1.4,(2,0,0))
  box('grape',35+2.35*i,3,56,3.8,5.7,6,1.6)
@wall('barre','Maison / Halo linear wall light',(48,4,7),174,'wall-light','ink')
def light():
 box('led',0,0,0,48,3.8,7,1.8)
 box('ink',0,-2,0,46.6,1.1,5.5,.52)
@wall('rampant','Maison / Sloping stair underside',(93,77,80),154,'sloped-soffit','soffit')
def incline():
 mesh('soffit',[(x,y,h) for x in [-46.5,46.5] for y,h in [(38,0),(38,80),(-39,80),(-39,76)]],[tuple(reversed(f)) for f in [(0,1,2,3),(7,6,5,4),(0,4,5,1),(1,5,6,2),(2,6,7,3),(3,7,4,0)]],False)
