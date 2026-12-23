# The modern Spanish pack: outdoor dining, porch, lights and planting, modelled to match
# reference pictures made with the app's own AI render model (6 Dec 2026). Each element
# of a finished render was asked for alone on a plain background, then built here.
#
# Run headless, no window needed:
#
#   blender --background --factory-startup --python tools/blender/spanish_pack.py
#   blender --background --factory-startup --python tools/blender/spanish_pack.py -- rope_chair lavender
#
# With HD_PREVIEW=<folder> in the environment it also renders one picture per model there.
# Uses the helpers and conventions of furniture_pack.py: metres, Z up, front faces -Y,
# origin on the floor at the centre of the footprint. Writes public/models/<type>.glb.
import bpy, bmesh, math, os, random, sys
from mathutils import Vector

ROOT = globals().get('HD_ROOT') or os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
_g = {'HD_ROOT': ROOT, 'HD_LIB': True, '__name__': 'pack'}
exec(compile(open(os.path.join(ROOT, 'tools', 'blender', 'furniture_pack.py'), encoding='utf-8').read(), 'furniture_pack.py', 'exec'), _g)
material, box_uv, MATS, cut_out, finish, rbox, cyl, join, trunk, fit, blob, TEX, OUT = (
    _g[k] for k in ('material', 'box_uv', 'MATS', 'cut_out', 'finish', 'rbox', 'cyl', 'join', 'trunk', 'fit', 'blob', 'TEX', 'OUT'))

# name: (texture file or None, metres per repeat, roughness, metallic, plain colour)
MATS.update({
    'teak': ('teak.jpg', 0.90, 0.6, 0.0, None),
    'rope': ('rope.jpg', 0.085, 0.9, 0.0, None),
    'cream': (None, 1.0, 0.92, 0.0, (0.80, 0.74, 0.62, 1)),
    'terracotta': ('terracotta.jpg', 0.70, 0.9, 0.0, None),
    'timber_dark': ('timber_dark.jpg', 1.20, 0.8, 0.0, None),
    'stucco': (None, 1.0, 0.93, 0.0, (0.86, 0.85, 0.81, 1)),
    'rush': ('rush_seat.jpg', 1.0, 0.9, 0.0, None),
    'sage_leaf': (None, 1.0, 0.9, 0.0, (0.13, 0.17, 0.11, 1)),
    'iron': (None, 1.0, 0.5, 0.7, (0.014, 0.014, 0.016, 1)),
})
CARDS = ('hd_leafcard_olive', 'hd_leafcard_lavender', 'hd_leafcard_grass')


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


def glow_material():
    """Lantern glass lit from inside."""
    mat = bpy.data.materials.get('hd_lantern_glow')
    if mat:
        return mat
    mat = bpy.data.materials.new('hd_lantern_glow')
    mat.use_nodes = True
    bsdf = next(n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Base Color'].default_value = (1.0, 0.78, 0.46, 1)
    bsdf.inputs['Roughness'].default_value = 0.3
    bsdf.inputs['Emission Color'].default_value = (1.0, 0.66, 0.30, 1)
    bsdf.inputs['Emission Strength'].default_value = 1.6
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


def wood(size, loc, mat='teak', bevel=0.006, rot=(0, 0, 0), axis=None, segments=1):
    """A timber: a box whose grain follows its longest side (or `axis`)."""
    o = rbox(size, loc, mat, bevel, rot, segments)
    return grain(o, max(range(3), key=lambda i: size[i]) if axis is None else axis, mat)


def bar(p0, p1, t, mat, bevel=0.0):
    """A square bar of thickness `t` from p0 to p1."""
    p0, p1 = Vector(p0), Vector(p1)
    v = p1 - p0
    bpy.ops.mesh.primitive_cube_add(size=1, location=tuple(p0 + v / 2))
    o = bpy.context.active_object
    o.scale = (t, t, v.length)
    o.rotation_euler = v.to_track_quat('Z', 'Y').to_euler()
    return finish(o, mat, bevel, 1)


def rod(p0, p1, r, mat, verts=10):
    """A round rod from p0 to p1."""
    p0, p1 = Vector(p0), Vector(p1)
    v = p1 - p0
    bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=v.length, vertices=verts, location=tuple(p0 + v / 2))
    o = bpy.context.active_object
    o.rotation_euler = v.to_track_quat('Z', 'Y').to_euler()
    return finish(o, mat, 0.0)


