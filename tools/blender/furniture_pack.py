# Builds HomeDesigner's own furniture, plant and tree models in Blender and exports one GLB
# each into public/models. Run inside Blender (Scripting tab, or through the
# Blender MCP):
#
#   exec(open(r'<repo>/tools/blender/furniture_pack.py').read())
#
# Sizes are real-world metres and match the catalog entries in
# src/data/furnitureCatalog.ts, so the app's footprint fit leaves them at true
# scale. Front faces Blender -Y (glTF +Z); sofa backs and bed headboards sit at +Y.
# Textures are the seamless tiles in tools/blender/textures (generated with the
# team's ElevenLabs image account, 1 Dec 2026).
import bpy, bmesh, math, os, random
from mathutils import Vector, noise

ROOT = globals().get('HD_ROOT') or os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(globals().get('__file__', '')))))
TEX = os.path.join(ROOT, 'tools', 'blender', 'textures')
OUT = os.path.join(ROOT, 'public', 'models')

# name: (texture file or None, metres per repeat, roughness, metallic, plain colour)
MATS = {
    'boucle': ('boucle.jpg', 0.35, 0.95, 0.0, None),
    'charcoal': ('charcoal.jpg', 0.30, 0.95, 0.0, None),
    'sage': ('sage.jpg', 0.50, 0.9, 0.0, None),
    'leather': ('leather.jpg', 0.60, 0.45, 0.0, None),
    'linen': ('linen.jpg', 0.40, 0.9, 0.0, None),
    'oak': ('oak.jpg', 0.80, 0.55, 0.0, None),
    'metal': (None, 1.0, 0.4, 0.7, (0.02, 0.02, 0.022, 1)),
    'walnut': ('walnut.jpg', 0.80, 0.5, 0.0, None),
    'bark': ('bark.jpg', 0.60, 0.95, 0.0, None),
    'foliage': ('foliage.jpg', 1.20, 0.85, 0.0, None),   # tree canopies
    'leaf': ('foliage.jpg', 0.45, 0.6, 0.0, None),       # house plants
    'leafcard': ('leafcard.png', 1.0, 0.7, 0.0, None),   # cut-out leaf sprays (make_leafcard.py)
    'leafcard_tree': ('leafcard_tree.png', 1.0, 0.8, 0.0, None),   # photographed sprays (make_leafcard_photo.py)
    'canopy': ('canopy.jpg', 0.9, 0.95, 0.0, None),      # the dark leaves deep inside a tree's crown
    # --- for the pieces modelled in forma (tools/forma, finished by forma_finish.py)
    'marble': ('marble.jpg', 1.20, 0.2, 0.0, None),
    'slate': ('slate.jpg', 0.90, 0.8, 0.0, None),
    'cast_iron': (None, 1.0, 0.55, 0.6, (0.035, 0.035, 0.04, 1)),
    'gloss_black': (None, 1.0, 0.12, 0.1, (0.012, 0.012, 0.014, 1)),
    'gloss_white': (None, 1.0, 0.16, 0.0, (0.9, 0.9, 0.88, 1)),
    'chrome': (None, 1.0, 0.12, 1.0, (0.78, 0.8, 0.82, 1)),
    'brass': (None, 1.0, 0.25, 1.0, (0.72, 0.53, 0.2, 1)),
    'mirror': (None, 1.0, 0.04, 1.0, (0.85, 0.88, 0.9, 1)),
    'ivory': (None, 1.0, 0.3, 0.0, (0.9, 0.88, 0.8, 1)),
    'soot': (None, 1.0, 0.95, 0.0, (0.012, 0.012, 0.012, 1)),
    'bottle': (None, 1.0, 0.15, 0.2, (0.02, 0.06, 0.03, 1)),
    'foil': (None, 1.0, 0.3, 0.6, (0.3, 0.03, 0.04, 1)),
    'water': (None, 1.0, 0.05, 0.0, (0.16, 0.45, 0.55, 1)),
    'fire': (None, 1.0, 0.4, 0.0, (1.0, 0.36, 0.06, 1)),      # glows (see material())
    'ember': ('ember.jpg', 0.2, 0.9, 0.0, (0.5, 0.15, 0.04, 1)),   # the texture is also what glows
    'shade': ('linen.jpg', 0.40, 0.9, 0.0, None),        # lampshade, lit from inside
    'ceramic': (None, 1.0, 0.55, 0.0, (0.80, 0.78, 0.74, 1)),
    'soil': (None, 1.0, 1.0, 0.0, (0.05, 0.035, 0.025, 1)),
    'white': (None, 1.0, 0.5, 0.0, (0.86, 0.86, 0.83, 1)),
    'steel': (None, 1.0, 0.38, 0.55, (0.55, 0.57, 0.6, 1)),
    'galv': (None, 1.0, 0.45, 0.9, (0.6, 0.63, 0.66, 1)),
    'book_a': (None, 1.0, 0.8, 0.0, (0.42, 0.12, 0.09, 1)),
    'book_b': (None, 1.0, 0.8, 0.0, (0.09, 0.2, 0.3, 1)),
    'book_c': (None, 1.0, 0.8, 0.0, (0.78, 0.72, 0.6, 1)),
    'book_d': (None, 1.0, 0.8, 0.0, (0.16, 0.3, 0.2, 1)),
}


