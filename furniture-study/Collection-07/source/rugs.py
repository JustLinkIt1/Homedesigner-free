# The top is UV projected from the perimeter. The binding is a separate solid colour.
def carpet(label,outline,trim='flax',h=1.5):
 n=len(outline)
 mesh('print_mat_'+label,[(x,y,h) for x,y in outline],[tuple(range(n))],False)
 mesh(trim,[(x,y,z) for z in [0,h] for x,y in outline],[tuple(reversed(range(n)))]+[(i,(i+1)%n,n+(i+1)%n,n+i) for i in range(n)],False)
def roundmat(w,d,r):
 n=10 if hi else 5
 return [(x+r*cos((j+i/n)*pi/2),y+r*sin((j+i/n)*pi/2)) for j,(x,y) in enumerate([(w/2-r,d/2-r),(-w/2+r,d/2-r),(-w/2+r,-d/2+r),(w/2-r,-d/2+r)]) for i in range(n+1)]
@prop('rug_kilim','Ember fringe kilim','Folk modern',(264,168,1),'rust','flatweave-rug','living dining bedroom','diamonds along width',mode='free',shape='rug')
def kilim():
 carpet('kilim',roundmat(250,168,1.8),'wine',1)
 for side in (-1,1):
  for j in range(54):
   y=(j-26.5)*3.1
   rod('flax',(124.9*side,y,.52),((131.5+.5*cos(j))*side,y+.65*sin(3*j),.49),.42,1.05,6)
@prop('rug_strand','Scalloped cabana stripe','Coastal',(216,148,1),'lapis','scalloped-rug','bedroom nursery living','striped length',mode='free',shape='rug')
def cabana():
 n=180 if hi else 90
 carpet('race',[(s*108*(2*i/n-1),-s*(70-4*cos(tau*9*i/n))) for s in (1,-1) for i in range(n+1)],'lapis')
@prop('rug_relay','Mulberry lozenge runner','Heritage',(85,285,1),'wine','runner','entry hallway kitchen','long axis along passage',mode='free',shape='rug')
def relay():carpet('runner',roundmat(85,285,2),'wine')
@prop('rug_solstice','Solstice medallion','Art Deco',(190,190,2),'indigo','round-rug','dining entry bedroom','radial star',mode='free',shape='rug')
def solstice():
 n=120 if hi else 64
 carpet('orbit',[(95*cos(i*tau/n),95*sin(i*tau/n)) for i in range(n)],'indigo')
@prop('rug_arcade','Chromatic arcades','Bauhaus',(276,194,2),'ochre','area-rug','living playroom office','arched pattern',mode='free',shape='rug')
def arcade():carpet('blocks',roundmat(276,194,18),'ochre')
@prop('rug_shoal','Wool shoal','Organic modern',(296,212,2),'sand','organic-rug','bedroom living nursery','offset lobes',mode='free',shape='rug')
def shoal():
 n=160 if hi else 84
 outline=[]
 for i in range(n):
  a=tau*i/n
  r=1+.13*cos(3*a+.3)+.052*sin(5*a)-.04*cos(2*a)
  outline.append((148*r*cos(a),106*r*sin(a)))
 carpet('pebbles',outline,'sand')