def square_cone(half0, half1, z0, z1, mat, centre=(0, 0)):
    """A four-sided frustum: half-widths half0 at z0 and half1 at z1."""
    bpy.ops.mesh.primitive_cone_add(vertices=4, radius1=half0 * math.sqrt(2), radius2=half1 * math.sqrt(2), depth=z1 - z0,
                                    location=(centre[0], centre[1], (z0 + z1) / 2), rotation=(0, 0, math.radians(45)))
    o = bpy.context.active_object
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    o.data.materials.append(material(mat) if mat != 'glow' else glow_material())
    for p in o.data.polygons:
        p.use_smooth = False
    if mat != 'glow':
        box_uv(o, MATS[mat][1])
    return o


def lathe(profile, mat, steps=32):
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
    o = finish(o, mat, 0.0)
    o.data.set_sharp_from_angle(angle=math.radians(50))
    return o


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
def rope_chair(name):
    """Outdoor dining armchair: teak frame, a rope-wrapped back that sweeps round into
    the arms, loose cream cushions. 0.62 x 0.64 x 0.80, seat at 0.46."""
    hw, yf, yb, rad = 0.285, -0.27, 0.27, 0.17
    parts = []
    for sx in (-1, 1):
        parts.append(wood((0.045, 0.05, 0.62), (sx * hw, yf, 0.31)))                                   # front leg, up to the arm
        parts.append(wood((0.045, 0.05, 0.50), (sx * (hw - 0.02), yb - 0.01, 0.25), rot=(math.radians(8), 0, 0)))  # back leg, raked
        parts.append(wood((0.035, 0.54, 0.055), (sx * hw, 0.0, 0.335)))                                 # side seat rail
    parts.append(wood((0.57, 0.035, 0.055), (0, yf, 0.335)))
    parts.append(wood((0.50, 0.035, 0.055), (0, yb - 0.02, 0.335)))
    parts.append(rbox((0.56, 0.54, 0.02), (0, 0, 0.352), 'teak', 0.004, segments=1))                    # seat deck

    # The top rail: up the arm, round the back, down the other arm.
    path = []
    n_arc = 7
    for y in (yf, yf + 0.12, yf + 0.24, yb - rad):
        path.append(Vector((-hw, y, 0)))
    for i in range(1, n_arc):
        a = math.pi - (math.pi / 2) * i / n_arc
        path.append(Vector((-hw + rad + math.cos(a) * rad, yb - rad + math.sin(a) * rad, 0)))
    path.append(Vector((-hw + rad, yb, 0)))
    path.append(Vector((hw - rad, yb, 0)))
    path += [Vector((-p.x, p.y, 0)) for p in reversed(path[:-2])]

    def top(p):
        t = min(1.0, max(0.0, (p.y - yf) / (yb - rad - yf + 0.10)))
        return 0.62 + 0.17 * (t * t * (3 - 2 * t))

    for p in path:
        p.z = top(p)
    for a, b in zip(path, path[1:]):
        parts.append(grain(bar(a, b + (b - a).normalized() * 0.012, 0.04, 'teak', 0.004), 2, 'teak'))

    # Rope: one skin from the seat rails up to the top rail, with an inside and an outside.
    me = bpy.data.meshes.new('rope')
    bm = bmesh.new()
    uv = bm.loops.layers.uv.verify()
    tile = MATS['rope'][1]
    centre = Vector((0, 0.02, 0))
    for inset, flip in ((0.004, False), (0.016, True)):
        run, prev = 0.0, None
        cols = []
        for p in path:
            flat = Vector((p.x, p.y, 0))
            q = flat + (centre - flat).normalized() * inset
            if prev is not None:
                run += (q - prev).length
            prev = q
            cols.append((q, run, p.z - 0.018))
        for (q0, u0, t0), (q1, u1, t1) in zip(cols, cols[1:]):
            vs = [bm.verts.new((q0.x, q0.y, 0.345)), bm.verts.new((q1.x, q1.y, 0.345)), bm.verts.new((q1.x, q1.y, t1)), bm.verts.new((q0.x, q0.y, t0))]
            uvs = [(u0 / tile, 0.345 / tile), (u1 / tile, 0.345 / tile), (u1 / tile, t1 / tile), (u0 / tile, t0 / tile)]
            if flip:
                vs.reverse()
                uvs.reverse()
            f = bm.faces.new(vs)
            for loop, t in zip(f.loops, uvs):
                loop[uv].uv = t
            f.smooth = True
    bm.to_mesh(me)
    bm.free()
    skin = bpy.data.objects.new('rope', me)
    bpy.context.collection.objects.link(skin)
    me.uv_layers[0].name = 'UVMap'
    me.materials.append(material('rope'))
    parts.append(skin)

    parts.append(rbox((0.50, 0.49, 0.10), (0, -0.02, 0.412), 'cream', 0.035, segments=4))               # seat cushion
    parts.append(rbox((0.46, 0.13, 0.36), (0, 0.165, 0.645), 'cream', 0.045, rot=(math.radians(-13), 0, 0), segments=4))
    return join(name, parts)


