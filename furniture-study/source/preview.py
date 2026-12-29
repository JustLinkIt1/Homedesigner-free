import sys,pathlib
sys.path.insert(0,str(pathlib.Path(__file__).parent))
from studio import *
assert bpy.app.background
for group in ('hero','views'):
 for f in sorted((P/'render1').glob('*.glb')):
  if '--' in sys.argv and f.stem not in sys.argv[sys.argv.index('--')+1:]:continue
  clear();obs=read(f);st=studio(obs)
  if group=='hero':
   st[0].cycles.samples=10
   shot(obs,P/'previews'/f.with_suffix('.png').name,res=640,setup=st)
  else:
   st[0].cycles.samples=4
   shot(obs,P/'thumbs'/f.with_suffix('.png').name,res=256,transparent=True,setup=st)
   for label,ang in [('1-front',0),('2-side',90),('3-back',180)]:
    shot(obs,P/'views'/(f.stem+'-'+label+'.png'),ang,10,288,setup=st)