def material(name):
    mat = bpy.data.materials.get('hd_' + name)
    if mat:
        return mat
    tex, _tile, rough, metal, colour = MATS[name]
    mat = bpy.data.materials.new('hd_' + name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    bsdf = next(n for n in nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metal
    if tex:
        img = bpy.data.images.load(os.path.join(TEX, tex), check_existing=True)
        node = nodes.new('ShaderNodeTexImage')
        node.image = img
        mat.node_tree.links.new(node.outputs['Color'], bsdf.inputs['Base Color'])
        if name.startswith('leafcard'):
            mat.node_tree.links.new(node.outputs['Alpha'], bsdf.inputs['Alpha'])
    else:
        bsdf.inputs['Base Color'].default_value = colour
    if name == 'ember':
        mat.node_tree.links.new(node.outputs['Color'], bsdf.inputs['Emission Color'])
        bsdf.inputs['Emission Strength'].default_value = 3.0
    if name == 'fire':
        bsdf.inputs['Emission Color'].default_value = (1.0, 0.42, 0.08, 1)
        bsdf.inputs['Emission Strength'].default_value = 2.5
    if name == 'shade':
        bsdf.inputs['Emission Color'].default_value = (1.0, 0.86, 0.62, 1)
        bsdf.inputs['Emission Strength'].default_value = 0.6
    return mat


def box_uv(obj, tile):
    """Project UVs along each face's dominant axis at `tile` metres per repeat."""
    me = obj.data
    bm = bmesh.new()
    bm.from_mesh(me)
    uv = bm.loops.layers.uv.verify()
    mw = obj.matrix_world
    for f in bm.faces:
        n = (mw.to_3x3() @ f.normal).normalized()
        ax = max(range(3), key=lambda i: abs(n[i]))
        a, b = [i for i in range(3) if i != ax]
        for l in f.loops:
            w = mw @ l.vert.co
            l[uv].uv = (w[a] / tile, w[b] / tile)
    bm.to_mesh(me)
    bm.free()


def finish(obj, mat, bevel, segments=3):
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bevel > 0:
        m = obj.modifiers.new('bevel', 'BEVEL')
        m.width = bevel
        m.segments = segments
        m.limit_method = 'ANGLE'
        bpy.ops.object.modifier_apply(modifier=m.name)
    for p in obj.data.polygons:
        p.use_smooth = True
    obj.data.materials.append(material(mat))
    bpy.context.view_layer.update()
    box_uv(obj, MATS[mat][1])
    return obj


def box(size, centre, z0, mat, bevel=0.03, rot_x=0.0, segments=3):
    """A rounded box `size` (x, y, z) centred on (x, y), its base at z0."""
    bpy.ops.mesh.primitive_cube_add(size=1, location=(centre[0], centre[1], z0 + size[2] / 2))
    o = bpy.context.active_object
    o.scale = size
    o.rotation_euler.x = rot_x
    return finish(o, mat, bevel, segments)


_blown = {}


def _inflate(aspect, plump, seed):
    """Two square panels sewn round the edge and blown up by the cloth solver: the seams
    pucker, the corners stay thin and pointed, the middle domes. Unit width; kept, so a
    sofa's cushions cost one run each shape."""
    key = (round(aspect, 1), round(plump, 1), seed)
    if key in _blown:
        return _blown[key].copy()
    n = 26
    nz = max(10, round(n * aspect))
    random.seed(seed)
    bm = bmesh.new()
    front, back = {}, {}
    for i in range(n + 1):
        for k in range(nz + 1):
            x, z = i / n - 0.5, (k / nz - 0.5) * aspect
            rim = i in (0, n) or k in (0, nz)
            j = random.uniform(-0.002, 0.002)
            front[i, k] = bm.verts.new((x, 0.0 if rim else -0.012 + j, z))
            back[i, k] = front[i, k] if rim else bm.verts.new((x, 0.012 + j, z))
    for i in range(n):
        for k in range(nz):
            q = [(i, k), (i + 1, k), (i + 1, k + 1), (i, k + 1)]
            bm.faces.new([front[c] for c in q])
            bm.faces.new([back[c] for c in reversed(q)])
    me = bpy.data.meshes.new('blown')
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new('blown', me)
    bpy.context.collection.objects.link(o)
    sc = bpy.context.scene
    grav, sc.use_gravity = sc.use_gravity, False
    m = o.modifiers.new('cloth', 'CLOTH')
    st = m.settings
    st.quality, st.mass = 8, 0.25
    st.tension_stiffness = st.compression_stiffness = 28
    st.shear_stiffness, st.bending_stiffness = 12, 0.12
    st.use_pressure, st.uniform_pressure_force = True, 5.0 * plump
    st.air_damping = 4
    m.point_cache.frame_start, m.point_cache.frame_end = 1, 45
    sc.frame_start, sc.frame_end = 1, 45
    for f in range(1, 46):
        sc.frame_set(f)
    out = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    sc.frame_set(1)
    sc.use_gravity = grav
    bpy.data.objects.remove(o, do_unlink=True)
    _blown[key] = out
    return out.copy()


def cushion(size, centre, z0, mat, rot_x=0.0, rot_z=0.0, plump=1.0, seed=1, faces=820, chop=0.0):
    """A loose cushion or pillow `size` (x, y thick, z tall), standing on z0. `chop` presses
    the top edge down in the middle, the way a dressed cushion sits."""
    w, t, h = size
    me = _inflate(h / w, plump, seed)
    vs = me.vertices
    lo = [min(v.co[a] for v in vs) for a in range(3)]
    hi = [max(v.co[a] for v in vs) for a in range(3)]
    for v in vs:
        p = [(v.co[a] - (lo[a] + hi[a]) / 2) / max(1e-6, hi[a] - lo[a]) for a in range(3)]
        # Blown square, the sides draw in and the corners stand out like ears. A sewn
        # cushion is cut fuller along its sides, so give most of that back.
        u, k = 2 * p[0], 2 * p[2]
        ear = 1 - 0.09 * (abs(u * k)) ** 5
        p[0], p[2] = p[0] * (1 + 0.24 * (1 - k * k)) * ear, p[2] * (1 + 0.24 * (1 - u * u)) * ear
        dent = chop * max(0.0, 1 - (p[0] / 0.32) ** 2) * max(0.0, p[2] + 0.1) / 0.6
        v.co = (p[0] * w, p[1] * t * (1 + dent), p[2] * h - dent * h * 0.34)
    o = bpy.data.objects.new('cushion', me)
    bpy.context.collection.objects.link(o)
    o.location = (centre[0], centre[1], z0 + h / 2)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True)
    m = o.modifiers.new('even', 'SMOOTH')      # stuffing evens out the small puckers
    m.factor, m.iterations = 0.5, 7
    bpy.ops.object.modifier_apply(modifier=m.name)
    d = o.modifiers.new('thin', 'DECIMATE')
    d.ratio = min(1.0, faces / (len(me.polygons) * 2))
    bpy.ops.object.modifier_apply(modifier=d.name)
    o = finish(o, mat, 0.0)     # the weave is laid on before it is tilted, so it follows
    o.rotation_euler = (rot_x, 0.0, rot_z)
    return o


def seat_cushion(size, centre, z0, mat, seed=1, crown=0.028):
    """A box cushion for sitting on: soft square edges, a domed top, a front that swells a
    little, light creases by the corners, and piping round the top seam."""
    w, d, h = size
    nx, ny, nz = max(6, round(w / 0.07)), max(6, round(d / 0.07)), 4
    bpy.ops.mesh.primitive_cube_add(size=1, location=(centre[0], centre[1], z0 + h / 2))
    o = bpy.context.active_object
    bm = bmesh.new()
    seen = {}
    def vert(p):
        key = tuple(round(c, 5) for c in p)
        if key not in seen:
            seen[key] = bm.verts.new(p)
        return seen[key]
    r = min(0.045, h * 0.32)
    def shape(u, v, s):          # -1..1 each
        p = [u * w / 2, v * d / 2, s * h / 2]
        half = (w / 2, d / 2, h / 2)
        inner = [max(-(half[a] - r), min(half[a] - r, p[a])) for a in range(3)]
        off = Vector([p[a] - inner[a] for a in range(3)])
        if off.length > r:
            off = off.normalized() * r
        x, y, z = (inner[a] + off[a] for a in range(3))
        dome = max(0.0, 1 - u ** 4) * max(0.0, 1 - v ** 4)
        z += (crown if s > 0 else 0.0) * dome * max(0.0, s) + 0.006 * noise.noise(Vector((x * 7 + seed, y * 7, seed * 2.1))) * max(0.0, s)
        swell = 0.014 * (1 - s * s)
        x += swell * u ** 5 * max(0.0, 1 - v ** 4) * 0.4
        y += swell * v ** 5 * max(0.0, 1 - u ** 4)
        edge = max(abs(u), abs(v)) ** 6          # gathers where the panels are sewn
        z += edge * 0.0035 * math.sin((x + y) * 95 + seed) * (1 if s > 0 else 0)
        return (x, y, z)
    grid = lambda n: [-1 + 2 * i / n for i in range(n + 1)]
    gx, gy, gz = grid(nx), grid(ny), grid(nz)
    def sheet(A, B, f, flip):
        for i in range(len(A) - 1):
            for k in range(len(B) - 1):
                q = [f(A[i], B[k]), f(A[i + 1], B[k]), f(A[i + 1], B[k + 1]), f(A[i], B[k + 1])]
                vs = [vert(shape(*c)) for c in (reversed(q) if flip else q)]
                if len(set(vs)) == 4:
                    bm.faces.new(vs)
    sheet(gx, gy, lambda a, b: (a, b, 1), False)
    sheet(gx, gz, lambda a, b: (a, -1, b), False)
    sheet(gx, gz, lambda a, b: (a, 1, b), True)
    sheet(gy, gz, lambda a, b: (1, a, b), False)
    sheet(gy, gz, lambda a, b: (-1, a, b), True)
    bm.to_mesh(o.data)
    bm.free()
    o = finish(o, mat, 0.0)
    # Piping, a cord sewn into the top seam.
    ring, c = [], r * 0.72
    zt = h / 2 - r * 0.30
    for sx, sy, a0 in ((1, -1, -90), (1, 1, 0), (-1, 1, 90), (-1, -1, 180)):
        for s in range(4):
            a = math.radians(a0 + s * 30)
            ring.append((sx * (w / 2 - r) + math.cos(a) * (r * 0.98), sy * (d / 2 - r) + math.sin(a) * (r * 0.98 + 0.004), zt))
    cu = bpy.data.curves.new('pipe', 'CURVE')
    cu.dimensions, cu.bevel_depth, cu.bevel_resolution = '3D', 0.0045, 0
    sp = cu.splines.new('POLY')
    sp.points.add(len(ring) - 1)
    for p, co in zip(sp.points, ring):
        p.co = (*co, 1)
    sp.use_cyclic_u = True
    tmp = bpy.data.objects.new('pipe', cu)
    bpy.context.collection.objects.link(tmp)
    bpy.context.view_layer.update()
    pipe = bpy.data.objects.new('piping', bpy.data.meshes.new_from_object(tmp.evaluated_get(bpy.context.evaluated_depsgraph_get())))
    bpy.data.objects.remove(tmp, do_unlink=True)
    bpy.context.collection.objects.link(pipe)
    pipe.location = o.location
    pipe.data.materials.clear()
    pipe = finish(pipe, mat, 0.0)
    bpy.ops.object.select_all(action='DESELECT')
    pipe.select_set(True)
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    for q in (o, pipe):
        q.data.uv_layers[0].name = 'UVMap'
    bpy.ops.object.join()
    return bpy.context.active_object


def cyl(r, h, centre, z0, mat, rot=(0, 0, 0), bevel=0.0):
    bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=h, vertices=20, location=(centre[0], centre[1], z0 + h / 2))
    o = bpy.context.active_object
    o.rotation_euler = rot
    return finish(o, mat, bevel, 2)