def teak_table(name, w=2.20, d=1.00, h=0.75):
    """Outdoor dining table for eight: plank top with breadboard ends on a leg frame."""
    top_t, leg, inset = 0.045, 0.09, 0.07
    parts = []
    n = 5
    end = 0.12
    plank = (d - (n - 1) * 0.004) / n
    for i in range(n):
        y = -d / 2 + plank / 2 + i * (plank + 0.004)
        parts.append(wood((w - 2 * end - 0.008, plank, top_t), (0, y, h - top_t / 2), bevel=0.004))
    for sx in (-1, 1):
        parts.append(wood((end, d, top_t), (sx * (w / 2 - end / 2), 0, h - top_t / 2), bevel=0.004))
    lx, ly = w / 2 - inset - leg / 2, d / 2 - inset - leg / 2
    for sx in (-1, 1):
        for sy in (-1, 1):
            parts.append(wood((leg, leg, h - top_t), (sx * lx, sy * ly, (h - top_t) / 2), bevel=0.006))
        parts.append(wood((0.035, 2 * ly - leg, 0.10), (sx * lx, 0, h - top_t - 0.05)))                 # end apron
        parts.append(wood((0.045, 2 * ly - leg, 0.07), (sx * lx, 0, 0.16)))                             # end stretcher
    for sy in (-1, 1):
        parts.append(wood((2 * lx - leg, 0.035, 0.10), (0, sy * ly, h - top_t - 0.05)))                 # long apron
    parts.append(wood((2 * lx - 0.045, 0.045, 0.07), (0, 0, 0.16)))                                     # centre stretcher
    return join(name, parts)


def porch(name, w=4.00, h=2.74):
    """Covered porch against a wall (the wall is at +Y): two white stucco posts on
    plinths, dark timber beams, a row of rafters with shaped tails. 4.00 x 2.70 x 2.74."""
    post, yp, yw = 0.28, -1.05, 1.30
    beam_h, raft_h = 0.24, 0.14
    z_beam = h - raft_h - beam_h
    px = w / 2 - 0.22
    parts = []
    for sx in (-1, 1):
        parts.append(rbox((post + 0.10, post + 0.10, 0.32), (sx * px, yp, 0.16), 'stucco', 0.012, segments=2))
        parts.append(rbox((post, post, z_beam - 0.32), (sx * px, yp, 0.32 + (z_beam - 0.32) / 2), 'stucco', 0.01, segments=2))
        parts.append(wood((0.16, yw - yp + 0.10, beam_h), (sx * px, (yw + yp) / 2 + 0.05, z_beam + beam_h / 2), 'timber_dark', 0.008))
    parts.append(wood((w, 0.20, beam_h), (0, yp, z_beam + beam_h / 2), 'timber_dark', 0.01))            # front beam
    parts.append(wood((w - 0.2, 0.08, 0.18), (0, yw - 0.04, z_beam + beam_h - 0.09), 'timber_dark', 0.006))  # wall plate
    n = 11
    for i in range(n):
        x = -w / 2 + 0.10 + i * (w - 0.20) / (n - 1)
        y0 = yp - 0.34
        parts.append(wood((0.075, yw - y0, raft_h), (x, (yw + y0) / 2, h - raft_h / 2), 'timber_dark', 0.006))
        # The tail: cut back underneath, the way a carpenter finishes a rafter end.
        parts.append(wood((0.075, 0.10, raft_h * 0.55), (x, y0 - 0.05, h - raft_h * 0.275), 'timber_dark', 0.006, axis=1))
    return join(name, parts)


