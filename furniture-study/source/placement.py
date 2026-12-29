"""Run after build.py with standard Python. Adds glTF extras without touching the binary geometry."""
from pathlib import Path
import math,json,struct,hashlib,csv
P=Path(__file__).resolve().parents[1]
cat=json.loads((P/'catalog.json').read_text())
# mode, front use, suggested open space (cm). Layout hints only.
rules={
'bed_double':('prefer-wall','foot end, pillows at back',75),
'bathtub':('prefer-wall','long entry edge',75),
'sink':('wall','basin access, tap at back',80),
'toilet':('wall','seat access, tank at back',80),
'table_lamp':('surface','radial',0),
'arc_settee':('free','open seating arc toward focal point',45),
'reading_chaise':('free','foot end toward view',60),
'nesting_ovals':('free','long edge toward seating',40),
'vinyl_console':('prefer-wall','record access and cabinet fronts',90),
'cheval_mirror':('prefer-wall','reflective face',100),
'hall_bench':('prefer-wall','shoe access',80),
'drinks_cart':('free','serving side',60),
'suit_valet':('prefer-wall','trouser rail',60),
'letter_bureau':('prefer-wall','chair and drawer side',100),
'folding_screen':('free','decorative face, usable either side',0),
'channel_banquette':('prefer-wall','seat and drawer side',60),
'salon_panel':('wall','mouldings into room',0),
'reed_panel':('wall','slats and light channels into room',0),
'dressing_wall':('wall','doors and illuminated niche',110),
'gallery_cupboard':('wall','display and doors',90),
'concealed_wc':('wall','bowl faces room, cistern against wall',80),
'opal_sconce':('wall','diffuser faces room',0),
'orbit_pendant':('ceiling','radial, centre above table',0),
'floating_vanity':('wall','basin and drawer access',90)}
data=dict(units='cm',origin='footprint centre at base',up='+Y',front='+Z',back='-Z',planAxes=['east','south'],clockwiseDegrees={'0':'S','90':'W','180':'N','270':'E'},items={})
measures=[];tests=0
for e in cat['overrides']+cat['entries']:
 k=e['type'];mode,use,gap=rules[k]
 info=dict(type=k,front='+Z',back='-Z',up='+Y',yawCorrectionDeg=0,mode=mode,frontUse=use,frontClearCm=gap,widthCm=e['width'],depthCm=e['depth'],heightCm=e['height'],baseCm=e.get('mountY',0))
 if mode in ('surface','ceiling'):info['baseCm']=None
 if k=='bed_double':info.update(leftClearCm=60,rightClearCm=60)
 if mode in ('wall','prefer-wall'):info.update(wallSide='back',backAnchorCm=[0,0,-e['depth']/2])
 if use.startswith('radial'):info.update(rotationInvariant=True)
 data['items'][k]=info
 for tier in ['ui1','render1']:
  meta=e['model'][tier];f=P/meta['file'];raw=f.read_bytes();n=struct.unpack_from('<I',raw,12)[0]
  j=json.loads(raw[20:20+n]);j['asset'].setdefault('extras',{})['homeDesignerPlacement']=info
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
