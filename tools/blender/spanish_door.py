# The Spanish front door: six raised panels in honey oak, in an oak frame on a stone
# threshold, with a black iron lever and hinges. Modelled on the door in the AI
# reference render of the Spanish house (6 Dec 2026).
#
#   blender --background --factory-startup --python tools/blender/spanish_door.py
#
# Same conventions as front_doors.py: a closed door in its frame for a 0.90 m x 2.10 m
# opening, origin at the bottom centre of the opening, X = width, Z = up, -Y is the
# outside face. Uses the textured materials of furniture_pack.py, so the oak has
# grain: up the stiles and panels, across the rails. Writes
# public/models/doors/front_spanish.glb. HD_PREVIEW=<folder> also renders a picture.
import bpy, math, os, sys
from mathutils import Vector

ROOT = globals().get('HD_ROOT') or os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
_g = {'HD_ROOT': ROOT, 'HD_LIB': True, '__name__': 'pack'}
exec(compile(open(os.path.join(ROOT, 'tools', 'blender', 'furniture_pack.py'), encoding='utf-8').read(), 'furniture_pack.py', 'exec'), _g)
MATS, rbox, join, OUT = (_g[k] for k in ('MATS', 'rbox', 'join', 'OUT'))

MATS.update({
    'oak_door': ('oak_door.jpg', 0.80, 0.55, 0.0, None),
    'iron': (None, 1.0, 0.5, 0.7, (0.014, 0.014, 0.016, 1)),
    'limestone': (None, 1.0, 0.8, 0.0, (0.62, 0.59, 0.52, 1)),
})

W, H = 0.90, 2.10
FRAME, FRAME_D = 0.055, 0.11
GAP = 0.004
CORE = 0.032          # the leaf between its mouldings
PROUD = 0.007         # stiles and rails over the core, each face
LEAF_W = W - 2 * FRAME - 2 * GAP
LEAF_H = H - FRAME - 0.03 - 2 * GAP
Z0 = 0.03 + GAP       # bottom of the leaf
STILE, MUNTIN = 0.105, 0.085
RAILS = (0.19, 0.105, 0.105, 0.115)   # bottom, two between, top


def grain(obj, axis, mat='oak_door'):
    """Re-project a wooden part so the grain (the texture's U) runs along world `axis`."""
    import bmesh
    tile = MATS[mat][1]
    bm = bmesh.new()
    bm.from_mesh(obj.data)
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
            # A different slice of the board for every part, or the panels repeat.
            l[uv].uv = (w[a] / tile, w[b] / tile + obj.location.x * 1.7 + obj.location.z * 0.31)
    bm.to_mesh(obj.data)
    bm.free()
    return obj


def wood(size, loc, axis, bevel=0.004):
    return grain(rbox(size, loc, 'oak_door', bevel, segments=1), axis)


def cyl(r, depth, loc, rot, mat, verts=14):
    bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=depth, vertices=verts, location=loc, rotation=rot)
    o = bpy.context.active_object
    return _g['finish'](o, mat, 0.0)


