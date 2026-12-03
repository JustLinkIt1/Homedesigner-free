# Measures every cloud-catalog model and reports the height the app will draw
# (footprint 'contain' fit, as GltfFurniture does it) against the catalogue
# height. Anything far from 100% is the wrong shape for its catalogue box.
#
#   python scripts/model-catalog/audit_fit.py <catalog.json> <dir of GLBs> [type ...]
#
# <dir of GLBs> holds one <type>.glb per manifest entry or override (fetch each
# model's renderUrl or url with curl first). Needs numpy.
import json, struct, sys, os, re
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
MANIFEST, CACHE = sys.argv[1], sys.argv[2]

def glb_json(path):
    b = open(path, 'rb').read()
    n = struct.unpack('<I', b[12:16])[0]
    return json.loads(b[20:20 + n])

def node_matrix(n):
    if 'matrix' in n:
        return np.array(n['matrix'], dtype=float).reshape(4, 4).T
    t = n.get('translation', [0, 0, 0]); r = n.get('rotation', [0, 0, 0, 1]); s = n.get('scale', [1, 1, 1])
    x, y, z, w = r
    R = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                  [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                  [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
    M = np.eye(4); M[:3, :3] = R @ np.diag(s); M[:3, 3] = t
    return M

def bbox(path):
    j = glb_json(path)
    mn = np.full(3, 1e18); mx = np.full(3, -1e18)
    def walk(i, M):
        nonlocal mn, mx
        n = j['nodes'][i]; M = M @ node_matrix(n)
        if 'mesh' in n:
            for p in j['meshes'][n['mesh']]['primitives']:
                a = j['accessors'][p['attributes']['POSITION']]
                lo, hi = np.array(a['min']), np.array(a['max'])
                for cx in (lo[0], hi[0]):
                    for cy in (lo[1], hi[1]):
                        for cz in (lo[2], hi[2]):
                            w = (M @ np.array([cx, cy, cz, 1]))[:3]
                            mn = np.minimum(mn, w); mx = np.maximum(mx, w)
        for c in n.get('children', []):
            walk(c, M)
    for r in j['scenes'][j.get('scene', 0)]['nodes']:
        walk(r, np.eye(4))
    return mx - mn

cat_src = open(ROOT + '/src/data/furnitureCatalog.ts', encoding='utf-8').read()
bundled = {}
for m in re.finditer(r"\{ type: '([a-z0-9_]+)'[^}]*?width: (\d+), depth: (\d+), height: (\d+)", cat_src):
    bundled[m.group(1)] = tuple(int(m.group(i)) for i in (2, 3, 4))

man = json.load(open(MANIFEST, encoding='utf-8'))
rows = []
items = [(o['type'], o['model'], bundled.get(o['type']), 'override') for o in man.get('overrides', [])]
items += [(e['type'], e.get('model'), (e['width'], e['depth'], e['height']), 'entry') for e in man['entries']]
only = set(sys.argv[3:])
for typ, model, dims, kind in items:
    if not model or not dims or (only and typ not in only):
        continue
    f = os.path.join(CACHE, typ + '.glb')
    if not os.path.exists(f):
        rows.append((typ, kind, 'no GLB in ' + CACHE)); continue
    try:
        sx, sy, sz = bbox(f)
    except Exception as e:
        rows.append((typ, kind, 'ERR ' + str(e)[:40])); continue
    w, d, h = dims
    fit = model.get('fit') or 'contain'
    yaw = model.get('yaw') or 0
    if abs(np.sin(yaw)) > abs(np.cos(yaw)):
        w, d = d, w
    k = {'contain': min(w / sx, d / sz), 'width': w / sx, 'depth': d / sz, 'height': h / sy, 'stretch': h / sy}[fit]
    drawn = sy * k
    rows.append((typ, kind, f'{fit:8s} catalogue {dims[0]}x{dims[1]}x{h:3d}  draws {sx*k:4.0f}x{sz*k:4.0f}x{drawn:4.0f}  height {drawn/h*100:4.0f}%'))
for r in sorted(rows, key=lambda r: r[2][-5:]):
    print(f'{r[0]:26s} {r[1]:8s} {r[2]}')
