# Builds HomeDesigner's own sofa and bed models in Blender and exports one GLB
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
import bpy, bmesh, math, os
from mathutils import Vector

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
    else:
        bsdf.inputs['Base Color'].default_value = colour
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
    for i, sw in enumerate(widths):
        long = chaise and i == seats - 1
        y0 = (-d / 2 if long else y_front) + 0.015
        sd = y_seat_back - y0
        parts.append(box((sw - 0.012, sd, seat_h), (x + sw / 2, y0 + sd / 2), seat_z, fabric, soft, segments=4))
        parts.append(box((sw - 0.03, 0.17, 0.36), (x + sw / 2, y_seat_back - 0.10), seat_z + seat_h - 0.02, fabric, 0.07, rot_x=math.radians(-8), segments=4))
        x += sw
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
        parts.append(box((0.42, 0.14, 0.40), (sx * 0.38, d / 2 - 0.36), leg_h + 0.34, accent, 0.06, rot_x=math.radians(-18), segments=4))
    return join(name, parts)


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
    parts.append(box((mw, ml, 0.24), (0, my), top, 'linen', 0.06, segments=4))
    m_top = top + 0.24
    # Duvet over the lower two thirds, and a coloured throw across the foot.
    dl = ml * 0.66
    parts.append(box((mw + 0.05, dl, 0.07), (0, my - ml / 2 + dl / 2 - 0.01), m_top - 0.02, 'linen', 0.03, segments=3))
    parts.append(box((mw + 0.07, 0.55, 0.035), (0, my - ml / 2 + 0.45), m_top + 0.045, throw, 0.015))
    pw = min(0.72, (mw - 0.10) / pillows)
    for i in range(pillows):
        px = (i - (pillows - 1) / 2) * (pw + 0.04)
        # Propped upright against the headboard, top leaning back onto it.
        parts.append(box((pw, 0.15, 0.42), (px, head_face - 0.14), m_top - 0.03, 'linen', 0.065, rot_x=math.radians(-18), segments=4))
    # Scatter cushions rest against the pillows instead of standing on their own.
    for sx in ((-1, 1) if pillows > 1 else (0.6,)):
        parts.append(box((0.40, 0.12, 0.34), (sx * 0.27, head_face - 0.29), m_top - 0.02, throw, 0.055, rot_x=math.radians(-25), segments=4))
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
]


def build_all(export=True):
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete()
    for m in list(bpy.data.materials):
        if m.name.startswith('hd_'):
            bpy.data.materials.remove(m)
    report = []
    for i, (name, make) in enumerate(PACK):
        o = make(name)
        if export:
            bpy.ops.object.select_all(action='DESELECT')
            o.select_set(True)
            bpy.context.view_layer.objects.active = o
            path = os.path.join(OUT, name + '.glb')
            bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_apply=True, export_yup=True)
            size = os.path.getsize(path)
        else:
            size = 0
        d = o.dimensions
        report.append(f'{name}: {d.x:.2f} x {d.y:.2f} x {d.z:.2f} m, {len(o.data.polygons)} faces, {size // 1024} KB')
        o.location.x = (i % 4) * 3.4
        o.location.y = -(i // 4) * 3.2
    print('\n'.join(report))


build_all(export=globals().get('HD_EXPORT', True))
