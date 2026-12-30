import sys,pathlib
sys.path.insert(0,str(pathlib.Path(__file__).parent))
from studio import *
assert bpy.app.background
def angle(k):
 if k in ('deco_prism','petal_cane','copper_moon'):return 24,4
 if k in ('french_cloche','saffron_pouf','cove_pet','ticking_stack'):return 25,34
 if k.startswith(('wall_','dome_mirror')):return 12,7
 return 32,23
for group in ('hero','views'):
 for f in sorted((P/'render1').glob('*.glb')):
  if '--' in sys.argv and f.stem not in sys.argv[sys.argv.index('--')+1:]:continue
  clear();obs=read(f);st=studio(obs)
  if group=='hero':
   st[0].cycles.samples=6
   shot(obs,P/'previews'/f.with_suffix('.png').name,*angle(f.stem),res=544,setup=st)
  else:
   st[0].cycles.samples=3
   shot(obs,P/'thumbs'/f.with_suffix('.png').name,*angle(f.stem),res=256,transparent=True,setup=st)
   for label,ang in [('1-front',0),('2-side',90),('3-back',180)]:
    shot(obs,P/'views'/(f.stem+'-'+label+'.png'),ang,10,240,setup=st)
