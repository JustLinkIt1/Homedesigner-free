# The modern Spanish interior pack: the pieces a living room, dining room and kitchen need
# to read like the AI render of the same plan (6 Dec 2026): dark ceiling beams, a linen
# slipcover sofa, woven and brass pendants, an oak table, rush bar stools, a Shaker island
# with a marble top, walnut media console and coffee table, and a cream retro fridge.
#
# Run headless, no window needed:
#
#   blender --background --factory-startup --python tools/blender/interior_pack.py
#   blender --background --factory-startup --python tools/blender/interior_pack.py -- slipcover_sofa
#
# With HD_PREVIEW=<folder> in the environment it also renders one picture per model there.
# Same conventions as furniture_pack.py: metres, Z up, front faces -Y, origin on the floor
# at the centre of the footprint. Ceiling pieces are built with their top at the ceiling:
# the app hangs them by their height. Writes public/models/<type>.glb.
import bpy, bmesh, math, os, random, sys
from mathutils import Vector

ROOT = globals().get('HD_ROOT') or os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
_g = {'HD_ROOT': ROOT, 'HD_LIB': True, '__name__': 'pack'}
exec(compile(open(os.path.join(ROOT, 'tools', 'blender', 'furniture_pack.py'), encoding='utf-8').read(), 'furniture_pack.py', 'exec'), _g)
material, box_uv, MATS, finish, rbox, box, cyl, join, cushion, seat_cushion, TEX, OUT = (
    _g[k] for k in ('material', 'box_uv', 'MATS', 'finish', 'rbox', 'box', 'cyl', 'join', 'cushion', 'seat_cushion', 'TEX', 'OUT'))

# name: (texture file or None, metres per repeat, roughness, metallic, plain colour)
MATS.update({
    'timber_dark': ('timber_dark.jpg', 1.20, 0.8, 0.0, None),
    'rush': ('rush_seat.jpg', 1.0, 0.9, 0.0, None),
    'rattan': ('rattan.jpg', 0.11, 0.85, 0.0, None),
    'linen_grey': ('linen_grey.jpg', 0.40, 0.95, 0.0, None),
    'rattan_rib': (None, 1.0, 0.8, 0.0, (0.20, 0.115, 0.06, 1)),
    'shaker': (None, 1.0, 0.55, 0.0, (0.74, 0.74, 0.71, 1)),
    'cream_enamel': (None, 1.0, 0.18, 0.0, (0.88, 0.85, 0.76, 1)),
    'shadow': (None, 1.0, 0.9, 0.0, (0.02, 0.02, 0.02, 1)),
})


def glow_material():
    """A lamp lit from inside."""
    mat = bpy.data.materials.get('hd_lamp_glow')
    if mat:
        return mat
    mat = bpy.data.materials.new('hd_lamp_glow')
    mat.use_nodes = True
    bsdf = next(n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Base Color'].default_value = (1.0, 0.86, 0.6, 1)
    bsdf.inputs['Roughness'].default_value = 0.3
    bsdf.inputs['Emission Color'].default_value = (1.0, 0.74, 0.38, 1)
    bsdf.inputs['Emission Strength'].default_value = 2.2
    return mat


def grain(obj, axis, mat):
    """Re-project a wooden part so the grain (the texture's U) runs along world `axis`."""
    tile = MATS[mat][1]
    me = obj.data
    bm = bmesh.new()
    bm.from_mesh(me)
    uv = bm.loops.layers.uv.verify()
    mw = obj.matrix_world
    for f in bm.faces:
        n = (mw.to_3x3() @ f.normal).normalized()
        ax = max(range(3), key=lambda i: abs(n[i]))
        a, b = [i for i in range(3) if i != ax]
        if b == axis:
            a, b = b, a
        for l in f.loops:
            w = mw @ l.vert.co
            l[uv].uv = (w[a] / tile, w[b] / tile)
    bm.to_mesh(me)
    bm.free()
    return obj


def wood(size, loc, mat='oak', bevel=0.006, rot=(0, 0, 0), axis=None, segments=1):
    """A timber: a box whose grain follows its longest side (or `axis`)."""
    o = rbox(size, loc, mat, bevel, rot, segments)
    return grain(o, max(range(3), key=lambda i: size[i]) if axis is None else axis, mat)


def rod(p0, p1, r, mat, verts=10):
    p0, p1 = Vector(p0), Vector(p1)
    v = p1 - p0
    bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=v.length, vertices=verts, location=tuple(p0 + v / 2))
    o = bpy.context.active_object
    o.rotation_euler = v.to_track_quat('Z', 'Y').to_euler()
    return finish(o, mat, 0.0)