def wall_lantern(name):
    """Black iron wall lantern, lit: a tapered glass cage under a hipped cap, hung from
    a bracket on a back plate. The wall is at +Y. 0.24 x 0.27 x 0.58."""
    parts = []
    yw, yc = 0.135, -0.015
    parts.append(rbox((0.10, 0.014, 0.32), (0, yw - 0.007, 0.36), 'iron', 0.004, segments=1))           # back plate
    parts.append(bar((0, yw - 0.01, 0.50), (0, yc, 0.50), 0.018, 'iron'))                               # arm
    parts.append(bar((0, yw - 0.01, 0.40), (0, yc + 0.05, 0.50), 0.012, 'iron'))                        # brace
    z0, z1, b, a = 0.13, 0.40, 0.066, 0.098
    glass = square_cone(b * 0.93, a * 0.93, z0 + 0.005, z1 - 0.005, 'glow', (0, yc))
    parts.append(glass)
    for sx in (-1, 1):
        for sy in (-1, 1):
            parts.append(bar((sx * b, yc + sy * b, z0), (sx * a, yc + sy * a, z1), 0.013, 'iron'))
    for z, hlf in ((z0, b), (z1, a), ((z0 + z1) / 2, (a + b) / 2)):
        t = 0.013 if z != (z0 + z1) / 2 else 0.008
        for s in (-1, 1):
            parts.append(bar((-hlf, yc + s * hlf, z), (hlf, yc + s * hlf, z), t, 'iron'))
            parts.append(bar((s * hlf, yc - hlf, z), (s * hlf, yc + hlf, z), t, 'iron'))
    for s in (-1, 1):                                                                                   # one upright glazing bar a side
        parts.append(bar((0, yc + s * (b + 0.001), z0), (0, yc + s * (a + 0.001), z1), 0.007, 'iron'))
        parts.append(bar((s * (b + 0.001), yc, z0), (s * (a + 0.001), yc, z1), 0.007, 'iron'))
    parts.append(square_cone(a + 0.022, 0.03, z1, z1 + 0.085, 'iron', (0, yc)))                          # cap
    parts.append(square_cone(0.03, 0.018, z1 + 0.085, z1 + 0.11, 'iron', (0, yc)))
    parts.append(cyl(0.006, 0.05, (0, yc), z1 + 0.10, 'iron'))                                          # finial
    bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=6, radius=0.016, location=(0, yc, z1 + 0.16))
    parts.append(finish(bpy.context.active_object, 'iron', 0.0))
    parts.append(square_cone(0.022, b + 0.008, z0 - 0.05, z0, 'iron', (0, yc)))                          # base
    bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=6, radius=0.018, location=(0, yc, z0 - 0.065))
    parts.append(finish(bpy.context.active_object, 'iron', 0.0))
    parts.append(cyl(0.005, 0.045, (0, yc), 0.02, 'iron'))
    # The crown: four ribs that swell out from the cap's corners and meet at the finial,
    # and four smaller ones curling in under the cage.
    def rib(pts):
        return [rod(a, b, 0.0055, 'iron', verts=6) for a, b in zip(pts, pts[1:])]
    for sx in (-1, 1):
        for sy in (-1, 1):
            c = a + 0.018
            arc = []
            for i in range(7):
                t = i / 6
                out = c * (1 - t) ** 0.6 + 0.02 * math.sin(math.pi * t)
                arc.append((sx * out, yc + sy * out * (0.55 if sy > 0 else 1.0), z1 + 0.012 + 0.135 * t ** 0.7))
            parts += rib(arc)
            low = []
            for i in range(6):
                t = i / 5
                out = (b + 0.006) * (1 - t) + 0.016 * math.sin(math.pi * t)
                low.append((sx * out, yc + sy * out * (0.55 if sy > 0 else 1.0), z0 - 0.004 - 0.075 * t))
            parts += rib(low)
    return join(name, parts)


