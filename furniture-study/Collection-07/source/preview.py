import sys,pathlib
sys.path.insert(0,str(pathlib.Path(__file__).parent))
from studio import *
assert bpy.app.background
def angle(k):
 if k.startswith('rug_'):return 10,68
 if k.startswith(('art_','drape_')):return 12,7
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
    shot(obs,P/'views'/(f.stem+'-'+label+'.png'),ang,68 if f.stem.startswith('rug_') else 10,240,setup=st)