def door(name):
    parts = []
    # frame and threshold
    for sx in (-1, 1):
        parts.append(wood((FRAME, FRAME_D, H), (sx * (W / 2 - FRAME / 2), 0, H / 2), 2))
    parts.append(wood((W - 2 * FRAME, FRAME_D, FRAME), (0, 0, H - FRAME / 2), 0))
    parts.append(rbox((W, FRAME_D + 0.06, 0.03), (0, -0.03, 0.015), 'limestone', 0.004, segments=1))
    # leaf
    parts.append(wood((LEAF_W - 0.002, CORE, LEAF_H - 0.002), (0, 0, Z0 + LEAF_H / 2), 2, bevel=0.0))
    inner_w = (LEAF_W - 2 * STILE - MUNTIN) / 2
    free = LEAF_H - sum(RAILS)
    heights = (free * 0.33, free * 0.40, free * 0.27)        # low, middle, top panels
    for side in (-1, 1):
        y = side * (CORE / 2 + PROUD / 2)
        for sx in (-1, 1):
            parts.append(wood((STILE, PROUD, LEAF_H), (sx * (LEAF_W / 2 - STILE / 2), y, Z0 + LEAF_H / 2), 2))
        z = Z0
        for i, rail in enumerate(RAILS):
            parts.append(wood((LEAF_W - 2 * STILE, PROUD, rail), (0, y, z + rail / 2), 0))
            z += rail
            if i < 3:
                h = heights[i]
                parts.append(wood((MUNTIN, PROUD, h), (0, y, z + h / 2), 2))
                for sx in (-1, 1):
                    # a raised field, set in from the mouldings so a shadow line runs round it
                    px = sx * (MUNTIN / 2 + inner_w / 2)
                    parts.append(wood((inner_w - 0.034, PROUD + 0.004, h - 0.034), (px, side * (CORE / 2 + PROUD / 2 - 0.001), z + h / 2), 2, bevel=0.009))
                z += h
    # black iron: lever on a long backplate with a keyhole, both faces; hinges indoors
    hx = LEAF_W / 2 - STILE / 2
    hz = 1.03
    for side in (-1, 1):
        face = side * (CORE / 2 + PROUD)
        parts.append(rbox((0.042, 0.006, 0.25), (hx, face + side * 0.003, hz - 0.02), 'iron', 0.004, segments=2))
        parts.append(cyl(0.011, 0.05, (hx, face + side * 0.028, hz + 0.05), (math.pi / 2, 0, 0), 'iron'))
        parts.append(rbox((0.135, 0.017, 0.019), (hx - 0.055, face + side * 0.052, hz + 0.05), 'iron', 0.007, segments=2))
        parts.append(cyl(0.009, 0.004, (hx, face + side * 0.007, hz - 0.085), (math.pi / 2, 0, 0), 'iron', 10))
    for z in (0.25, 1.05, 1.85):
        parts.append(cyl(0.008, 0.10, (-LEAF_W / 2 - 0.002, CORE / 2 + PROUD + 0.004, z), (0, 0, 0), 'iron', 12))
    return join(name, parts)


def preview(o, folder):
    scene = bpy.context.scene
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    cam.data.lens = 55
    scene.collection.objects.link(cam)
    scene.camera = cam
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    sun.data.energy = 3.0
    sun.rotation_euler = (math.radians(60), 0, math.radians(-25))
    scene.collection.objects.link(sun)
    world = scene.world or bpy.data.worlds.new('w')
    scene.world = world
    world.use_nodes = True
    bg = next(n for n in world.node_tree.nodes if n.type == 'BACKGROUND')
    bg.inputs[0].default_value = (0.8, 0.8, 0.8, 1)
    bg.inputs[1].default_value = 1.0
    scene.render.resolution_x, scene.render.resolution_y = 520, 900
    try:
        scene.render.engine = 'BLENDER_EEVEE'
    except TypeError:
        scene.render.engine = 'BLENDER_EEVEE_NEXT'
    mid = Vector((0, 0, H / 2))
    eye = mid + Vector((0.9, -3.6, 0.25))
    cam.location = eye
    cam.rotation_euler = (mid - eye).to_track_quat('-Z', 'Y').to_euler()
    scene.render.filepath = os.path.join(folder, o.name + '.png')
    bpy.ops.render.render(write_still=True)


bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete()
o = door('front_spanish')
bpy.ops.object.select_all(action='DESELECT')
o.select_set(True)
bpy.context.view_layer.objects.active = o
path = os.path.join(OUT, 'doors', 'front_spanish.glb')
bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_apply=True, export_yup=True)
d = o.dimensions
print(f'front_spanish: {d.x:.2f} x {d.y:.2f} x {d.z:.2f} m, {len(o.data.polygons)} faces, {os.path.getsize(path) // 1024} KB')
if os.environ.get('HD_PREVIEW'):
    preview(o, os.environ['HD_PREVIEW'])