def legs(w, d, h, mat, inset=0.09, r=0.025, square=False):
    parts = []
    for sx in (-1, 1):
        for sy in (-1, 1):
            c = (sx * (w / 2 - inset), sy * (d / 2 - inset))
            parts.append(box((r * 2, r * 2, h), c, 0, mat, 0.004, segments=1) if square else cyl(r, h, c, 0, mat))
    return parts


def join(name, parts):
    bpy.ops.object.select_all(action='DESELECT')
    for p in parts:
        # One UV layer name for every part. Blender keeps layers apart by name when
        # it joins, and a part left on a second layer exports with no texture at all.
        if p.data.uv_layers:
            p.data.uv_layers[0].name = 'UVMap'
        p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    o = bpy.context.active_object
    o.name = name
    o.data.name = name
    # Origin on the floor at the centre of the footprint.
    bpy.context.scene.cursor.location = (0, 0, 0)
    bpy.ops.object.origin_set(type='ORIGIN_CURSOR')
    return o


def tuck(parts, side=None, front=None):
    """Draw bedclothes and cushions in to the catalogue box. The app scales a model until
    its outline fits the item's footprint, so a duvet hanging 8 cm past the frame made the
    whole bed 8 % smaller and left a gap at the wall. `side` and `front` are (from, limit)
    in metres: what lies beyond `from` is closed up evenly so the furthest reaches `limit`.
    One scale for all the parts, so a throw stays outside the duvet it lies on."""
    bpy.context.view_layer.update()
    pts = [p.matrix_world @ v.co for p in parts for v in p.data.vertices]
    far = max(abs(q.x) for q in pts), max(-q.y for q in pts)

    def close(v, span, most):
        if not span or v <= span[0] or most <= span[1]:
            return v
        return span[0] + (v - span[0]) * (span[1] - span[0]) / (most - span[0])
    for p in parts:
        back = p.matrix_world.inverted()
        for v in p.data.vertices:
            q = p.matrix_world @ v.co
            q.x = math.copysign(close(abs(q.x), side, far[0]), q.x)
            q.y = -close(-q.y, front, far[1])
            v.co = back @ q
        p.data.update()


def sofa(name, w, d, seats, fabric, leg_mat='oak', arm=0.18, leg_h=0.12, soft=0.05, chaise=None, right_arm=True):
    """Straight sofa, or an L-shape when `chaise` = (width, extra depth)."""
    back_t, base_h, seat_h, arm_h = 0.20, 0.20, 0.16, 0.50
    main_d = d if not chaise else d - chaise[1]
    y_back = d / 2                      # outer face of the back
    y_front = y_back - main_d           # front edge of the main run
    yc = (y_back + y_front) / 2
    parts = legs(w, main_d, leg_h, leg_mat, r=0.022 if leg_mat == 'metal' else 0.028)
    for p in parts:
        p.location.y += yc
    parts.append(box((w, main_d, base_h), (0, yc), leg_h, fabric, 0.03))
    x_l = -w / 2 + arm
    x_r = w / 2 - (arm if right_arm else 0)
    parts.append(box((arm, main_d, arm_h), (-w / 2 + arm / 2, yc), leg_h, fabric, soft))
    if right_arm:
        parts.append(box((arm, main_d, arm_h), (w / 2 - arm / 2, yc), leg_h, fabric, soft))
    parts.append(box((x_r - x_l, back_t, 0.50), ((x_l + x_r) / 2, y_back - back_t / 2), leg_h + base_h, fabric, soft))
    seat_z = leg_h + base_h
    y_seat_back = y_back - back_t
    widths = [(x_r - x_l) / seats] * seats
    if chaise:
        cw, cd = chaise
        rest = (x_r - x_l - cw) / (seats - 1)
        widths = [rest] * (seats - 1) + [cw]
        cx = x_r - cw / 2
        parts.append(box((cw, cd + 0.04, base_h), (cx, y_front - cd / 2 + 0.02), leg_h, fabric, 0.03))
        for sx in (-1, 1):
            parts.append(cyl(0.028, leg_h, (cx + sx * (cw / 2 - 0.09), -d / 2 + 0.09), 0, leg_mat))
    x = x_l
    soft_parts = len(parts)
    for i, sw in enumerate(widths):
        long = chaise and i == seats - 1
        y0 = (-d / 2 if long else y_front) + 0.015
        sd = y_seat_back - y0
        parts.append(seat_cushion((sw - 0.012, sd, seat_h), (x + sw / 2, y0 + sd / 2), seat_z, fabric, seed=i + 1))
        parts.append(cushion((sw + 0.01, 0.25, 0.41), (x + sw / 2, y_seat_back - 0.105), seat_z + seat_h - 0.035, fabric, rot_x=math.radians(-10), plump=1.3, seed=i % 2 + 1, faces=900, chop=0.10))
        x += sw
    tuck(parts[soft_parts:], side=(w / 2 - 0.07, w / 2 - 0.002), front=(d / 2 - 0.07, d / 2 - 0.002))
    return join(name, parts)


def sofa_bed(name, w, d, fabric, accent):
    leg_h = 0.12
    parts = legs(w, d, leg_h, 'oak', square=True, r=0.025)
    parts.append(box((w, d, 0.16), (0, 0), leg_h, 'oak', 0.012))
    parts.append(box((w - 0.04, d - 0.24, 0.18), (0, -0.10), leg_h + 0.16, fabric, 0.05, segments=4))
    parts.append(box((w - 0.04, 0.22, 0.46), (0, d / 2 - 0.16), leg_h + 0.30, fabric, 0.06, rot_x=math.radians(14), segments=4))
    for sx in (-1, 1):
        parts.append(cyl(0.10, d - 0.34, (sx * (w / 2 - 0.14), -0.12), leg_h + 0.34, fabric, rot=(math.radians(90), 0, 0), bevel=0.03))
    for sx in (-1, 1):
        parts.append(cushion((0.48, 0.20, 0.46), (sx * 0.38, d / 2 - 0.36), leg_h + 0.33, accent, rot_x=math.radians(-18), rot_z=math.radians(sx * 5), seed=2 + sx, chop=0.16))
    return join(name, parts)


