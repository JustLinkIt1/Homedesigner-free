import sys,pathlib,hashlib
sys.path.insert(0,str(pathlib.Path(__file__).parent))
from studio import *
assert bpy.app.background
cat=json.loads((P/'catalog.json').read_text())
count=0
for e in cat['entries']+cat['overrides']:
 for tier in ['ui1','render1']:
  meta=e['model'][tier];f=P/meta['file'];assert hashlib.sha256(f.read_bytes()).hexdigest()==meta['sha256']
  clear();obs=read(f);a,b=bounds(obs)
  assert len(obs)==1 and len(obs[0].data.polygons)==meta['triangles']
  assert max(abs((b-a)[i]*100-e[d]) for i,d in enumerate(['width','depth','height']))<.1
  assert max(abs(a.z),abs(a.x+b.x),abs(a.y+b.y))<.001
  print('Verified',meta['file'],flush=True);count+=1
print('Verified total',count)
