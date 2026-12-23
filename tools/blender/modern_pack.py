# The modern pack: the pieces a flat-roofed modern house stands in. Stone piers to
# carry a porch or patio canopy, and the planting of a gravel front garden.
# Each was first seen in a finished AI render of the house, then built here (7 Dec 2026).
#
# Run headless, no window needed:
#
#   blender --background --factory-startup --python tools/blender/modern_pack.py
#   blender --background --factory-startup --python tools/blender/modern_pack.py -- boulder
#
# With HD_PREVIEW=<folder> in the environment it also renders one picture per model there.
# Uses the helpers and conventions of furniture_pack.py: metres, Z up, front faces -Y,
# origin on the floor at the centre of the footprint. Writes public/models/<type>.glb.
# The stone and rock textures come from tools/make-modern-textures.py.
import bpy, bmesh, math, os, random, sys
from mathutils import Vector, noise

ROOT = globals().get('HD_ROOT') or os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
_g = {'HD_ROOT': ROOT, 'HD_LIB': True, '__name__': 'pack'}
exec(compile(open(os.path.join(ROOT, 'tools', 'blender', 'furniture_pack.py'), encoding='utf-8').read(), 'furniture_pack.py', 'exec'), _g)
material, box_uv, MATS, cut_out, finish, rbox, cyl, join, fit, TEX, OUT = (
    _g[k] for k in ('material', 'box_uv', 'MATS', 'cut_out', 'finish', 'rbox', 'cyl', 'join', 'fit', 'TEX', 'OUT'))

# name: (texture file or None, metres per repeat, roughness, metallic, plain colour)
MATS.update({
    'ledgestone': ('ledgestone.jpg', 1.20, 0.95, 0.0, None),
    'rock': ('rock.jpg', 0.90, 0.92, 0.0, None),
    'cast_stone': (None, 1.0, 0.85, 0.0, (0.42, 0.41, 0.39, 1)),
    'fibre_cement': (None, 1.0, 0.8, 0.0, (0.035, 0.036, 0.04, 1)),
    'box_leaf': ('boxleaf.jpg', 0.24, 0.8, 0.0, None),
})
CARDS = ('hd_leafcard_grass',)