def drape(size, centre, z, mat, onto, puff=0.0, seed=1, faces=2600, cells=0.035):
    """A sheet of cloth `size` (x, y) let fall from height `z` over the solids in `onto`
    by Blender's cloth solver, then thinned to about `faces` triangles. A little too big
    for what it lies on, so it settles into folds. `puff` blows a duvet up a touch."""
    scene = bpy.context.scene
    nx, ny = max(8, round(size[0] / cells)), max(8, round(size[1] / cells))
    bpy.ops.mesh.primitive_grid_add(x_subdivisions=nx, y_subdivisions=ny, size=1, location=(centre[0], centre[1], z))
    o = bpy.context.active_object
    o.scale = (size[0], size[1], 1)
    bpy.ops.object.transform_apply(scale=True)
    random.seed(seed)
    for v in o.data.vertices:   # nobody lays a sheet dead flat: this is where folds start
        v.co.z += 0.018 * noise.noise(Vector((v.co.x * 3.1 + seed, v.co.y * 2.3, seed))) + random.uniform(-0.001, 0.001)
    helpers = []
    for s in onto:              # collide with copies, so the real parts stay untouched
        c = s.copy()
        c.data = s.data.copy()
        bpy.context.collection.objects.link(c)
        c.modifiers.new('hit', 'COLLISION')
        c.collision.thickness_outer = 0.008
        c.collision.cloth_friction = 18
        helpers.append(c)
    m = o.modifiers.new('cloth', 'CLOTH')
    st = m.settings
    st.quality, st.mass = 7, 0.35
    st.tension_stiffness = st.compression_stiffness = 14
    st.shear_stiffness, st.bending_stiffness = 6, 0.9 if puff else 0.35
    st.shrink_min = -0.045      # the cloth is 4.5 % bigger than its cut: slack for wrinkles
    if puff:
        st.use_pressure, st.uniform_pressure_force = False, 0
    m.collision_settings.distance_min = 0.006
    m.collision_settings.use_self_collision = True
    m.collision_settings.self_distance_min = 0.006
    m.point_cache.frame_start, m.point_cache.frame_end = 1, 70
    scene.frame_start, scene.frame_end = 1, 70
    for f in range(1, 71):
        scene.frame_set(f)
    me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    old = o.data
    o.modifiers.clear()
    o.data = me
    bpy.data.meshes.remove(old)
    for c in helpers:
        bpy.data.objects.remove(c, do_unlink=True)
    scene.frame_set(1)
    # The solver leaves the top almost ironed. Slept-in creases: thin ridges along
    # the warped contours of a noise field, deeper on a duvet than on a throw.
    depth = 0.013 if puff else 0.006
    for v in o.data.vertices:
        x, y = v.co.x, v.co.y
        wx = x + 0.22 * noise.noise(Vector((x * 1.7, y * 1.7, seed + 3.0)))
        wy = y + 0.22 * noise.noise(Vector((x * 1.7, y * 1.7, seed + 9.0)))
        crease = 0.0
        for k, (fx, fy, amp) in enumerate(((2.6, 1.1, 1.0), (1.3, 3.4, 0.7), (5.2, 3.9, 0.35))):
            n = noise.noise(Vector((wx * fx, wy * fy, seed * 1.3 + k * 5.0)))
            crease += amp * (max(0.0, 1.0 - abs(n) * 5.0) ** 2 + 0.6 * n)
        v.co.z += depth * crease
    bpy.context.view_layer.objects.active = o
    if puff:
        t = o.modifiers.new('thick', 'SOLIDIFY')
        t.thickness, t.offset = puff, 1
        s = o.modifiers.new('soft', 'SMOOTH')
        s.factor, s.iterations = 0.4, 3
    d = o.modifiers.new('thin', 'DECIMATE')
    tris = len(o.data.polygons) * 2 * (2 if puff else 1)
    d.ratio = min(1.0, faces / tris)
    for mod in list(o.modifiers):
        bpy.ops.object.modifier_apply(modifier=mod.name)
    # Flat, metre-true UVs from above: the folds are shallow enough.
    uv = o.data.uv_layers[0] if o.data.uv_layers else o.data.uv_layers.new()
    uv.name = 'UVMap'
    tile = MATS[mat][1]
    for loop in o.data.loops:
        co = o.data.vertices[loop.vertex_index].co
        uv.data[loop.index].uv = (co.x / tile, (co.y + co.z) / tile)
    o.data.materials.clear()
    o.data.materials.append(material(mat))
    for p in o.data.polygons:
        p.use_smooth = True
    return o


def bed(name, w, l, head_h, frame, head, throw, pillows=2, platform=False):
    y_head = l / 2
    parts = []
    if platform:
        parts += legs(w - 0.20, l - 0.30, 0.18, frame, square=True, r=0.035)
        parts.append(box((w, l - 0.05, 0.10), (0, -0.025), 0.18, frame, 0.012))
        top = 0.28
        parts.append(box((w, 0.05, head_h), (0, y_head - 0.025), 0, head, 0.012))
    else:
        parts += legs(w - 0.06, l - 0.18, 0.06, 'metal', r=0.03)
        parts.append(box((w, l - 0.10, 0.28), (0, -0.05), 0.06, frame, 0.035))
        top = 0.34
        parts.append(box((w + 0.06, 0.12, head_h), (0, y_head - 0.06), 0, head, 0.05, segments=4))
    head_face = y_head - (0.05 if platform else 0.12)
    mw, ml = w - (0.10 if platform else 0.08), l - (0.14 if platform else 0.20)
    my = head_face - 0.02 - ml / 2
    mattress = box((mw, ml, 0.24), (0, my), top, 'linen', 0.06, segments=4)
    parts.append(mattress)
    # What the bedclothes can come to rest on besides the mattress: the frame under it.
    base = [p for p in parts if p.dimensions.x > w * 0.9 and p.dimensions.y > l * 0.7]
    m_top = top + 0.24
    # Duvet over the lower two thirds, and a coloured throw across the foot.
    dl = ml * 0.66
    duvet = drape((mw + 0.34, dl + 0.14), (0, my - ml / 2 + dl / 2 - 0.05), m_top + 0.05, 'linen', base, puff=0.028, seed=3, faces=3600)
    parts.append(duvet)
    cover = drape((mw + 0.40, 0.58), (0, my - ml / 2 + 0.46), m_top + 0.11, throw, base + [duvet], seed=8, faces=1500)
    parts.append(cover)
    reach = (w if platform else w + 0.06) / 2 - 0.002
    tuck([duvet, cover], side=(mw / 2, reach), front=(ml / 2 - my, l / 2 - 0.002))
    pw = min(0.72, (mw - 0.10) / pillows)
    for i in range(pillows):
        px = (i - (pillows - 1) / 2) * (pw + 0.04)
        # Propped upright against the headboard, top leaning back onto it.
        parts.append(cushion((pw + 0.02, 0.23, 0.46), (px, head_face - 0.15), m_top - 0.045, 'linen', rot_x=math.radians(-20), rot_z=math.radians((-2, 3)[i % 2]), plump=1.2, seed=i + 1, faces=800, chop=0.07))
    # Scatter cushions rest against the pillows instead of standing on their own.
    for sx in ((-1, 1) if pillows > 1 else (0.6,)):
        parts.append(cushion((0.43, 0.18, 0.41), (sx * 0.27, head_face - 0.33), m_top - 0.035, throw, rot_x=math.radians(-27), rot_z=math.radians(-sx * 6), seed=4 + (sx > 0), chop=0.20))
    return join(name, parts)