def path_light(name):
    """Low black path light: a square post with a glazed, lit head under a flat cap.
    0.13 x 0.13 x 0.56."""
    s = 0.12
    parts = [rbox((s, s, 0.38), (0, 0, 0.19), 'iron', 0.004, segments=1)]
    core = square_cone(0.036, 0.036, 0.38, 0.52, 'glow')
    parts.append(core)
    for sx in (-1, 1):
        for sy in (-1, 1):
            parts.append(bar((sx * (s / 2 - 0.006), sy * (s / 2 - 0.006), 0.38), (sx * (s / 2 - 0.006), sy * (s / 2 - 0.006), 0.52), 0.012, 'iron'))
    parts.append(rbox((s + 0.012, s + 0.012, 0.04), (0, 0, 0.54), 'iron', 0.004, segments=1))
    return join(name, parts)


URN = [(0.0, 0.0), (0.165, 0.0), (0.175, 0.02), (0.215, 0.10), (0.275, 0.22), (0.305, 0.33), (0.295, 0.43), (0.25, 0.52),
       (0.215, 0.57), (0.215, 0.60), (0.255, 0.625), (0.265, 0.645), (0.25, 0.66), (0.215, 0.655), (0.19, 0.62), (0.19, 0.56), (0.0, 0.56)]


def terracotta_urn(name, handles=True, scale=1.0, soil=False):
    """Old terracotta garden urn with two lug handles. 0.62 across, 0.66 tall."""
    prof = [(r * scale, z * scale) for r, z in URN]
    parts = [lathe(prof, 'terracotta')]
    if soil:
        parts.append(cyl(0.19 * scale, 0.02, (0, 0), 0.585 * scale, 'soil'))
    if handles:
        for sx in (-1, 1):
            bpy.ops.mesh.primitive_torus_add(major_radius=0.07 * scale, minor_radius=0.021 * scale, major_segments=14, minor_segments=8,
                                             location=(sx * 0.285 * scale, 0, 0.50 * scale), rotation=(math.radians(90), 0, 0))
            parts.append(finish(bpy.context.active_object, 'terracotta', 0.0))
    return parts if soil else join(name, parts)


def olive_tree_pot(name):
    """A young olive tree in a terracotta pot: a slim grey trunk and an airy,
    silver-green crown. 1.30 across, 1.90 tall."""
    random.seed(31)
    parts = terracotta_urn(None, handles=False, scale=0.72, soil=True)
    z_soil = 0.585 * 0.72
    stem, spine = trunk(0.032, 0.86, 'bark', 9, lean=0.07, rings=8, verts=8)
    stem.location.z = z_soil - 0.02
    parts.append(stem)
    top = spine(1.0) + Vector((0, 0, z_soil - 0.02))
    c0 = Vector((top.x, top.y, 1.36))
    R = 0.62
    twigs = []
    for i in range(7):
        az = i * 2.39996
        tip = c0 + Vector((math.cos(az) * R * 0.72, math.sin(az) * R * 0.72, random.uniform(-0.16, 0.26)))
        twigs.append(tip)
        parts.append(rod(top - Vector((0, 0, 0.10 + 0.03 * (i % 3))), tip, 0.011, 'bark', verts=6))
    sprays = []
    n = 120
    for k in range(n):
        z = 1 - 2 * (k + 0.5) / n
        ang = k * 2.39996
        ring = math.sqrt(max(0.0, 1 - z * z))
        out = Vector((math.cos(ang) * ring, math.sin(ang) * ring, z))
        if out.z < -0.8:
            continue
        depth = random.uniform(0.40, 0.95)
        p = c0 + Vector((out.x * R, out.y * R, out.z * R * 0.80)) * depth
        size = random.uniform(0.40, 0.60)
        up = (out + Vector((random.uniform(-1, 1), random.uniform(-1, 1), random.uniform(0.2, 1.2))) * 0.45).normalized()
        sprays.append((p - up * size * 0.25, up, perp(up, random.uniform(0, math.tau)), size))
    parts.append(cards(sprays, c0, 'olive'))
    return fit(join(name, parts), 1.30, 1.90)


