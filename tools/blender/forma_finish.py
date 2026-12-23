# Finishes the pieces modelled in forma (tools/forma/*.forma -> tools/forma/build/*.glb,
# built by tools/forma/build.mjs): gives each part HomeDesigner's own material (the
# seamless textures in tools/blender/textures), projects UVs in real metres, joins the
# parts and writes public/models/<name>.glb. Run inside Blender:
#
#   HD_ROOT = r'<repo>'; exec(open(HD_ROOT + '/tools/blender/forma_finish.py').read())
#
# forma names a part's material; this table says which HomeDesigner material that is.
import bpy, glob, math, os

ROOT = globals().get('HD_ROOT')
_g = {'HD_ROOT': ROOT, 'HD_LIB': True, '__name__': 'pack'}
exec(compile(open(os.path.join(ROOT, 'tools', 'blender', 'furniture_pack.py'), encoding='utf-8').read(), 'furniture_pack.py', 'exec'), _g)
material, box_uv, MATS, cut_out = _g['material'], _g['box_uv'], _g['MATS'], _g['cut_out']

MAP = {
    'oak': 'oak', 'oak_dark': 'walnut', 'walnut': 'walnut', 'walnut_light': 'oak',
    'linen': 'linen', 'metal': 'metal', 'steel': 'steel', 'steel_dark': 'metal',
    'cast_iron': 'cast_iron', 'slate': 'slate', 'marble': 'marble',
    'ceramic_white': 'gloss_white', 'chrome': 'chrome', 'brass': 'brass',
    'gloss_black': 'gloss_black', 'ebony': 'gloss_black', 'ivory': 'ivory', 'mirror': 'mirror',
    'bottle': 'bottle', 'foil': 'foil', 'soot': 'soot', 'log': 'bark', 'fire': 'fire', 'ember': 'ember', 'water': 'water',
}


def finish_one(path, out_dir):
    name = os.path.splitext(os.path.basename(path))[0]
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete()
    bpy.ops.import_scene.gltf(filepath=path)
    parts = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    for o in parts:
        bpy.ops.object.select_all(action='DESELECT')
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        src = o.data.materials[0].name.split('.')[0] if o.data.materials else 'steel'
        key = MAP.get(src)
        if key is None:
            raise ValueError(f'{name}: forma material "{src}" has no HomeDesigner material in MAP')
        o.data.materials.clear()
        o.data.materials.append(material(key))
        # Soft where the surface curves, crisp at real edges.
        try:
            bpy.ops.mesh.customdata_custom_splitnormals_clear()
        except Exception:
            pass
        for p in o.data.polygons:
            p.use_smooth = True
        o.data.set_sharp_from_angle(angle=math.radians(38))
        for layer in list(o.data.uv_layers)[1:]:
            o.data.uv_layers.remove(layer)
        if o.data.uv_layers:
            o.data.uv_layers[0].name = 'UVMap'
        bpy.context.view_layer.update()
        box_uv(o, MATS[key][1])
    bpy.ops.object.select_all(action='DESELECT')
    for o in parts:
        o.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    o = bpy.context.active_object
    o.name = o.data.name = name
    for e in [x for x in bpy.context.scene.objects if x is not o]:
        bpy.data.objects.remove(e)
    bpy.context.scene.cursor.location = (0, 0, 0)
    bpy.ops.object.origin_set(type='ORIGIN_CURSOR')
    bpy.ops.object.select_all(action='DESELECT')
    o.select_set(True)
    out = os.path.join(out_dir, name + '.glb')
    bpy.ops.export_scene.gltf(filepath=out, export_format='GLB', use_selection=True, export_apply=True, export_yup=True)
    d = o.dimensions
    return f'{name}: {d.x:.2f} x {d.y:.2f} x {d.z:.2f} m, {len(o.data.polygons)} faces, {os.path.getsize(out) // 1024} KB'


only = globals().get('HD_ONLY')
report = []
for f in sorted(glob.glob(os.path.join(ROOT, 'tools', 'forma', 'build', '*.glb'))):
    if only and os.path.splitext(os.path.basename(f))[0] not in only:
        continue
    report.append(finish_one(f, os.path.join(ROOT, 'public', 'models')))
print('\n'.join(report))