def frustum(r_bottom, r_top, h, centre, z0, mat, verts=28):
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r_bottom, radius2=r_top, depth=h, location=(centre[0], centre[1], z0 + h / 2))
    return finish(bpy.context.active_object, mat, 0.0)


def ellipsoid(size, loc, rot, mat, segments=10, rings=6):
    """A flattened ball `size` (x, y, z): one leaf or blade, long axis on local Y."""
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segments, ring_count=rings, radius=0.5, location=loc)
    o = bpy.context.active_object
    o.scale = size
    o.rotation_euler = rot
    return finish(o, mat, 0.0)


def blob(radius, loc, mat, subdiv=2, squash=0.88, seed=0.0):
    """A lumpy ball of foliage: an icosphere pushed in and out by smooth noise."""
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=subdiv, radius=radius, location=loc)
    o = bpy.context.active_object
    for v in o.data.vertices:
        n = noise.noise(Vector(v.co) * (1.6 / radius) + Vector((seed, seed * 1.7, seed * 0.3)))
        v.co *= 1 + 0.2 * n
        v.co.z *= squash
    return finish(o, mat, 0.0)


def accent_chair(name, fabric='sage'):
    parts = legs(0.70, 0.72, 0.16, 'oak', inset=0.11, r=0.02)
    parts.append(box((0.62, 0.62, 0.10), (0, -0.02), 0.16, fabric, 0.03))
    parts.append(seat_cushion((0.50, 0.54, 0.14), (0, -0.075), 0.25, fabric, seed=2))
    tuck(parts[-1:], front=(0.28, 0.345))
    parts.append(box((0.70, 0.14, 0.54), (0, 0.29), 0.26, fabric, 0.06, rot_x=math.radians(-6), segments=4))
    for sx in (-1, 1):
        parts.append(box((0.11, 0.56, 0.30), (sx * 0.295, -0.04), 0.26, fabric, 0.05, segments=4))
    return join(name, parts)


def coffee_table(name):
    w, d, h = 1.10, 0.60, 0.40
    parts = legs(w, d, h - 0.035, 'metal', inset=0.05, r=0.0125, square=True)
    parts.append(box((w, d, 0.035), (0, 0), h - 0.035, 'walnut', 0.012))
    parts.append(box((w - 0.14, d - 0.14, 0.02), (0, 0), 0.12, 'walnut', 0.006))
    for sy in (-1, 1):
        parts.append(box((w - 0.10, 0.02, 0.02), (0, sy * (d / 2 - 0.05)), h - 0.055, 'metal', 0.003, segments=1))
    for sx in (-1, 1):
        parts.append(box((0.02, d - 0.10, 0.02), (sx * (w / 2 - 0.05), 0), h - 0.055, 'metal', 0.003, segments=1))
    return join(name, parts)


def floor_lamp(name):
    parts = [cyl(0.15, 0.02, (0, 0), 0, 'metal', bevel=0.004)]
    parts.append(cyl(0.011, 1.31, (0, 0), 0.02, 'metal'))
    parts.append(frustum(0.175, 0.14, 0.28, (0, 0), 1.32, 'shade'))
    return join(name, parts)


def pot(r_top, h):
    return [frustum(r_top * 0.74, r_top, h, (0, 0), 0, 'ceramic'), cyl(r_top * 0.93, 0.02, (0, 0), h - 0.03, 'soil')]


def large_plant(name):
    """Fiddle-leaf fig: a thin trunk with big leaves spiralling up it. 1.70 m."""
    random.seed(7)
    parts = pot(0.21, 0.38)
    parts.append(cyl(0.02, 1.02, (0, 0), 0.36, 'bark'))
    n = 24
    for i in range(n):
        t = i / (n - 1)
        z = 0.80 + t * 0.62
        az = math.radians(i * 137.5)
        length = 0.36 - 0.10 * t + random.uniform(-0.02, 0.02)
        tilt = math.radians(18 + 52 * t + random.uniform(-6, 6))
        tip = Vector((-math.sin(az) * math.cos(tilt), math.cos(az) * math.cos(tilt), math.sin(tilt)))
        loc = Vector((0, 0, z)) + tip * (length * 0.5)
        parts.append(ellipsoid((length * 0.58, length, 0.014), loc, (tilt, 0, az), 'leaf'))
    return join(name, parts)


def snake_plant(name):
    """Upright blades fanning out of a pot. 1.20 m."""
    random.seed(11)
    parts = pot(0.17, 0.30)
    for i in range(13):
        az = math.radians(i * 137.5)
        length = random.uniform(0.55, 0.92)
        tilt = math.radians(random.uniform(74, 88))
        r = 0.02 + 0.07 * (i / 12)
        tip = Vector((-math.sin(az) * math.cos(tilt), math.cos(az) * math.cos(tilt), math.sin(tilt)))
        base = Vector((-math.sin(az) * r, math.cos(az) * r, 0.27))
        parts.append(ellipsoid((0.075, length, 0.012), base + tip * (length * 0.5), (tilt, 0, az), 'leaf', segments=8))
    return join(name, parts)


