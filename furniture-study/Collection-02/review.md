# Light & joinery · Collection 02

Open index.html after extracting the archive. Every card links to both GLBs, a Blender source, a transparent thumbnail and three additional views. The salon also uses the reading chaise and nesting ovals from Collection 01. Those two pieces are excluded from this batch and its measurements.

## Style references

These are original procedural studies. No online model, image or texture was imported.

- [Houzz 2026](https://pro.houzz.com/pro-learn/blog/2026-houzz-kitchen-trends-article) informed the timber finishes and coffee station.
- [ELLE Decor lighting](https://www.elledecor.com/design-decorate/a70205228/best-lighting-trends-2026/) informed the sculpted plaster uplight. [Spring 2026 lighting](https://www.lights.co.uk/newsroom/2026/2026-02-12-lighting-trends-spring-2026) informed the opal globe composition.
- [Milan Design Week field notes](https://www.element-designs.com/blog-posts/milan-design-week-trends-2026) informed the curved cabinet end and metal inlay.
- [Japan House](https://www.japanhouse.jp/en/stories/03-house.html) informed the lattice panel. [The Met](https://store.metmuseum.org/blog/celebrating-a-century-of-art-deco) provided historical context for the fan, tiered light and sunburst.

## Placement

The origin is the centre of the base. GLB units are metres, +Y up, +Z front. The footprint includes protrusions such as handles, shelves and the extended ladder. Plan coordinates are centimetres, +X east and +Y south. Rotations of 0, 90, 180 and 270 degrees face south, west, north and east respectively. Keep the rear edge on the room side of the finished wall. Anchor ceiling fixtures by their canopy and tabletop lights on a surface. The two floor lights stand freely. Mount heights are measured to the bottom. Clearances are planning suggestions. Check door swings, wall length, glazing, overhead clearance and circulation separately.

Each file carries asset.extras.homeDesignerPlacement. The same rules are in placement.json for offline planning. The local helper in source/placement.mjs resolves orientation, mounting height and wall offsets. No live planner has been changed. Light sources are emissive materials. The salon uses Cycles with additional studio lighting. Light spill, ceiling corrections, snapping, recolouring and interaction still need client testing.

## Checks and rebuilding

Checked against the original local snapshot of JustLinkIt1/Homedesigner-free at 15713b60, the earlier public manifest snapshot and Collection 01. All 24 IDs are new. The local review catalog is intentionally outside the release schema. The original source has no assigned licence and is unsupported by the current provenance validator. No pricing, publishing or integration has been performed.

The normal-view and detailed sets use Meshopt. Textured pieces use embedded WebP. Measurements include placement metadata. Both fit files use the repository audit. Dimensions are width, depth and height in cm. Tests cover GLB parsing, local hashes, reopened geometry, floor contact, centre, dimensions, direction, wall offsets and support height. The desktop app and Android were not run.

Rebuild only in a copy. Run source/build.py in a fresh background Blender 5.2.1 process with factory settings, then source/placement.py in Python. Run source/verify.py and source/preview.py separately in background Blender and source/test-placement.mjs with Node. The builder writes over generated assets. The staged salon script expects Collection 01 render1 one directory above this collection. The HTML and contact sheet are snapshots of the delivered files.
