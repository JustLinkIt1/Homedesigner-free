"""Refresh classification fields, then create an optional self-contained import pack.
Run with standard Python. Older source GLBs are never modified.
"""
import csv, hashlib, io, json, pathlib, runpy, struct, sys, zipfile
P=pathlib.Path(__file__).resolve().parent
def read(p):return json.loads(p.read_text(encoding='utf8'))
def dump(o):return json.dumps(o,indent=2,ensure_ascii=False)+'\n'
def hashdata(b):return hashlib.sha256(b).hexdigest()
def emit(p,o):p.write_text(dump(o),encoding='utf8',newline='\n')
def slug(s):return '-'.join(s.lower().replace('&','and').split())
# product type and suggested rooms. Keys are checked against the catalogue IDs.
mapping={}
def classify(rooms,pairs):
 for pair in pairs.split():
  key,kind=pair.split(':')
  assert key not in mapping, key
  mapping[key]=(kind,rooms.split())
classify('living','arc_settee:sofa reading_chaise:chaise nesting_ovals:coffee-table vinyl_console:media-console folding_screen:room-divider gallery_cupboard:display-cabinet truffle_pit:sofa pear_swivel:armchair pavilion_settee:settee loop_sling:armchair tripod_nog:coffee-table marquetry_chest:credenza lily_ottoman:ottoman oxbow_rug:rug hearth_wall:media-wall')
classify('entry mudroom','hall_bench:shoe-bench mudroom_lockers:locker peg_rail:coat-rack boot_dryer:coat-stand')
classify('bedroom dressing-room','cheval_mirror:mirror suit_valet:valet dressing_wall:wardrobe bed_double:bed cocoon_wing:bed bronze_canopy:bed tatami_island:bed bedside_cantilever:bedside-table floating_bedbox:bedside-table deco_powder:dressing-table linen_chiffonier:dresser campaign_trunk:trunk luggage_sling:luggage-rack boudoir_shell:chair cane_armoire:wardrobe boucle_end:bench padded_headwall:wall-panel')
classify('office library','letter_bureau:desk ladder_library:bookcase hideaway_study:desk library_dado:wall-panel ink_archive:bookcase studio_lift:desk harbour_task:office-chair ink_screen:room-divider')
classify('studio office','paper_draft:drafting-table folio_bank:flat-files linen_easel:easel atelier_sew:sewing-table')
classify('living dining entry','salon_panel:wall-panel reed_panel:wall-panel shoji_inset:wall-panel dune_arch:wall-panel chevron_marquetry:wall-panel bookmatch_stone:wall-panel sunburst_inlay:wall-panel curve_end:cabinet window_drawers:window-seat')
classify('dining kitchen','drinks_cart:bar-cart channel_banquette:banquette coffee_alcove:coffee-station tea_tansu:cabinet keel_dining:dining-table petal_bistro:bistro-table crescent_banquette:banquette rattan_medallion:dining-chair saddle_counter:counter-stool letterpress_bar:bar spice_hutch:dresser vine_cellar:wine-rack')
classify('bathroom','concealed_wc:toilet floating_vanity:vanity bathtub:bathtub sink:basin toilet:toilet cedar_soak:bathtub copper_slipper:bathtub rain_walkin:shower twin_trough:vanity suite_mirror:mirror onyx_column:basin smart_bidette:toilet brass_warmer:towel-rail spa_linen:linen-cabinet hammam_bench:bench bath_butler:towel-stand tile_niche:wall-niche')
classify('living bedroom','opal_sconce:sconce table_lamp:table-lamp washi_beacon:floor-lamp shell_uplight:sconce gallery_beam:picture-light tiered_fan:sconce travertine_mushroom:table-lamp cantilever_reader:reading-lamp')
classify('dining living entry','orbit_pendant:pendant constellation_drop:pendant cascade_pendant:chandelier')
classify('games-room','pocket_billiards:pool-table fan_croupier:card-table ebony_draughts:game-table club_football:table-football')
classify('music-room living','groove_tower:speaker tube_rack:amplifier vinyl_browser:record-storage stage_keys:keyboard')
classify('terrace garden','double_pool:cabana orchard_swing:swing teak_rinse:outdoor-shower terracotta_oven:pizza-oven cocoon_sun:lounge-chair azure_mosaic:bistro-table ice_pedestal:drinks-cooler potting_station:potting-bench')
classify('wellness bathroom','cedar_heat:sauna plunge_slate:plunge-pool wave_spa:lounger')
classify('gym wellness','sand_reformer:pilates-reformer cycle_ash:exercise-bike water_rower:rowing-machine iron_pairs:weight-rack asana_wall:yoga-station')
classify('bedroom playroom','tree_loft:loft-bed lunar_nook:reading-nook cloud_table:activity-table bunny_seat:child-chair sail_horse:rocking-horse story_front:bookcase play_market:play-market pebble_bins:toy-storage')
classify('laundry utility','laundry_tower:washer-dryer linen_island:folding-island press_station:ironing-board concertina_dry:drying-rack')
classify('mudroom utility','paws_wash:pet-shower pantry_pets:feeding-station bike_dock:bike-rack')
classify('living entry dining','quince_sprig:floral-arrangement void_vase:vase brass_loops:sculpture taper_pair:candlesticks')
classify('living office bedroom','reading_stack:books brass_frames:photo-frames')
classify('dining kitchen','lemon_compote:fruit-bowl tea_pair:tea-set opal_setting:place-setting')
classify('office studio','cork_caddy:desk-organiser open_notebook_pc:laptop')
classify('bathroom bedroom entry','amber_reeds:diffuser')
first=dict(zip('arc_settee reading_chaise nesting_ovals vinyl_console cheval_mirror hall_bench drinks_cart suit_valet letter_bureau folding_screen channel_banquette salon_panel reed_panel dressing_wall gallery_cupboard concealed_wc opal_sconce orbit_pendant floating_vanity bed_double bathtub sink toilet table_lamp'.split(),'Organic modern|Contemporary|Organic modern|Mid-century|Modern classic|Scandinavian|Art Deco|Tailored|Mid-century|Japandi|Contemporary|Parisian|Contemporary|Modern luxury|Contemporary|Minimal|Modern classic|Contemporary|Japandi|Minimal|Contemporary|Modern classic|Contemporary|Traditional'.split('|')))
def classify_tags(key,kind,rooms,style):
 return dict(id=key,productType=kind,rooms=rooms,style=style,tags=['type:'+kind]+['room:'+r for r in rooms]+['style:'+slug(style)])