def leaf_cards(sprays, centre, mat='leafcard'):
    """Cut-out leaf sprays as one mesh. Each spray is (stalk point, direction it grows,
    the way it faces, size). Normals fan out from `centre`, so the canopy shades as one
    soft mass instead of a pile of flat cards."""
    me = bpy.data.meshes.new('cards')
    bm = bmesh.new()
    uv = bm.loops.layers.uv.verify()
    for origin, up, facing, size in sprays:
        right = up.cross(facing).normalized()
        a, b = origin - right * size / 2, origin + right * size / 2
        face = bm.faces.new([bm.verts.new(p) for p in (a, b, b + up * size, a + up * size)])
        for loop, t in zip(face.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
            loop[uv].uv = t
        face.smooth = True
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new('cards', me)
    bpy.context.collection.objects.link(o)
    me.uv_layers[0].name = 'UVMap'  # the same layer as every other part, or the join keeps two
    me.materials.append(material(mat))
    me.normals_split_custom_set_from_vertices([(v.co - centre).normalized() for v in me.vertices])
    return o


def fit(o, width, height):
    """Scale a finished model to `width` across and `height` tall, on the floor."""
    d = o.dimensions
    k = width / max(d.x, d.y)
    o.scale = (k, k, height / d.z)
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return o


def trunk(r, h, mat, seed, lean=0.08, rings=10, verts=10):
    """A trunk that grows the way trunks do: it flares into the ground, leans and
    bends a little on the way up, and thins toward the crown. Returns the object
    and its spine, a function from 0..1 up the trunk to a point."""
    rnd = random.Random(seed * 7 + 3)
    ax, ay = rnd.uniform(-1, 1) * lean * h, rnd.uniform(-1, 1) * lean * h
    px, py = rnd.uniform(0, math.tau), rnd.uniform(0, math.tau)
    wob = 0.55 * lean * h

    def spine(t):
        ease = t * t * (3 - 2 * t)          # upright where it leaves the ground
        sway = t * (1 - t) * 2              # the bend is in the middle, not at the ends
        return Vector((ax * ease + wob * math.sin(t * 4.6 + px) * sway,
                       ay * ease + wob * math.sin(t * 3.7 + py) * sway, t * h))

    me = bpy.data.meshes.new('trunk')
    bm = bmesh.new()
    loops = []
    for i in range(rings + 1):
        t = i / rings
        c = spine(t)
        rad = r * (1 - 0.5 * t) + r * 0.6 * math.exp(-t * 14)   # taper, plus the root flare
        ring = []
        for k in range(verts):
            a = k / verts * math.tau
            lump = 1 + 0.08 * math.sin(k * 2.3 + i * 1.7 + px)   # not a perfect tube
            ring.append(bm.verts.new(c + Vector((math.cos(a) * rad * lump, math.sin(a) * rad * lump, 0))))
        loops.append(ring)
    for i in range(rings):
        for k in range(verts):
            bm.faces.new([loops[i][k], loops[i][(k + 1) % verts], loops[i + 1][(k + 1) % verts], loops[i + 1][k]])
    bm.faces.new(loops[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new('trunk', me)
    bpy.context.collection.objects.link(o)
    return finish(o, mat, 0.0), spine


def tree(name, radius, height, trunk_r, subdiv=2, seed=1):
    """A broadleaf tree: bark trunk and limbs, a leafy canopy, and cut-out leaf sprays
    over it that break up the outline and give it depth."""
    random.seed(seed)
    centre = height - radius * 0.95
    trunk_h = centre + radius * 0.2
    stem, spine = trunk(trunk_r, trunk_h, 'bark', seed)
    parts = [stem]
    # The crown sits on the trunk wherever its bend has carried it.
    top = spine(centre / trunk_h)
    lead = Vector((top.x, top.y, 0))
    c0 = Vector((top.x, top.y, centre))
    lumps = [(c0, radius * 0.56)]
    for i in range(6):
        az = math.radians(i * 60 + random.uniform(-14, 14))
        dist = radius * random.uniform(0.36, 0.44)
        z = centre + radius * random.uniform(-0.2, 0.2)
        lumps.append((lead + Vector((math.cos(az) * dist, math.sin(az) * dist, z)), radius * random.uniform(0.34, 0.42)))
    lumps.append((lead + Vector((radius * 0.05, -radius * 0.04, centre + radius * 0.42)), radius * 0.4))
    for i, (c, r) in enumerate(lumps):
        parts.append(blob(r * 0.93, tuple(c), 'canopy', subdiv, seed=seed + i))
    # Limbs from the trunk out to the side lumps, where they show through the leaves.
    fork = spine((centre - radius * 0.55) / trunk_h)
    for c, r in lumps[1:7:2]:
        v = c - fork
        bpy.ops.mesh.primitive_cone_add(vertices=8, radius1=trunk_r * 0.42, radius2=trunk_r * 0.16, depth=v.length, location=tuple(fork + v / 2))
        limb = bpy.context.active_object
        limb.rotation_euler = v.to_track_quat('Z', 'Y').to_euler()
        parts.append(finish(limb, 'bark', 0.0))
    sprays = []
    for bi, (c, r) in enumerate(lumps):
        n = max(56, round(130 * (r / (radius * 0.56)) ** 2))
        for k in range(n):
            z = 1 - 2 * (k + 0.5) / n
            ang = k * 2.39996 + bi
            ring = math.sqrt(max(0.0, 1 - z * z))
            out = Vector((math.cos(ang) * ring, math.sin(ang) * ring, z))
            if out.z < -0.75:
                continue  # nobody sees the underside; a few stragglers are enough
            p = c + Vector((out.x * r, out.y * r, out.z * r * 0.88)) * 0.86
            if any(o is not c and (p - o).length < q * 0.55 for o, q in lumps):
                continue  # buried inside a neighbouring lump
            jitter = Vector((random.uniform(-1, 1), random.uniform(-1, 1), random.uniform(-1, 1)))
            size = r * random.uniform(0.9, 1.35)
            if random.random() < 0.45:
                # A spray growing outwards: this is what frays the silhouette.
                up = (out + jitter * 0.4).normalized()
                facing = up.cross(jitter).normalized()
                sprays.append((p - up * size * 0.25, up, facing, size))
            else:
                # A spray lying on the canopy, facing out.
                facing = (out + jitter * 0.45).normalized()
                up = facing.cross(jitter).normalized()
                sprays.append((p - up * size * 0.5, up, facing, size))
    parts.append(leaf_cards(sprays, c0, 'leafcard_tree'))
    return fit(join(name, parts), radius * 2, height)


def rbox(size, loc, mat, bevel=0.01, rot=(0, 0, 0), segments=2):
    """A rounded box `size` centred on `loc` (x, y, z), turned by `rot`."""
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    o = bpy.context.active_object
    o.scale = size
    o.rotation_euler = rot
    return finish(o, mat, bevel, segments)


def fronts(w, h, z0, y, rows, cols, mat, handle='metal', gap=0.006, vertical=False):
    """Door or drawer fronts on the -Y face: a `rows` x `cols` grid with handles."""
    parts = []
    fw, fh = (w - gap * (cols + 1)) / cols, (h - gap * (rows + 1)) / rows
    for r in range(rows):
        for c in range(cols):
            cx = -w / 2 + gap + fw / 2 + c * (fw + gap)
            cz = z0 + gap + fh / 2 + r * (fh + gap)
            parts.append(rbox((fw, 0.018, fh), (cx, y - 0.009, cz), mat, 0.004, segments=1))
            if vertical:   # doors: a tall pull near the meeting edge
                hx = cx + (fw / 2 - 0.04) * (1 if c < cols / 2 else -1)
                parts.append(rbox((0.012, 0.014, 0.16), (hx, y - 0.025, z0 + h * 0.5), handle, 0.003, segments=1))
            else:          # drawers: a bar across the top third
                parts.append(rbox((min(0.16, fw * 0.4), 0.014, 0.012), (cx, y - 0.025, cz + fh * 0.2), handle, 0.003, segments=1))
    return parts


def cabinet(name, w, d, h, body, front, rows, cols, leg_h=0.0, leg_mat='oak', plinth=0.0, doors=False):
    parts = []
    base = leg_h + plinth
    if leg_h:
        parts += legs(w, d, leg_h, leg_mat, inset=0.06, r=0.02)
    if plinth:
        parts.append(rbox((w - 0.04, d - 0.05, plinth), (0, 0.01, plinth / 2), body, 0.003, segments=1))
    parts.append(rbox((w, d - 0.018, h - base), (0, 0.009, base + (h - base) / 2), body, 0.006))
    parts += fronts(w, h - base, base, -d / 2 + 0.018, rows, cols, front, vertical=doors)
    return join(name, parts)


def bookshelf(name, w, d, h, wood, shelves, seed=3, fill=0.8):
    random.seed(seed)
    t = 0.022
    parts = [rbox((t, d, h), (sx * (w / 2 - t / 2), 0, h / 2), wood, 0.003, segments=1) for sx in (-1, 1)]
    parts.append(rbox((w - 2 * t, 0.008, h), (0, d / 2 - 0.004, h / 2), wood, 0.0))
    levels = [0.04 + i * (h - 0.04 - t) / shelves for i in range(shelves + 1)]
    for z in levels:
        parts.append(rbox((w - 2 * t, d - 0.01, t), (0, -0.005, z + t / 2), wood, 0.003, segments=1))
    inner = w - 2 * t - 0.02
    for i in range(shelves):
        z = levels[i] + t
        room = levels[i + 1] - z - 0.02
        x = -inner / 2
        end = -inner / 2 + inner * random.uniform(fill - 0.25, fill)
        while x < end:
            bw = random.uniform(0.025, 0.05)
            bh = min(room, random.uniform(0.19, 0.27))
            parts.append(rbox((bw, d * 0.62, bh), (x + bw / 2, -0.02, z + bh / 2), random.choice(['book_a', 'book_b', 'book_c', 'book_d']), 0.002, segments=1))
            x += bw + 0.002
    return join(name, parts)


def table(name, w, d, h, top_mat, leg_mat, top_t=0.04, leg=0.06, inset=0.07, apron=True, shelf_z=0.0):
    parts = legs(w, d, h - top_t, leg_mat, inset=inset, r=leg / 2, square=True)
    parts.append(rbox((w, d, top_t), (0, 0, h - top_t / 2), top_mat, 0.012))
    if apron:
        for sy in (-1, 1):
            parts.append(rbox((w - 2 * inset, 0.02, 0.08), (0, sy * (d / 2 - inset), h - top_t - 0.04), leg_mat, 0.003, segments=1))
        for sx in (-1, 1):
            parts.append(rbox((0.02, d - 2 * inset, 0.08), (sx * (w / 2 - inset), 0, h - top_t - 0.04), leg_mat, 0.003, segments=1))
    if shelf_z:
        parts.append(rbox((w - 2 * inset, d - 2 * inset, 0.02), (0, 0, shelf_z), top_mat, 0.005, segments=1))
    return join(name, parts)


def desk(name, w, d, h, top_mat, ped_mat, leg_mat, steel_frame=False):
    """Desk with a three-drawer pedestal on the right and an open knee space."""
    top_t = 0.03
    parts = [rbox((w, d, top_t), (0, 0, h - top_t / 2), top_mat, 0.008)]
    pw, ph = 0.40, h - top_t - 0.06
    px = w / 2 - pw / 2 - 0.03
    parts.append(rbox((pw, d - 0.10, ph), (px, 0.02, 0.06 + ph / 2), ped_mat, 0.005))
    parts += [o for o in fronts(pw, ph, 0.06, -d / 2 + 0.07, 3, 1, ped_mat)]
    for o in parts[-6:]:
        o.location.x += px
    if steel_frame:   # a U-shaped leg frame on the left
        for sy in (-1, 1):
            parts.append(rbox((0.03, 0.03, h - top_t), (-w / 2 + 0.06, sy * (d / 2 - 0.06), (h - top_t) / 2), leg_mat, 0.003, segments=1))
        parts.append(rbox((0.03, d - 0.12, 0.03), (-w / 2 + 0.06, 0, 0.015), leg_mat, 0.003, segments=1))
        parts.append(rbox((0.03, 0.03, 0.06), (px - pw / 2 + 0.05, 0, 0.03), leg_mat, 0.003, segments=1))
        parts.append(rbox((0.03, 0.03, 0.06), (px + pw / 2 - 0.05, 0, 0.03), leg_mat, 0.003, segments=1))
    else:             # a panel leg on the left, feet under the pedestal
        parts.append(rbox((0.03, d - 0.06, h - top_t), (-w / 2 + 0.05, 0, (h - top_t) / 2), top_mat, 0.004, segments=1))
        parts.append(rbox((pw - 0.04, d - 0.14, 0.06), (px, 0.02, 0.03), leg_mat, 0.003, segments=1))
        parts.append(rbox((w - 0.50, 0.02, 0.30), (-0.20, d / 2 - 0.05, h - top_t - 0.15), top_mat, 0.003, segments=1))
    return join(name, parts)


def pedestal_table(name, r, h, top_mat):
    parts = [cyl(r, 0.03, (0, 0), h - 0.03, top_mat, bevel=0.006)]
    parts.append(cyl(0.022, h - 0.05, (0, 0), 0.02, 'metal'))
    parts.append(cyl(r * 0.62, 0.02, (0, 0), 0, 'metal', bevel=0.005))
    return join(name, parts)


def office_chair(name):
    parts = []
    for i in range(5):
        az = math.radians(i * 72)
        dx, dy = math.cos(az), math.sin(az)
        parts.append(rbox((0.27, 0.035, 0.025), (dx * 0.145, dy * 0.145, 0.075), 'metal', 0.006, rot=(0, 0, az), segments=1))
        parts.append(cyl(0.028, 0.035, (dx * 0.27, dy * 0.27), 0.012, 'metal', rot=(math.radians(90), 0, az + math.radians(90))))
    parts.append(cyl(0.028, 0.34, (0, 0), 0.07, 'steel'))
    parts.append(rbox((0.50, 0.48, 0.09), (0, -0.01, 0.47), 'charcoal', 0.035, segments=4))
    parts.append(rbox((0.06, 0.03, 0.34), (0, 0.24, 0.60), 'metal', 0.008, rot=(math.radians(-8), 0, 0), segments=1))
    parts.append(rbox((0.46, 0.07, 0.56), (0, 0.27, 0.81), 'charcoal', 0.03, rot=(math.radians(-8), 0, 0), segments=4))
    for sx in (-1, 1):
        parts.append(rbox((0.03, 0.03, 0.20), (sx * 0.27, 0.0, 0.58), 'metal', 0.006, segments=1))
        parts.append(rbox((0.05, 0.26, 0.03), (sx * 0.27, -0.02, 0.69), 'metal', 0.012, segments=2))
    return join(name, parts)


def bar_chair(name):
    seat_z = 0.72
    parts = []
    for sx in (-1, 1):
        for sy in (-1, 1):
            parts.append(rbox((0.025, 0.025, seat_z), (sx * 0.17, sy * 0.17, seat_z / 2), 'metal', 0.004, segments=1))
    for sy in (-1, 1):
        parts.append(rbox((0.34, 0.02, 0.02), (0, sy * 0.17, 0.28), 'metal', 0.004, segments=1))
    for sx in (-1, 1):
        parts.append(rbox((0.02, 0.34, 0.02), (sx * 0.17, 0, 0.28), 'metal', 0.004, segments=1))
    parts.append(rbox((0.39, 0.39, 0.07), (0, 0, seat_z + 0.035), 'leather', 0.028, segments=4))
    for sx in (-1, 1):
        parts.append(rbox((0.02, 0.02, 0.20), (sx * 0.15, 0.175, seat_z + 0.13), 'metal', 0.004, segments=1))
    parts.append(rbox((0.38, 0.035, 0.14), (0, 0.18, 0.91), 'leather', 0.015, segments=3))
    return join(name, parts)


def picnic_table(name):
    w, d, h = 1.50, 1.40, 0.75
    parts = []
    for i in range(5):   # table planks
        parts.append(rbox((w, 0.135, 0.04), (0, -0.28 + i * 0.14, h - 0.02), 'oak', 0.006, segments=1))
    for sy in (-1, 1):   # bench planks
        for j in range(2):
            parts.append(rbox((w, 0.125, 0.04), (0, sy * (0.56 + j * 0.13), 0.43), 'oak', 0.006, segments=1))
    for sx in (-1, 1):   # A-frames
        x = sx * 0.52
        parts.append(rbox((0.05, d - 0.04, 0.07), (x, 0, 0.375), 'oak', 0.005, segments=1))
        parts.append(rbox((0.05, 0.72, 0.07), (x, 0, h - 0.075), 'oak', 0.005, segments=1))
        for sy in (-1, 1):
            parts.append(rbox((0.05, 0.07, 0.80), (x, sy * 0.36, 0.36), 'oak', 0.005, rot=(math.radians(sy * 22), 0, 0), segments=1))
    return join(name, parts)


def watering_can(name):
    parts = [cyl(0.085, 0.19, (-0.045, 0), 0, 'galv', bevel=0.008)]
    parts.append(cyl(0.016, 0.20, (0.075, 0), 0.07, 'galv', rot=(0, math.radians(52), 0)))
    parts.append(frustum(0.014, 0.03, 0.035, (0.142, 0), 0.20, 'galv', verts=14))
    bpy.ops.mesh.primitive_torus_add(major_radius=0.07, minor_radius=0.008, major_segments=20, minor_segments=8, location=(-0.05, 0, 0.215), rotation=(math.radians(90), 0, 0))
    parts.append(finish(bpy.context.active_object, 'galv', 0.0))
    return join(name, parts)


def dining_chair(name, pad='boucle'):
    """Plain oak chair with a padded seat. 45 x 50 x 95."""
    t, seat_z = 0.035, 0.44
    parts = []
    for sx in (-1, 1):
        parts.append(rbox((t, t, seat_z), (sx * 0.195, -0.20, seat_z / 2), 'oak', 0.005, segments=1))
        parts.append(rbox((t, t, 0.95), (sx * 0.195, 0.215, 0.475), 'oak', 0.005, rot=(math.radians(-4), 0, 0), segments=1))
    parts.append(rbox((0.44, 0.44, 0.035), (0, -0.01, seat_z + 0.0175), 'oak', 0.008))
    parts.append(rbox((0.41, 0.41, 0.045), (0, -0.015, seat_z + 0.055), pad, 0.02, segments=3))
    parts.append(rbox((0.36, 0.022, 0.20), (0, 0.235, 0.82), 'oak', 0.008, rot=(math.radians(-4), 0, 0)))
    parts.append(rbox((0.36, 0.02, 0.03), (0, 0.222, 0.60), 'oak', 0.005, rot=(math.radians(-4), 0, 0), segments=1))
    return join(name, parts)


PACK = [
    # type, builder
    ('sofa_sectional_l', lambda n: sofa(n, 2.80, 1.70, 3, 'boucle', chaise=(1.00, 0.74), right_arm=False)),
    ('sofa_three_seat', lambda n: sofa(n, 2.20, 0.95, 3, 'charcoal')),
    ('sofa_loveseat', lambda n: sofa(n, 1.60, 0.92, 2, 'sage', soft=0.065)),
    ('sofa_leather', lambda n: sofa(n, 2.10, 0.95, 2, 'leather', leg_mat='metal', arm=0.14, leg_h=0.16, soft=0.04)),
    ('sofa_bed', lambda n: sofa_bed(n, 2.00, 1.00, 'charcoal', 'boucle')),
    ('bed_king_upholstered', lambda n: bed(n, 2.00, 2.15, 1.10, 'boucle', 'boucle', 'sage')),
    ('bed_platform_oak', lambda n: bed(n, 1.70, 2.15, 0.95, 'oak', 'oak', 'charcoal', platform=True)),
    ('bed_single_upholstered', lambda n: bed(n, 1.05, 2.05, 1.00, 'sage', 'sage', 'boucle', pillows=1)),
    # Replacements for existing catalogue types that drew at the wrong size.
    ('accent_chair', lambda n: accent_chair(n)),
    ('coffee_table', lambda n: coffee_table(n)),
    ('floor_lamp', lambda n: floor_lamp(n)),
    ('large_plant', lambda n: large_plant(n)),
    ('plant', lambda n: snake_plant(n)),
    ('tree', lambda n: tree(n, 1.60, 4.80, 0.17, subdiv=3, seed=1)),
    ('tree_small', lambda n: tree(n, 0.90, 2.60, 0.09, subdiv=2, seed=5)),
    # The bundled models the size test listed as known-undersized.
    ('sofa', lambda n: sofa(n, 2.00, 0.90, 2, 'charcoal', arm=0.16)),
    ('console', lambda n: table(n, 1.20, 0.35, 0.80, 'walnut', 'metal', top_t=0.03, leg=0.025, inset=0.04, apron=False, shelf_z=0.18)),
    ('bookshelf', lambda n: bookshelf(n, 0.90, 0.30, 2.00, 'oak', 5)),
    ('worn_bookshelf', lambda n: bookshelf(n, 0.90, 0.30, 1.80, 'walnut', 4, seed=8, fill=0.6)),
    ('wardrobe', lambda n: cabinet(n, 1.50, 0.60, 2.10, 'oak', 'oak', 1, 3, plinth=0.08, doors=True)),
    ('chest_of_drawers', lambda n: cabinet(n, 0.90, 0.45, 0.95, 'walnut', 'walnut', 4, 1, leg_h=0.12)),
    ('filing_cabinet', lambda n: cabinet(n, 0.45, 0.55, 1.10, 'steel', 'steel', 3, 1, plinth=0.03)),
    ('dining_table', lambda n: table(n, 1.60, 0.90, 0.75, 'oak', 'oak')),
    ('desk', lambda n: desk(n, 1.40, 0.70, 0.75, 'oak', 'white', 'metal')),
    ('metal_desk', lambda n: desk(n, 1.40, 0.70, 0.75, 'steel', 'steel', 'metal', steel_frame=True)),
    ('accent_table', lambda n: pedestal_table(n, 0.30, 0.52, 'walnut')),
    ('office_chair', lambda n: office_chair(n)),
    ('bar_chair', lambda n: bar_chair(n)),
    ('picnic_table', lambda n: picnic_table(n)),
    ('watering_can', lambda n: watering_can(n)),
    # The bundled dining chair was a carved gothic model.
    ('wooden_dining_chair', lambda n: dining_chair(n)),
]


def cut_out(path, names=('hd_leafcard', 'hd_leafcard_tree')):
    """Mark the leaf-spray material in an exported GLB as an alpha cut-out seen from
    both sides. Done on the file so it does not depend on the exporter's version."""
    import json, struct
    data = open(path, 'rb').read()
    magic, version, _total = struct.unpack('<III', data[:12])
    jlen, jtype = struct.unpack('<II', data[12:20])
    doc = json.loads(data[20:20 + jlen])
    rest = data[20 + jlen:]
    hit = False
    for m in doc.get('materials', []):
        if m.get('name') in names:
            m['alphaMode'], m['alphaCutoff'], m['doubleSided'] = 'MASK', 0.5, True
            hit = True
    if not hit:
        return
    js = json.dumps(doc, separators=(',', ':')).encode()
    js += b' ' * ((4 - len(js) % 4) % 4)
    with open(path, 'wb') as f:
        f.write(struct.pack('<III', magic, version, 20 + len(js) + len(rest)) + struct.pack('<II', len(js), jtype) + js + rest)


def build_all(export=True):
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete()
    for m in list(bpy.data.materials):
        if m.name.startswith('hd_'):
            bpy.data.materials.remove(m)
    report = []
    only = globals().get('HD_ONLY')
    for i, (name, make) in enumerate([p for p in PACK if not only or p[0] in only]):
        o = make(name)
        if export:
            bpy.ops.object.select_all(action='DESELECT')
            o.select_set(True)
            bpy.context.view_layer.objects.active = o
            path = os.path.join(OUT, name + '.glb')
            bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_apply=True, export_yup=True)
            cut_out(path)
            size = os.path.getsize(path)
        else:
            size = 0
        d = o.dimensions
        report.append(f'{name}: {d.x:.2f} x {d.y:.2f} x {d.z:.2f} m, {len(o.data.polygons)} faces, {size // 1024} KB')
        o.location.x = (i % 4) * 3.4
        o.location.y = -(i // 4) * 3.2
    print('\n'.join(report))


# HD_LIB: load the helpers only (forma_finish.py does), build nothing.
if not globals().get('HD_LIB'):
    build_all(export=globals().get('HD_EXPORT', True))
