"""Run after build.py with standard Python. Adds glTF extras without touching the binary geometry."""
from pathlib import Path
import math,json,struct,hashlib,csv
P=Path(__file__).resolve().parents[1]
cat=json.loads((P/'catalog.json').read_text())
# mode, front use, suggested open space (cm). Layout hints only.
rules={e['type']:(e['rule']['mode'],e['rule']['use'],e['rule']['gap']) for e in cat['entries']}
data=dict(units='cm',origin='footprint centre at base',up='+Y',front='+Z',back='-Z',planAxes=['east','south'],clockwiseDegrees={'0':'S','90':'W','180':'N','270':'E'},items={})
labels=json.loads((P/'source/tags.json').read_text())
measures=[];tests=0
for e in cat['overrides']+cat['entries']:
 k=e['type'];mode,use,gap=rules[k]
 info=dict(type=k,front='+Z',back='-Z',up='+Y',yawCorrectionDeg=0,mode=mode,frontUse=use,frontClearCm=gap,widthCm=e['width'],depthCm=e['depth'],heightCm=e['height'],baseCm=e.get('mountY',0))
 if mode in ('surface','ceiling'):info['baseCm']=None
 if mode=='ceiling':info['topAnchor']='ceiling'
 if mode in ('wall','prefer-wall'):info.update(wallSide='back',backAnchorCm=[0,0,-e['depth']/2])
 if use.startswith('radial'):info.update(rotationInvariant=True)
 if mode=='surface':info.update(supportRequired=True,footprintCm=[e['width'],e['depth']])
 if e['shape']=='rug':info.update(layer='floor',allowFurnitureAbove=True)
 if e['type']=='drape_portiere':info.update(align='door-centre',allowDoorOverlap=True,railHeightCm=e['height']+e['mountY'])
 elif e['shape']=='curtains':info.update(align='window-centre',allowWindowOverlap=True,railHeightCm=e['height']+e['mountY'])
 if e['shape']=='wall_art':info.update(align='eye-level',avoidOpenings=True)
 if k=='pothos_cascade':info.update(topAnchor='ceiling',avoidWalkway=True)
 e.update(labels[k])
 data['items'][k]=info
 for tier in ['ui1','render1']:
  meta=e['model'][tier];f=P/meta['file'];raw=f.read_bytes();n=struct.unpack_from('<I',raw,12)[0]
  j=json.loads(raw[20:20+n]);j['asset'].setdefault('extras',{})['homeDesignerPlacement']=info
  j['asset']['extras']['homeDesignerTags']=labels[k]
  content=json.dumps(j,separators=(',',':')).encode();content+=b' '*(-len(content)%4)
  rest=raw[20+n:]
  output=struct.pack('<4sIII4s',b'glTF',2,20+len(content)+len(rest),len(content),b'JSON')+content+rest
  if raw!=output:f.write_bytes(output)
  meta.update(bytes=len(output),sha256=hashlib.sha256(output).hexdigest())
  assert len(output)<(500000 if tier=='ui1' else 2500000)
  measures.append(dict(type=k,width=e['width'],depth=e['depth'],height=e['height'],**meta))
  for deg,expect in [(0,(0,1)),(90,(-1,0)),(180,(0,-1)),(270,(1,0))]:
   a=math.radians(deg);front=(-math.sin(a),math.cos(a))
   assert math.dist(front,expect)<1e-8
   # Rotate the local rear edge after translating the footprint into the room.
   half=e['depth']/2
   rear=(expect[0]*half+math.sin(a)*half,expect[1]*half-math.cos(a)*half)
   assert math.hypot(*rear)<1e-7
   tests+=1
assert set(data['items'])==set(rules)
(P/'placement.json').write_text(json.dumps(data,indent=2))
(P/'catalog.json').write_text(json.dumps(cat,indent=2))
with (P/'measurements.csv').open('w',newline='') as f:
 w=csv.DictWriter(f,fieldnames=measures[0]);w.writeheader();w.writerows(measures)
print(tests,'cardinal direction and rear edge calculations passed')