def lavender(name):
    """A lavender bush in flower: a low grey-green mound bristling with purple spikes.
    0.80 across, 0.60 tall."""
    random.seed(12)
    parts = [blob(0.21, (0, 0, 0.10), 'sage_leaf', subdiv=2, squash=0.7, seed=3.0)]
    sprays = []
    n = 72
    for i in range(n):
        az = i * 2.39996
        inner = i < 22
        tilt = math.radians(random.uniform(0, 26) if inner else random.uniform(22, 60))
        up = Vector((math.sin(tilt) * math.cos(az), math.sin(tilt) * math.sin(az), math.cos(tilt)))
        r0 = random.uniform(0.02, 0.14)
        origin = Vector((math.cos(az) * r0, math.sin(az) * r0, 0.0))
        sprays.append((origin, up, perp(up, random.uniform(0, math.tau)), random.uniform(0.40, 0.50) if inner else random.uniform(0.46, 0.60)))
    parts.append(cards(sprays, Vector((0, 0, 0.05)), 'lavender'))
    return fit(join(name, parts), 0.80, 0.60)


def feather_grass(name):
    """A clump of feather grass: straw-coloured blades with tall cream plumes.
    0.95 across, 1.15 tall."""
    random.seed(5)
    sprays = []
    n = 20
    for i in range(n):
        az = i * 2.39996
        tilt = math.radians(random.uniform(0, 13))
        up = Vector((math.sin(tilt) * math.cos(az), math.sin(tilt) * math.sin(az), math.cos(tilt)))
        r0 = random.uniform(0.0, 0.07)
        origin = Vector((math.cos(az) * r0, math.sin(az) * r0, 0.0))
        sprays.append((origin, up, perp(up, i * math.pi / n + random.uniform(-0.1, 0.1)), random.uniform(0.95, 1.15)))
    o = cards(sprays, Vector((0, 0, 0.2)), 'grass')
    o.name = o.data.name = name
    return fit(o, 0.95, 1.15)


def rush_chair(name):
    """Ladder-back dining chair in dark wood with a woven rush seat. 0.46 x 0.47 x 1.02."""
    seat_z, wd = 0.45, 'walnut'
    parts = []
    lean = math.radians(-5)
    for sx in (-1, 1):
        parts.append(rod((sx * 0.20, -0.195, 0), (sx * 0.20, -0.195, seat_z + 0.01), 0.019, wd))
        parts.append(rod((sx * 0.185, 0.185, 0), (sx * 0.185, 0.185 + math.tan(-lean) * 1.02, 1.02), 0.018, wd))
        bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=6, radius=0.021, location=(sx * 0.185, 0.185 + math.tan(-lean) * 1.02, 1.02))
        parts.append(finish(bpy.context.active_object, wd, 0.0))
        for z in (0.13, 0.27):
            parts.append(rod((sx * 0.195, -0.195, z), (sx * 0.185, 0.185 + math.tan(-lean) * z, z), 0.010, wd, verts=8))
    for z in (0.16, 0.30):
        parts.append(rod((-0.20, -0.195, z), (0.20, -0.195, z), 0.010, wd, verts=8))
    parts.append(rod((-0.185, 0.185 + math.tan(-lean) * 0.20, 0.20), (0.185, 0.185 + math.tan(-lean) * 0.20, 0.20), 0.010, wd, verts=8))
    for z in (0.60, 0.72, 0.84, 0.955):
        y = 0.185 + math.tan(-lean) * z
        parts.append(grain(rbox((0.36, 0.014, 0.062), (0, y + 0.004, z), wd, 0.005, rot=(lean, 0, 0), segments=1), 0, wd))
    # The seat: one piece of woven rush, the weave laid across it once.
    seat = rbox((0.44, 0.42, 0.04), (0, -0.005, seat_z), 'rush', 0.016, segments=3)
    me = seat.data
    bm = bmesh.new()
    bm.from_mesh(me)
    uv = bm.loops.layers.uv.verify()
    for f in bm.faces:
        for l in f.loops:
            l[uv].uv = (l.vert.co.x / 0.44 + 0.5, (l.vert.co.y + 0.005) / 0.42 + 0.5)
    bm.to_mesh(me)
    bm.free()
    parts.append(seat)
    return join(name, parts)


PACK = [
    ('rope_chair', rope_chair),
    ('teak_table', teak_table),
    ('porch', porch),
    ('wall_lantern', wall_lantern),
    ('path_light', path_light),
    ('terracotta_urn', terracotta_urn),
    ('olive_tree_pot', olive_tree_pot),
    ('lavender', lavender),
    ('feather_grass', feather_grass),
    ('rush_chair', rush_chair),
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