def lathe(profile, mat, steps=32, smooth=True):
    """Turn a profile of (radius, height) points round the Z axis."""
    me = bpy.data.meshes.new('lathe')
    bm = bmesh.new()
    rings = []
    for r, z in profile:
        if r < 1e-5:
            rings.append([bm.verts.new((0, 0, z))])
        else:
            rings.append([bm.verts.new((math.cos(k / steps * math.tau) * r, math.sin(k / steps * math.tau) * r, z)) for k in range(steps)])
    for a, b in zip(rings, rings[1:]):
        for k in range(steps):
            k2 = (k + 1) % steps
            if len(a) == 1 and len(b) == 1:
                continue
            if len(a) == 1:
                bm.faces.new([a[0], b[k], b[k2]])
            elif len(b) == 1:
                bm.faces.new([a[k], b[0], a[k2]])
            else:
                bm.faces.new([a[k], b[k], b[k2], a[k2]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new('lathe', me)
    bpy.context.collection.objects.link(o)
    if mat == 'glow':
        o.data.materials.append(glow_material())
        for p in o.data.polygons:
            p.use_smooth = True
        return o
    o = finish(o, mat, 0.0)
    if smooth:
        o.data.set_sharp_from_angle(angle=math.radians(50))
    else:
        for p in o.data.polygons:
            p.use_smooth = False
    return o


def wrap_uv(o, turns, rows, height):
    """Cylinder UVs for a lathed shade: `turns` repeats round it, `rows` up its height."""
    me = o.data
    bm = bmesh.new()
    bm.from_mesh(me)
    uv = bm.loops.layers.uv.verify()
    for f in bm.faces:
        angs = [math.atan2(l.vert.co.y, l.vert.co.x) / math.tau % 1.0 for l in f.loops]
        wrapd = max(angs) - min(angs) > 0.5
        for l, a in zip(f.loops, angs):
            if wrapd and a < 0.5:
                a += 1.0
            l[uv].uv = (a * turns, l.vert.co.z / height * rows)
    bm.to_mesh(me)
    bm.free()
    return o


def hang(parts, top, drop, cord_r=0.004, chain=False):
    """Cord (or chain) from the top of a shade at height `top` up to `drop`. The ceiling rose
    is the app's (Furniture3D CeilingRose): it stays on the ceiling when a lamp is hung lower."""
    if chain:
        n = math.ceil((drop - top - 0.03) / 0.03)
        for i in range(n):
            z = top + 0.015 + i * 0.03
            link = rbox((0.016 if i % 2 else 0.005, 0.005 if i % 2 else 0.016, 0.034), (0, 0, z), 'brass', 0.002, segments=1)
            parts.append(link)
    else:
        parts.append(rod((0, 0, top), (0, 0, drop), cord_r, 'metal', verts=6))
    return parts


# ---------------------------------------------------------------------------------------

def slipcover_sofa(name, w=1.80, d=0.95):
    """Two-seat sofa in a loose grey linen cover that falls to the floor. 0.80 high."""
    f = 'linen_grey'
    arm, back_t, base_h, seat_h = 0.19, 0.22, 0.41, 0.16
    parts = []
    # The skirt: the cover hangs straight to just above the floor, a touch inside the arms.
    parts.append(box((w - 0.03, d - 0.03, base_h - 0.012), (0, 0), 0.012, f, 0.012, segments=2))
    for sx in (-1, 1):                                                       # square arms, softly rounded
        parts.append(box((arm, d, 0.62), (sx * (w / 2 - arm / 2), 0), 0.012, f, 0.045, segments=4))
    inner = w - 2 * arm
    parts.append(box((inner + 0.02, back_t, 0.74), (0, d / 2 - back_t / 2), 0.012, f, 0.05, segments=4))
    y_back = d / 2 - back_t
    y_front = -d / 2 + 0.01
    sw = inner / 2
    for i in range(2):
        x = -inner / 2 + sw * (i + 0.5)
        sd = y_back - y_front
        parts.append(seat_cushion((sw - 0.010, sd, seat_h), (x, y_front + sd / 2), base_h - 0.02, f, seed=i + 1))
        parts.append(cushion((sw + 0.01, 0.28, 0.37), (x, y_back - 0.12), base_h + seat_h - 0.055, f, rot_x=math.radians(-11), plump=1.3, seed=i + 1, faces=900, chop=0.10))
    # Piping where the skirt meets the seat deck, and a hem shadow at the floor.
    parts.append(rbox((w - 0.022, d - 0.022, 0.010), (0, 0, base_h - 0.004), f, 0.004, segments=1))
    parts.append(rbox((w - 0.06, d - 0.06, 0.012), (0, 0, 0.006), 'shadow', 0.0))
    return join(name, parts)


SHADE = [(0.085, 0.50), (0.150, 0.47), (0.235, 0.36), (0.262, 0.24), (0.236, 0.10), (0.170, 0.0)]


def woven_pendant(name, drop=1.10):
    """Faceted woven rattan lantern on a cord: 0.52 across, shade 0.50 tall, 1.10 from the ceiling."""
    parts = []
    shade = wrap_uv(lathe(SHADE, 'rattan', steps=10, smooth=False), 5, 1, 0.50)
    lit = next(n for n in shade.data.materials[0].node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    lit.inputs['Emission Color'].default_value = (1.0, 0.66, 0.38, 1)     # the lamp glows through the weave
    lit.inputs['Emission Strength'].default_value = 0.06
    parts.append(shade)
    for k in range(10):                                                     # the cane ribs on each arris
        a = k / 10 * math.tau
        for (r0, z0), (r1, z1) in zip(SHADE, SHADE[1:]):
            parts.append(rod((math.cos(a) * r0, math.sin(a) * r0, z0), (math.cos(a) * r1, math.sin(a) * r1, z1), 0.0045, 'rattan_rib', verts=5))
    for r, z in (SHADE[0], SHADE[3], SHADE[-1]):                            # hoops
        parts.append(lathe([(r + 0.004, z - 0.006), (r + 0.008, z), (r + 0.004, z + 0.006), (r - 0.002, z)], 'rattan_rib', steps=10, smooth=False))
    parts.append(lathe([(0.0, 0.33), (0.035, 0.31), (0.045, 0.27), (0.035, 0.23), (0.0, 0.21)], 'glow', steps=12))
    parts.append(cyl(0.022, 0.07, (0, 0), 0.33, 'metal'))
    parts.append(cyl(0.085, 0.006, (0, 0), 0.497, 'rattan_rib'))
    hang(parts, 0.40, drop)
    return join(name, parts)


def brass_pendant(name, drop=1.00, r=0.23):
    """Spun brass dome on a chain: 0.46 across, 1.00 from the ceiling."""
    prof = []
    for i in range(9):                                                      # a shallow dome, open below
        t = i / 8 * math.radians(84)
        prof.append((r * math.cos(t), 0.20 * math.sin(t)))
    prof.append((0.022, 0.215))
    parts = [lathe(prof, 'brass', steps=36)]
    parts.append(lathe([(r * 1.004, 0.0), (r * 1.012, 0.006), (r * 1.004, 0.012)], 'brass', steps=36))   # rolled rim
    parts.append(cyl(0.026, 0.05, (0, 0), 0.21, 'brass'))
    parts.append(lathe([(0.0, 0.135), (0.04, 0.12), (0.052, 0.08), (0.04, 0.04), (0.0, 0.025)], 'glow', steps=12))
    parts.append(lathe([(0.0, 0.19), (r * 0.93, 0.03), (r * 0.985, 0.004)], 'ivory', steps=36))             # pale lining
    hang(parts, 0.26, drop, chain=True)
    return join(name, parts)


def ceiling_beam(name, length=4.00, wd=0.20, h=0.22):
    """A dark hand-hewn timber beam under the ceiling: 4.00 long, 0.20 x 0.22."""
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, h / 2))
    o = bpy.context.active_object
    o.scale = (length, wd, h)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    me = o.data
    bm = bmesh.new()
    bm.from_mesh(me)
    long_edges = [e for e in bm.edges if abs(e.verts[0].co.x - e.verts[1].co.x) > length / 2]
    bmesh.ops.subdivide_edges(bm, edges=long_edges, cuts=15)
    rnd = random.Random(7)
    for v in bm.verts:                                                      # adze marks: the arrises wander a little
        if abs(abs(v.co.x) - length / 2) > 1e-4:
            v.co.y += rnd.uniform(-0.006, 0.006)
            if v.co.z < h / 2:
                v.co.z += rnd.uniform(-0.002, 0.008)
    bm.to_mesh(me)
    bm.free()
    o = finish(o, 'timber_dark', 0.010, 2)
    return join(name, [grain(o, 0, 'timber_dark')])


def oak_table(name, w=2.20, d=0.95, h=0.76):
    """Plain oak dining table for eight: a thick board top on square legs set at the corners."""
    top_t, leg = 0.05, 0.09
    parts = []
    n = 4
    plank = (d - (n - 1) * 0.003) / n
    for i in range(n):
        parts.append(wood((w, plank, top_t), (0, -d / 2 + plank / 2 + i * (plank + 0.003), h - top_t / 2), bevel=0.004))
    lx, ly = w / 2 - leg / 2 - 0.012, d / 2 - leg / 2 - 0.012
    for sx in (-1, 1):
        for sy in (-1, 1):
            parts.append(wood((leg, leg, h - top_t), (sx * lx, sy * ly, (h - top_t) / 2), bevel=0.005))
        parts.append(wood((0.03, 2 * ly - leg, 0.09), (sx * lx, 0, h - top_t - 0.045)))
    for sy in (-1, 1):
        parts.append(wood((2 * lx - leg, 0.03, 0.09), (0, sy * ly, h - top_t - 0.045)))
    return join(name, parts)


def rush_bar_stool(name, s=0.40, h=0.66):
    """Counter stool: a square dark wood frame with a woven rush seat."""
    wd, leg = 'walnut', 0.042
    parts = []
    c = s / 2 - leg / 2
    for sx in (-1, 1):
        for sy in (-1, 1):
            parts.append(wood((leg, leg, h - 0.012), (sx * c, sy * c, (h - 0.012) / 2), wd, bevel=0.005))
    for z, t in ((0.17, 0.034), (0.40, 0.028), (h - 0.07, 0.05)):
        for sgn in (-1, 1):
            parts.append(wood((s - 2 * leg, 0.022, t), (0, sgn * c, z), wd, bevel=0.003))
            parts.append(wood((0.022, s - 2 * leg, t), (sgn * c, 0, z + (0.0 if t > 0.04 else 0.03)), wd, bevel=0.003))
    seat = rbox((s - 0.012, s - 0.012, 0.045), (0, 0, h - 0.022), 'rush', 0.016, segments=3)
    me = seat.data
    bm = bmesh.new()
    bm.from_mesh(me)
    uv = bm.loops.layers.uv.verify()
    for f in bm.faces:
        for l in f.loops:
            l[uv].uv = (l.vert.co.x / s + 0.5, l.vert.co.y / s + 0.5)
    bm.to_mesh(me)
    bm.free()
    parts.append(seat)
    return join(name, parts)


def shaker_panel(parts, face, a0, a1, z0, z1, at, mat='shaker', rail=0.065, proud=0.014, handle=None):
    """A Shaker front: a flat panel with a raised frame, on the face `face` ('-y', '+x', '-x', '+y').
    a0..a1 is the run along the face, `at` the plane the panel stands on."""
    def put(size_a, size_z, ca, cz, t, off, m):
        if face in ('-y', '+y'):
            sgn = -1 if face == '-y' else 1
            parts.append(rbox((size_a, t, size_z), (ca, at + sgn * (off + t / 2), cz), m, 0.002, segments=1))
        else:
            sgn = -1 if face == '-x' else 1
            parts.append(rbox((t, size_a, size_z), (at + sgn * (off + t / 2), ca, cz), m, 0.002, segments=1))
    wa, hz = a1 - a0, z1 - z0
    ca, cz = (a0 + a1) / 2, (z0 + z1) / 2
    put(wa, hz, ca, cz, 0.006, 0.0, mat)                                     # the recessed panel
    put(rail, hz, a0 + rail / 2, cz, proud, 0.0, mat)                        # stiles
    put(rail, hz, a1 - rail / 2, cz, proud, 0.0, mat)
    put(wa - 2 * rail, rail, ca, z0 + rail / 2, proud, 0.0, mat)             # rails
    put(wa - 2 * rail, rail, ca, z1 - rail / 2, proud, 0.0, mat)
    if handle == 'bar':                                                      # drawer: a bar pull under the top rail
        put(min(0.20, wa * 0.42), 0.012, ca, z1 - rail / 2, 0.012, proud + 0.022, 'metal')
        for s in (-1, 1):
            put(0.010, 0.010, ca + s * min(0.20, wa * 0.42) * 0.42, z1 - rail / 2, 0.022, proud, 'metal')
    elif handle in ('left', 'right'):                                        # door: an upright pull on the opening stile
        hx = a0 + rail / 2 if handle == 'left' else a1 - rail / 2
        put(0.012, 0.16, hx, z1 - 0.17, 0.012, proud + 0.022, 'metal')
        for dz in (-0.065, 0.065):
            put(0.010, 0.010, hx, z1 - 0.17 + dz, 0.022, proud, 'metal')


def shaker_island(name, w=1.80, d=0.90, h=0.92):
    """Kitchen island: pale grey Shaker fronts under a honed marble top."""
    top_t, over, plinth = 0.04, 0.025, 0.10
    bw, bd = w - 2 * over, d - 2 * over
    body_h = h - top_t
    parts = [rbox((bw - 0.06, bd - 0.07, plinth), (0, 0, plinth / 2), 'shadow', 0.0)]
    parts.append(rbox((bw, bd, body_h - plinth), (0, 0, plinth + (body_h - plinth) / 2), 'shaker', 0.004, segments=1))
    z0, z1, gap = plinth + 0.004, body_h - 0.004, 0.004
    bays = [(-bw / 2, -bw / 6), (-bw / 6, bw / 6), (bw / 6, bw / 2)]
    for i, (a0, a1) in enumerate(bays):                                      # working side: door, drawers, door
        if i == 1:
            hd = (z1 - z0) / 3
            for r in range(3):
                shaker_panel(parts, '-y', a0 + gap, a1 - gap, z0 + r * hd + gap / 2, z0 + (r + 1) * hd - gap / 2, -bd / 2, handle='bar')
        else:
            shaker_panel(parts, '-y', a0 + gap, a1 - gap, z0, z1, -bd / 2, handle='right' if i == 0 else 'left')
    for a0, a1 in bays:                                                      # stool side: plain framed panels
        shaker_panel(parts, '+y', a0 + gap, a1 - gap, z0, z1, bd / 2)
    for face, at in (('-x', -bw / 2), ('+x', bw / 2)):                       # ends
        shaker_panel(parts, face, -bd / 2 + gap, bd / 2 - gap, z0, z1, at)
    top = rbox((w, d, top_t), (0, 0, h - top_t / 2), 'marble', 0.006, segments=2)
    parts.append(top)
    return join(name, parts)


def walnut_console(name, w=1.80, d=0.45, h=0.50):
    """Low walnut media console: three flat doors with a shadow gap, on a recessed plinth."""
    plinth = 0.06
    parts = [rbox((w - 0.08, d - 0.08, plinth), (0, 0.01, plinth / 2), 'shadow', 0.0)]
    parts.append(wood((w, d - 0.02, h - plinth), (0, 0.01, plinth + (h - plinth) / 2), 'walnut', bevel=0.004))
    parts.append(wood((w + 0.012, d + 0.006, 0.022), (0, 0.003, h - 0.011), 'walnut', bevel=0.003))       # the top board
    fw = (w - 0.016) / 3
    for i in range(3):
        cx = -w / 2 + 0.008 + fw * (i + 0.5)
        parts.append(wood((fw - 0.005, 0.018, h - plinth - 0.036), (cx, -d / 2 + 0.011, plinth + (h - plinth - 0.03) / 2), 'walnut', bevel=0.002, axis=0))
    return join(name, parts)


def walnut_coffee_table(name, w=1.10, d=0.70, h=0.34):
    """Low walnut coffee table: a thick top on two slab ends set in from the edges."""
    top_t, slab = 0.055, 0.07
    parts = [wood((w, d, top_t), (0, 0, h - top_t / 2), 'walnut', bevel=0.005)]
    for sx in (-1, 1):
        parts.append(wood((slab, d - 0.08, h - top_t), (sx * (w / 2 - 0.10 - slab / 2), 0, (h - top_t) / 2), 'walnut', bevel=0.004, axis=1))
    parts.append(wood((w - 0.2 - 2 * slab, 0.03, 0.10), (0, 0, h - top_t - 0.05), 'walnut', bevel=0.003))
    return join(name, parts)


def retro_fridge(name, w=0.60, d=0.66, h=1.72):
    """Cream fifties-style fridge-freezer: rounded doors, chrome handles and badge."""
    e = 'cream_enamel'
    foot = 0.03
    body_d = d - 0.075
    parts = [box((w, body_d, h - foot), (0, 0.0375), foot, e, 0.045, segments=5)]
    for sx in (-1, 1):
        for sy in (-1, 1):
            parts.append(cyl(0.02, foot + 0.01, (sx * (w / 2 - 0.07), 0.0375 + sy * (body_d / 2 - 0.07)), 0, 'metal'))
    split = foot + (h - foot) * 0.70                                         # fridge below, freezer above
    y_door = -d / 2 + 0.0375
    parts.append(box((w, 0.07, split - foot - 0.006), (0, y_door), foot + 0.003, e, 0.03, segments=5))
    parts.append(box((w, 0.07, h - split - 0.006), (0, y_door), split + 0.003, e, 0.03, segments=5))
    parts.append(rbox((w - 0.03, 0.05, 0.008), (0, y_door + 0.012, split), 'shadow', 0.0))
    for z0, z1 in ((split - 0.34, split - 0.06), (split + 0.06, split + 0.26)):                           # handles on the left
        hx = -w / 2 + 0.065
        parts.append(rbox((0.022, 0.022, z1 - z0), (hx, -d / 2 - 0.022, (z0 + z1) / 2), 'chrome', 0.008, segments=3))
        for z in (z0 + 0.02, z1 - 0.02):
            parts.append(rbox((0.018, 0.03, 0.018), (hx, -d / 2 - 0.008, z), 'chrome', 0.004, segments=1))
    parts.append(rbox((0.09, 0.006, 0.02), (w / 2 - 0.10, -d / 2 - 0.001, split + 0.10), 'chrome', 0.003, segments=1))   # badge
    return join(name, parts)


PACK = [
    ('slipcover_sofa', slipcover_sofa),
    ('woven_pendant', woven_pendant),
    ('brass_pendant', brass_pendant),
    ('ceiling_beam', ceiling_beam),
    ('oak_table', oak_table),
    ('rush_bar_stool', rush_bar_stool),
    ('shaker_island', shaker_island),
    ('walnut_console', walnut_console),
    ('walnut_coffee_table', walnut_coffee_table),
    ('retro_fridge', retro_fridge),
]


def preview(o, folder):
    """One three-quarter picture of a finished model, for checking against its reference."""
    scene = bpy.context.scene
    for other in scene.objects:
        other.hide_render = other is not o and other.type == 'MESH'
    d = max(o.dimensions)
    mid = Vector((0, 0, o.dimensions.z / 2))
    cam = scene.camera
    eye = mid + Vector((0.95, -1.55, 0.55)).normalized() * d * 2.3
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
        d = o.dimensions
        report.append(f'{name}: {d.x:.2f} x {d.y:.2f} x {d.z:.2f} m, {len(o.data.polygons)} faces, {os.path.getsize(path) // 1024} KB')
        if folder:
            preview(o, folder)
    print('\n'.join(report))


build_all()
