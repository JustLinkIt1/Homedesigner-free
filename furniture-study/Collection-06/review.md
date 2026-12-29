# Collection 06 | The finishing touches

12 original tabletop accessories with ui1 and render1 GLBs, editable Blender sources and thumbnails. 12 original wall prints, each a 512 px WebP with real repeat size in papers/catalog.json. Patterns are generated from scratch in source/wallpapers.mjs with the existing sharp package. No reference images or textures were copied. The muted checks and stripes are informed by [Homes and Gardens on layered interiors](https://www.homesandgardens.com/decor/british-trends-american-designers-love).

Open index.html to see the pieces, dimensions, sizes and wall patterns. The local review app offers the Paper and objects template, plus a Wallpaper group in the wall picker. The desktop app can use the existing material pipeline. The review script injects swatches and copies WebPs into the local build only. The room uses the heights of its four host pieces to position small objects. Placement is static and will not follow a moved host automatically.

For tabletop placement use a level supporting surface, centre the footprint within usable bounds and set the base to the host's upper elevation. The existing app helper tests a point against rectangular footprints, not the full shape. It can select an unsuitable object or permit an overhang. Surface metadata does not enable automatic production AI placement.

Rebuild in a copy using background Blender 5.2 in factory mode for source/build.py, then Python for source/placement.py, Node for source/test-placement.mjs and background Blender for source/verify.py and source/preview.py. Use the repository's furniture-study/import-tags.py after rebuilding to refresh the import index. No third-party licence is asserted. Cloud provenance rules remain unchanged.
