# Collection 08 · A house in detail

Thirty original Blender designs across five groups. Open index.html to see the pieces, compare export sizes and open the editable files. Use directions.html to rotate the plan footprints. Measurements are in measurements.csv.

## Design references

[Homes & Gardens on kitchens in 2026](https://www.homesandgardens.com/decor/kitchens/homes-and-gardens-best-kitchens-of-2026) informed the freestanding espresso bar and displayed ceramics. The Amalfi breakfast template pairs a soft green press with a butter-yellow toaster, a citrus tree and cobalt plates.

[Homes & Gardens on 2026 lighting](https://www.homesandgardens.com/interior-design/lighting-trends-for-2026) informed the open weave and sculptural shades. The cane pendant uses two interlacing sets of curved ribs. Lower detail reduces the number of ribs and the sides of each section.

[House Beautiful on fringe](https://www.housebeautiful.com/design-inspiration/a74666574/fringe-accents-home-trends/) informed the skirt, trim and fringe in the Rose reading room. The floor cushions have raised stripes and handles. The folded blankets use separate draped surfaces and tassels. All geometry and textures are generated locally. No downloaded meshes, images or brand assets are included.

## Reviewing the rooms

Run node scripts/furniture-local.mjs with the existing dependencies from the repository root and serve dist-furniture on loopback. Search collection8. Use the template names Amalfi breakfast, Rose reading room and Cathedral hall. Orbit inside each room to see wall pieces from the front. Check the glass cake dome, the narrow prism rods, the arched mirror and the folded textiles at normal viewing distance. The review build uses an empty local cloud manifest. The local geometry fallback leaves polygon-clipping operations unavailable.

## Placement

The GLBs use metres, +Y up, +Z front and a centred base. Dimensions, mounting heights and recommended front clearances in the placement records use centimetres. The records are embedded in asset.extras.homeDesignerPlacement and classification is in asset.extras.homeDesignerTags. The index supplies stable ids, product types, rooms, styles and tags. Standalone lights have luminous surfaces. Their materials do not guarantee point lighting or realistic reflections in the app. The arched mirror uses a silver finish with soft diagonal highlights baked into a small texture. The loopback viewer does not show a live room reflection.

Place the press and toaster on a worktop. Check the support footprint and set the base to the host height. Keep wall accessories clear of openings. Anchor the rear edge to the finished wall, following source/placement.mjs. Hang the ceiling pieces above furniture and away from walkways. The sample rooms set support heights explicitly. No attachment constraints, flexible cloth, working appliances or automatic production AI selection are included.

## Reproduction

Use a working copy. Generated files are overwritten. In a separate factory background Blender 5.2 instance run source/build.py, then run source/placement.py with standard Python to reapply tags. To reclassify pieces from the source decorators run furniture-study/import-tags.py from the full repository instead. Run source/verify.py and source/preview.py in independent background Blender processes and node source/test-placement.mjs for placement checks. Regenerate the static gallery and contact sheet if designs change.

The two tiers use Meshopt, with embedded WebP on textured materials. The Blender reimport checks verify dimensions, origin, triangle counts and hashes. The placement tests exercise rotations, rear anchors, mounting heights and the embedded tags. These are review assets. Device performance, production cloud validation and automatic AI placement require separate testing. The models are original, with no third-party licence or price tier assigned.