def embed(raw,fields):
 n=struct.unpack_from('<I',raw,12)[0]
 j=json.loads(raw[20:20+n])
 j['asset'].setdefault('extras',{})['homeDesignerTags']=fields
 b=json.dumps(j,separators=(',',':')).encode();b+=b' '*(-len(b)%4)
 tail=raw[20+n:]
 return struct.pack('<4sIII4s',b'glTF',2,20+len(b)+len(tail),len(b),b'JSON')+b+tail
def csvdata(rows):
 f=io.StringIO();w=csv.writer(f,lineterminator='\n')
 fields=['id','name','productType','rooms','style','tags','collection','action','ui1','render1','wallpaper']
 w.writerow(fields)
 for e in rows:w.writerow(['|'.join(e[t]) if isinstance(e.get(t),list) else e.get(t,'') for t in fields])
 return f.getvalue()
rows=[];files={};seen=set()
for num in range(1,10):
 p=P if num==1 else P/f'Collection-{num:02d}'
 c=read(p/'catalog.json')
 def items():return c['entries']+c['overrides']
 if num>=7:
  for e in items():
   assert e['type'] not in mapping
   mapping[e['type']]=(e['rule']['productType'],e['rule']['rooms'])
 tags={e['type']:classify_tags(e['type'],*mapping[e['type']],e.get('style') or first.get(e['type'])) for e in items()}
 if num>=5:
  emit(p/'source/tags.json',tags)
  runpy.run_path(str(p/'source/placement.py'))
  for filename in ['catalog.json','placement.json']:
   out=p/filename
   if not out.read_bytes().endswith(b'\n'):
    with out.open('a',encoding='utf8') as f:f.write('\n')
  c=read(p/'catalog.json')
 pos=read(p/'placement.json')['items']
 for e in items():
  key=e['type'];assert key not in seen;seen.add(key)
  r=dict(**tags[key],collection=num,name=e['name'],category=e['category'],shape=e['shape'],action='override' if e in c['overrides'] else 'add',placement=pos[key],source=e['model']['source']['name'],license=None)
  for tier in ['ui1','render1']:
   meta=e['model'][tier];f=p/meta['file'];raw=f.read_bytes();assert hashdata(raw)==meta['sha256']
   r[tier]=f.relative_to(P).as_posix();r[tier+'Sha256']=hashdata(raw);r[tier+'Bytes']=len(raw)
   files[r[tier]]=raw
  r['thumbnail']=(p/e['thumbnail']).relative_to(P).as_posix()
  files[r['thumbnail']]=(p/e['thumbnail']).read_bytes()
  rows.append(r)
assert seen==set(mapping) and len(rows)==214
for e in read(P/'Collection-06/papers/catalog.json'):
 path='Collection-06/papers/'+e['id']+'.webp'
 b=(P/path).read_bytes();assert hashdata(b)==e['sha256'];files[path]=b
 rows.append(dict(**e,productType='wallpaper',collection=6,action='add',wallpaper=path,source='Original generated pattern',license=None))
assert len(set(e['id'] for e in rows))==len(rows)==226
index={'schemaVersion':1,'status':'Original review assets. Not a production cloud manifest.','entries':rows}
emit(P/'import-index.json',index)
(P/'import-index.csv').write_text(csvdata(rows),encoding='utf8',newline='\n')
if len(sys.argv)>1:
 with zipfile.ZipFile(sys.argv[1],'w',zipfile.ZIP_DEFLATED,compresslevel=3) as z:
  done=set()
  for e in rows:
   if 'wallpaper' in e:continue
   for tier in ['ui1','render1']:
    path=e[tier];raw=files[path]
    data=embed(raw,{k:e[k] for k in ['id','productType','rooms','style','tags']})
    z.writestr(path,data);done.add(path)
    e[tier+'Sha256']=hashdata(data);e[tier+'Bytes']=len(data)
  for path,b in files.items():
   if path not in done:z.writestr(path,b)
  z.writestr('import-index.json',dump(index))
  z.writestr('import-index.csv',csvdata(rows))
print(len(rows),'classified records')
