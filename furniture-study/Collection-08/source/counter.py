@prop('pistachio_press','Pistachio espresso press','Italian retro',(33,41,38),'enamel','espresso-machine','kitchen pantry dining','gauge and drip tray',gap=30)
def press():
 box('ink',0,1,1,30,31,2,1)
 box('enamel',0,0,3.2,33,34,4.6,2)
 box('enamel',0,8,19.5,32,17,31,2.4)
 box('pewter',0,-.8,14,28,1,18)
 box('enamel',0,0,29.3,33,33,14.4,2.55)
 box('chrome',0,0,36.5,29,28,1.4,.6)
 box('chrome',0,-8,5.6,29,16,.6)
 for i in range(-6,7):box('coal',2*i,-8,5.95,.7,12,.16,.07)
 for x in [-11,11]:
  front('chrome',x,-16.3,29,2.85,1.8);front('nut',x,-18,29,2.3,3)
  box('bone',x,-19.57,30,.3,.2,1.9)
 front('gold',0,-16.5,29.2,4.85,1.7)
 front('china',0,-17.4,29.2,4.18,.25)
 for i in range(-5,6):
  a=i*.405;box('ink',3.3*sin(a),-17.57,29.2+3.3*cos(a),.24,.15,.65,.02,(0,degrees(a),0))
 rod('lacquer',(0,-17.7,29.2),(2,-17.7,31.2),.23,.1)
 disc('chrome',0,-9,21,10,10,3);disc('ink',0,-9,18.9,8,8,1.1)
 rod('chrome',(0,-9,20),(6,-17,20),.78);rod('nut',(5,-16,20),(12,-25,20),1.2,1.4)
 path('chrome',[(-11,-9,23),(-14,-10,18),(-12,-13,10)],.53)
 turn('china',0,-9,[(2.4,6),(2.6,7),(4.1,11),(4,11.75),(3.5,11.75),(3.3,10.6)])
 disc('loaf',0,-9,10.8,6.8,6.8,.4);loop('china',4.2,-9,9.3,1.5,1.5,.51)
@prop('butter_toast','Butter two-slot toaster','Retro',(29,19,23),'butter','toaster','kitchen pantry','controls forward',gap=15)
def toast():
 box('ink',0,0,1,25,15,2,.8);box('butter',0,0,9.5,26,18,17,4)
 box('chrome',0,0,17.4,22,14,1.8,.8)
 for y in [-3.35,3.35]:
  box('ink',0,y,18.4,19,3.7,.3,.14)
  for j,k in enumerate(['loaf','biscuit']):
   box(k,0,y,19,14.6-j*1.3,2+j*.24,8-j*.9,1)
   box(k,0,y,21.4,16-j*1.3,2+j*.33,4.7-j*1.3,1)
 front('pewter',7,-9,8,3,1.8);front('china',7,-10,8,2.35,.8);front('lacquer',-7,-9,8,.7,1)
 box('pewter',13,0,10,1,1,10);box('ink',14.3,0,13,3.5,4,1.4,.6)
@prop('celadon_stack','Hand-thrown nesting set','Japandi',(38,24,17),'teal','dish-stack','dining kitchen pantry','stacked bowls')
def pottery():
 for x,y,n,r,k in [(-7,1,5,11,'teal'),(10,-4,3,6.8,'clay'),(10,7,2,5,'enamel')]:
  for i in range(n):
   z=i*2.35
   turn(k,x,y,[(r*.48,z),(r*.49,z+.65),(r*.68,z+1),(r*.95,z+4),(r,z+5.9),(r-.4,z+6),(r-.65,z+4.4),(r*.6,z+1.6),(r*.3,z+1.4)],24)
   rim('sandstone',x,y,z+5.73,r+.035,.49,.28,24)
@prop('french_cloche','Berry cake under glass','French country',(32,32,31),'ivory','cake-stand','kitchen dining pantry','radial cake stand')
def cake():
 turn('china',0,0,[(9,0),(9,.9),(4,2),(2.8,3.4),(2.7,7),(6,8.5),(15,9.3),(16,10.2),(16,11),(14,10.8)])
 for i,k in enumerate(['loaf','cream','loaf','china']):disc(k,0,0,[12.6,14.45,16.3,18.25][i],21,21,[3.5,.9,3.1,1.2][i])
 for i in range(10):
  a=i*tau/10
  ball(8*cos(a),8*sin(a),19.7,1.3,'wine' if i%2 else 'red')
 turn('glass',0,0,[(14.3,10.85),(14.3,19),(14,21),(12.8,23.1),(10,24.8),(6,25.9),(2,26.3)],40)
 rim('gold',0,0,11,14.4,.48,.46)
 pillar('gold',0,0,26,28,1.5);ball(0,0,29,2.2,'gold')
@prop('olive_pair','Cruet and turned mills','Mediterranean',(31,16,27),'olive','condiment-set','kitchen dining','cruet spout')
def oil():
 disc('stone',0,0,1,31,16,2,.38)
 for x,s,k in [(-10,.82,'nut'),(-1,1,'oak')]:
  turn(k,x,0,[(r,z*s+2) for r,z in [(4,0),(4,1),(3.4,2),(2.2,10),(2.45,13),(3.5,15),(3.5,16),(2.8,16.5),(3.65,17.5),(3.8,19),(3,21),(1,22)]],22)
  pillar('gold',x,0,2+s*21.9,2+s*23,1)
 turn('olive',9,0,[(4,2),(4.4,3),(4.4,15),(4,16),(1.6,18),(1.6,22),(1.9,22.5)])
 rim('bone',9,0,6,4.43,.2,7)
 path('gold',[(9,0,22.5),(9,0,25),(11,-1,27)],.7)
@prop('baker_slab','Sourdough and bread knife','Rustic',(47,29,13),'oak','bread-board','kitchen dining pantry','knife toward front')
def bread():
 disc('oak',-4,0,1.55,39,29,3.1,.24,1)
 box('oak',18,0,1.55,13,7,3,1.4);disc('edge',21,0,3.06,2,2,.12)
 pad('loaf',-7,3,7.6,28,17,11,.82,soft=.85)
 for j in range(4):
  x=-16+6*j
  pad('biscuit',x,3,12.72-.012*(x+7)**2,1.8,8,1.03,.85,(0,(x+7)*1.6,-26),.8)
 box('chrome',-11,-9,3.5,21,3.3,.46,.22);box('nut',6,-9,3.94,13,2.5,1.65,.72)
 for x in [2,6,10]:disc('gold',x,-9,4.79,.65,.65,.12,n=10)
