# Collection 03 · Bath and bedroom

Open index.html after extracting the archive. Each piece links to two GLBs, an editable Blender scene, a transparent thumbnail and three directional views. directions.html reads a snapshot of the placement records offline. The room scenes use the new assets, with additional floors, architectural details and studio lighting.

## References

The [2026 Houzz bathroom study](https://www.houzz.com/magazine/the-bathroom-features-homeowners-want-most-in-2026-stsetivw-vs~185811167) informed the low-curb shower, soaking bath, integrated bidet and made-to-measure washstand. [ELLE Decor's bedroom report](https://www.elledecor.com/design-decorate/a70001124/bedroom-design-trends-2026/) informed the upholstered wings and tonal layered bedding. [Japanese bathing traditions](https://www.finehomebuilding.com/project-guides/bathroom-design/japanese-inspired-bathroom) informed the deep timber bath. Other studies explore Victorian slipper baths, Mediterranean arches, Art Deco dressing furniture and traditional campaign storage. All geometry and surfaces were created locally. No external model or image was imported.

## Placement

Use glTF metres, +Y up, +Z front and a centred base. Dimensions in the catalog are width, depth and height in cm. Clockwise plan rotations 0, 90, 180 and 270 face south, west, north and east. A bed faces its foot. Bed allowances are 65 cm either side. The shower opens at the front right. The bath step and built-in ledges count toward footprints. Floor-based bounding boxes include towels and bedding, so their height can exceed the seat or mattress height. Wall heights refer to the base. Centre the lighted mirrors over the washstand. Clearances are layout preferences. The planner still needs to check collisions, door swings and room dimensions.

The GLB asset.extras.homeDesignerPlacement and placement.json carry matching rules. The local helper tests cover 240 directions, 170 wall alignment and access cases and 24 mounting cases. The app has not been changed. The current validator does not support this original Blender provenance. catalog.json is a review file only, with no price, licence grant or live URL.

## Verification

The 24 IDs were compared with the HomeDesigner 15713b60 catalog, earlier public manifest snapshot and both local collections. Both quality tiers use Meshopt. Textured pieces use embedded WebP. Exact byte counts, SHA-256, material and triangle counts are in measurements.csv. All final files were reopened in Blender and checked for scale, centring, grounding and triangle count. Both repository audits round to 100% of target height. App performance, glass, reflection, light spill and live AI behaviour remain untested.

To regenerate in a copy, run source/build.py in a fresh Blender 5.2.1 background process using factory settings, then source/placement.py with Python. Run source/verify.py, source/preview.py and source/rooms.py individually with background Blender and source/test-placement.mjs with Node. The builder overwrites generated sources and exports. Gallery, placement viewer and contact sheet are snapshots.