def card_material(kind):
    """A cut-out plant photo (tools/blender/textures/leafcard_<kind>.png)."""
    name = 'hd_leafcard_' + kind
    mat = bpy.data.materials.get(name)
    if mat:
        return mat
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    bsdf = next(n for n in nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Roughness'].default_value = 0.75
    node = nodes.new('ShaderNodeTexImage')
    node.image = bpy.data.images.load(os.path.join(TEX, 'leafcard_' + kind + '.png'), check_existing=True)
    mat.node_tree.links.new(node.outputs['Color'], bsdf.inputs['Base Color'])
    mat.node_tree.links.new(node.outputs['Alpha'], bsdf.inputs['Alpha'])
    return mat


def cards(sprays, centre, kind):
    """Cut-out plant cards as one mesh: (stalk point, direction it grows, the way it
    faces, size). Normals fan out from `centre` so the plant shades as one soft mass."""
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
    me.uv_layers[0].name = 'UVMap'
    me.materials.append(card_material(kind))
    me.normals_split_custom_set_from_vertices([((v.co - centre).normalized() + Vector((0, 0, 0.35))).normalized() for v in me.vertices])
    return o


def perp(up, angle):
    """A unit vector at right angles to `up`, turned `angle` round it."""
    f0 = up.cross(Vector((0, 0, 1)))
    f0 = Vector((1, 0, 0)) if f0.length < 1e-4 else f0.normalized()
    f1 = up.cross(f0).normalized()
    return f0 * math.cos(angle) + f1 * math.sin(angle)


# ---------------------------------------------------------------------------------
def stone_pier(name, w=0.60, h=2.60):
    """A square pier clad in stacked ledger stone, on a cast-stone footing and under
    a cast-stone cap: what carries the corner of a flat porch roof. 0.60 x 0.60 x 2.60."""
    foot, cap = 0.06, 0.07
    parts = [
        rbox((w, w, foot), (0, 0, foot / 2), 'cast_stone', 0.006, segments=1),
        rbox((w - 0.05, w - 0.05, h - foot - cap), (0, 0, foot + (h - foot - cap) / 2), 'ledgestone', 0.004, segments=1),
        rbox((w, w, cap), (0, 0, h - cap / 2), 'cast_stone', 0.006, segments=1),
    ]
    return join(name, parts)


def boulder(name, size=(0.95, 0.72, 0.52), seed=3.0):
    """A basalt garden boulder, half bedded in the gravel: broad lumps, a few flat
    cleft faces, a level underside. 0.95 x 0.72 x 0.52."""
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=4, radius=0.5, location=(0, 0, 0))
    o = bpy.context.active_object
    off = Vector((seed, seed * 1.7, seed * 0.3))
    # Cleft planes: anything outside one is pulled back onto it, as split rock is.
    random.seed(int(seed * 10))
    planes = []
    for _ in range(5):
        n = Vector((random.uniform(-1, 1), random.uniform(-1, 1), random.uniform(-0.1, 1))).normalized()
        planes.append((n, random.uniform(0.36, 0.46)))
    for v in o.data.vertices:
        p = Vector(v.co)
        p *= 1 + 0.26 * noise.noise(p * 2.1 + off) + 0.07 * noise.noise(p * 6.5 + off)
        for n, d in planes:
            over = p.dot(n) - d
            if over > 0:
                p -= n * over * 0.92
        v.co = p
    # Bed it: drop a third of it below the ground and cut it off level there.
    for v in o.data.vertices:
        v.co.z = max(v.co.z, -0.17)
    o.scale = (1, 1, 1)
    finish(o, 'rock', 0.0)
    o.name = o.data.name = name
    lo = [min(v.co[i] for v in o.data.vertices) for i in range(3)]
    hi = [max(v.co[i] for v in o.data.vertices) for i in range(3)]
    for v in o.data.vertices:
        v.co.x = (v.co.x - (lo[0] + hi[0]) / 2) * size[0] / (hi[0] - lo[0])
        v.co.y = (v.co.y - (lo[1] + hi[1]) / 2) * size[1] / (hi[1] - lo[1])
        v.co.z = (v.co.z - lo[2]) * size[2] / (hi[2] - lo[2])
    box_uv(o, MATS['rock'][1])
    return o


def boxwood_ball(name, d=0.75):
    """A clipped boxwood ball: a tight sphere of small dark leaves, not quite even,
    sat straight on the ground. 0.75 across, 0.70 tall."""
    r = d / 2
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=4, radius=r, location=(0, 0, 0))
    o = bpy.context.active_object
    for v in o.data.vertices:
        p = Vector(v.co)
        k = 1 + 0.035 * noise.noise(p * (9 / d)) + 0.05 * noise.noise(p * (3 / d) + Vector((4, 1, 7)))
        v.co = p * k
    # Stand it on the ground with the lowest tenth cut off level, as a clipped
    # shrub meets the soil.
    low = min(v.co.z for v in o.data.vertices)
    for v in o.data.vertices:
        v.co.z = max(v.co.z - low - 0.1 * d, 0.0)
    finish(o, 'box_leaf', 0.0)
    o.name = o.data.name = name
    return fit(o, d, 0.70)


