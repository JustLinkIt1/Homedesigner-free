@prop('celery_pleat','Pleated urn lamp','English country',(41,41,57),'enamel','table-lamp','bedroom living entry','radial pleats',shape='desk_lamp',cat='Lighting')
def celery():
 disc('gold',0,0,1.3,18,18,2.6)
 turn('enamel',0,0,[(8,2),(8.2,4),(7,6),(9,9),(11.5,13),(12,17),(11,20),(9,22),(5,24),(4,27),(5,29),(5.2,30)])
 pillar('gold',0,0,29,55,1.35)
 ball(0,0,40,5)
 flute('cream',[(32,19.65),(33,19.45),(53,12),(54,11.8)],40,.76)
 for z,r in [(32,20.4),(53.6,12.5)]:rim('fig',0,0,z,r,1.5,.75)
 ball(0,0,55.25,1.75,'gold')
@prop('lacquer_cap','Cherry cordless lamp','Italian modern',(23,23,31),'lacquer','portable-lamp','dining bedroom living','radial cap',shape='desk_lamp',cat='Lighting')
def cherry():
 turn('lacquer',0,0,[(7,0),(7.5,.6),(7.5,1.8),(6,2.4),(3.8,2.9),(2,5),(1.6,7),(1.6,21)])
 rim('gold',0,0,.4,7.58,.5,.5);disc('paper',0,0,20.7,21.5,21.5,.95)
 turn('lacquer',0,0,[(11.5,20.6),(11.5,21.6),(11.3,23.1),(10.2,25.9),(8.2,28),(5.7,29.6),(2.3,30.5),(.7,30.6)],36)
 pillar('gold',0,0,30.4,31,1.35)
@prop('deco_prism','Halo prism chandelier','Art Deco',(75,75,92),'gold','chandelier','living dining bedroom','radial tiers',mode='ceiling',shape='hung',cat='Lighting')
def prism():
 pillar('gold',0,0,10,90,1.3)
 disc('gold',0,0,90,16,16,4)
 for z,r,n in [(0,16,16),(13,26,24),(27,36,32)]:
  rim('gold',0,0,z+16,r,4,2)
  for deg in range(3):
   u=deg*tau/3;rod('gold',(0,0,z+17),(r*cos(u),r*sin(u),z+17),.84)
  disc('paper',0,0,z+9,r*1.78,r*1.78,15)
  for i in range(n):
   a=tau*i/n
   pillar('glass',r*cos(a),r*sin(a),z,z+17,pi*r/n*.91,8)
   pillar('gold',r*cos(a),r*sin(a),z+16,z+19,pi*r/n*.91,8)
  rim('gold',0,0,z+18,r+3.3,4,2)
@prop('copper_moon','Copper eclipse sconce','Sculptural',(37,22,44),'copper','wall-light','entry bedroom living','globe into room',mode='wall',z=146,shape='sconce',cat='Lighting')
def moon():
 front('ink',0,0,20,10,2)
 front('copper',0,-2,18.5,18.5,2,52)
 loop('gold',0,-3.15,18.5,17.4,17.4,.65)
 front('gold',0,-5,29,4,5)
 ball(0,-12,34,10)
@prop('rice_stack','Pebble paper floor light','Japandi',(44,44,154),'ivory','floor-lamp','living bedroom reading','radial paper lantern',mode='free',shape='lamp',cat='Lighting')
def rice():
 disc('nut',0,0,2,33,33,4)
 pillar('ink',0,0,3,150,1.5)
 for z,r,h in [(32,22,46),(83,17,50),(132,20,44)]:
  pad('paper',0,0,z,r*2,r*2,h,1,soft=.78)
  for i in range(1,10):
   t=(i-5)/5
   rim('sand',0,0,z+t*h*.5,r*(1-abs(t)**(2/.78))**.39+.32,.63,.49,28)
  pillar('nut',0,0,z-h/2-2,z-h/2+1.6,5)
@prop('petal_cane','Bent cane blossom','Tropical modern',(79,79,98),'oak','woven-pendant','dining kitchen living','radial open weave',mode='ceiling',shape='hung',cat='Lighting')
def cane():
 pillar('ink',0,0,31,98,.62);disc('nut',0,0,96.5,13,13,3)
 pillar('gold',0,0,22,37,4);ball(0,0,16,10)
 for side in (-1,1):
  for i in range(26 if hi else 20):
   a=i*tau/(26 if hi else 20)
   pts=[]
   for j,(r,z) in enumerate([(5,36),(12,34),(24,30),(36,23),(39,16),(36,11),(28,8),(20,9),(15,12)]):
    t=a+side*j*.135
    pts.append(((r+side*.4)*cos(t),(r+side*.4)*sin(t),z+min(j/3,1)*3*cos(6*t)))
   for u,v in zip(pts,pts[1:]):rod('oak' if side>0 else 'toffee',u,v,.82,n=8 if hi else 4)
 rim('gold',0,0,34,6.6,2,2)