def planter_grass(name, w=1.20, d=0.42, h=0.48):
    """A long charcoal fibre-cement trough planted with three clumps of feather
    grass. Trough 1.20 x 0.42 x 0.48; about 1.45 tall with the grass."""
    t = 0.022
    parts = [
        rbox((w, d, 0.03), (0, 0, 0.015), 'fibre_cement', 0.004, segments=1),
        rbox((w, t, h), (0, -d / 2 + t / 2, h / 2), 'fibre_cement', 0.004, segments=1),
        rbox((w, t, h), (0, d / 2 - t / 2, h / 2), 'fibre_cement', 0.004, segments=1),
        rbox((t, d, h), (-w / 2 + t / 2, 0, h / 2), 'fibre_cement', 0.004, segments=1),
        rbox((t, d, h), (w / 2 - t / 2, 0, h / 2), 'fibre_cement', 0.004, segments=1),
        rbox((w - 2 * t, d - 2 * t, 0.02), (0, 0, h - 0.04), 'soil', 0.0),
    ]
    random.seed(11)
    sprays = []
    for cx in (-0.38, 0.0, 0.38):
        n = 13
        for i in range(n):
            az = i * 2.39996 + cx * 5
            tilt = math.radians(random.uniform(0, 12))
            up = Vector((math.sin(tilt) * math.cos(az), math.sin(tilt) * math.sin(az) * 0.6, math.cos(tilt)))
            r0 = random.uniform(0.0, 0.05)
            origin = Vector((cx + math.cos(az) * r0, math.sin(az) * r0 * 0.6, h - 0.05))
            sprays.append((origin, up.normalized(), perp(up.normalized(), i * math.pi / n + random.uniform(-0.1, 0.1)), random.uniform(0.58, 0.74)))
    grass = cards(sprays, Vector((0, 0, h + 0.15)), 'grass')
    return join(name, parts + [grass])


PACK = [
    ('stone_pier', stone_pier),
    ('boulder', boulder),
    ('boxwood_ball', boxwood_ball),
    ('planter_grass', planter_grass),
]


def preview(o, folder):
    """One three-quarter picture of a finished model, for checking against its reference."""
    scene = bpy.context.scene
    for other in scene.objects:
        other.hide_render = other is not o and other.type == 'MESH'
    d = max(o.dimensions)
    mid = Vector((0, 0, o.dimensions.z / 2))
    cam = scene.camera
    eye = mid + Vector((0.95, -1.55, 0.75)).normalized() * d * 2.3
    cam.location = eye
    cam.rotation_euler = (mid - eye).to_track_quat('-Z', 'Y').to_euler()
    scene.render.filepath = os.path.join(folder, o.name + '.png')
    bpy.ops.render.render(write_still=True)


def build_all():
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete()
    only = [a for a in (sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else [])]
    folder = os.environ.get('HD_PREVIEW')
    if folder:
        scene = bpy.context.scene
        cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
        cam.data.lens = 60
        scene.collection.objects.link(cam)
        scene.camera = cam
        sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
        sun.data.energy = 3.0
        sun.rotation_euler = (math.radians(50), 0, math.radians(30))
        scene.collection.objects.link(sun)
        world = scene.world or bpy.data.worlds.new('w')
        scene.world = world
        world.use_nodes = True
        bg = next(n for n in world.node_tree.nodes if n.type == 'BACKGROUND')
        bg.inputs[0].default_value = (0.75, 0.76, 0.78, 1)
        bg.inputs[1].default_value = 1.0
        scene.render.resolution_x = scene.render.resolution_y = 560
        try:
            scene.render.engine = 'BLENDER_EEVEE'
        except TypeError:
            scene.render.engine = 'BLENDER_EEVEE_NEXT'
    report = []
    for name, make in PACK:
        if only and name not in only:
            continue
        o = make(name)
        bpy.ops.object.select_all(action='DESELECT')
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
        path = os.path.join(OUT, name + '.glb')
        bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_apply=True, export_yup=True)
        cut_out(path, CARDS)
        d = o.dimensions
        report.append(f'{name}: {d.x:.2f} x {d.y:.2f} x {d.z:.2f} m, {len(o.data.polygons)} faces, {os.path.getsize(path) // 1024} KB')
        if folder:
            preview(o, folder)
    print('\n'.join(report))


build_all()
