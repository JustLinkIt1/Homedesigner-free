# Existing inventory review

[Eight comparison renders](baseline.png) · models = bundled, old = live override. Each image is framed independently. Heights below use the repository fit audit on the current cloud files.

| Item | Drawn / intended cm | Recommendation |
|---|---:|---|
| Chest | 43 / 95 | Trial removing the override later. Bundled walnut chest has convincing grain and fits at about 92 cm. |
| Double bed | 63 / 50 | Low upholstered platform. Bundled ornate frame reaches about 158 cm at fit. |
| Bath | 24 / 55 | Build a lengthwise bath with a rolled rim. Current long axis runs into depth. |
| Basin | 62 / 85 | Give the basin a complete pedestal and arched tap. |
| Toilet | 64 / 75 | Refine the skirt, seat and controls. |
| Table lamp | 50 / 55 | Replace faceted shade with pleated linen and a turned base. |

The branch already includes a three-seat sofa, lounge chair, round coffee table, sideboard, floor mirror and potted olive tree. Prioritize a curved conversation sofa, a reading chaise, nested ovals, a record console and a pivoting cheval mirror. Skip a second olive tree. Add an entry bench, serving trolley, valet, writing bureau, divider and dining banquette.

## Final local batch

24 designs, including 19 additions and 5 replacement studies. The extension adds two panelling modules, two fitted storage pieces, two lights, a wall-hung WC with concealed cistern and a floating vanity. Open index.html locally after extraction. The room comparisons are Blender studies, with matched lighting per pair. The dressing suite shows emissive materials under a studio fill. HomeDesigner may display glowing surfaces without the same indirect light. The GLBs contain no lights, cameras or room sets.

Base is JustLinkIt1/Homedesigner-free at 15713b60ab2fcb7541b7ce7734f38c1b53b5c6d2. The 188 built-in entries include openings. There are 108 top-level GLBs (21,557,288 bytes), 119 including subfolders. The public manifest held 47 entries and 22 overrides, ten of which the app explicitly bypasses. Six current comparison downloads matched manifest SHA-256 values. The baseline images use existing assets for comparison only. No third-party model is included in the candidate files.

## Placement

The GLB root asset.extras.homeDesignerPlacement and placement.json contain matching per-model guidance. At zero rotation the usable front points along glTF +Z, Blender -Y and plan +Y. The back is -Z in glTF. In plan coordinates the inward normal is (-sin θ, cos θ), with clockwise degrees from south. For north, east, south and west walls use 0, 90, 180 and 270 degrees respectively. Place the footprint centre half the depth inward from the finished wall face. Use source/placement.mjs for wall alignment or to aim a seat at a target. Clearances are proposed layout preferences. The helper does not check doors, windows, collisions, available wall length or building regulations.

Use the bottom of the model for mount heights. The sconce starts at 135 cm and the vanity at 28 cm. Align the pendant canopy to the ceiling and support the lamp on a table. Keep the wardrobe and panel backs against clear walls. Dimensions in the spreadsheet and placement file are centimetres. Files are in metres. Radial lighting can face any direction. For a bed the foot is the front. The planner still needs a separate integration to use these records.

## Verification and release limits

Both tiers use EXT_meshopt_compression. Render models use finer geometry and embedded WebP where textured. Materials and surfaces are generated locally. The UI set totals 711,916 bytes. The render set totals 2,911,576 bytes. The tiers are alternatives. Measurements and hashes cover final GLBs only. Each was reopened and checked for mesh count, triangle count, SHA-256, base and centring, and dimensions within 1 mm. Both fit reports use scripts/model-catalog/audit_fit.py. All cases rounded to 100% of target height. Node placement tests checked four right angles and one diagonal per file. The 170 wall cases cover the 17 models with wall preferences. Images show render1.

The repository tests models.mjs and furniture-snap.mjs could not start without esbuild. TypeScript build and gltf-transform inspect were unavailable. No dependencies were installed. No app, mobile, live planner, photometric or device performance test ran. Original Blender provenance is unsupported by remoteCatalog.ts. The local catalog is for review and measurement only, with no production URLs, licence grant or pricing. A separate provenance decision and compatible client changes are needed before any release.

## Rebuilding locally

Use Blender 5.2.1 in a fresh background process with factory settings, offline mode and auto-execution disabled. Run source/build.py, then source/placement.py in Python, then source/verify.py in Blender and source/test-placement.mjs with Node. The builder regenerates the source and GLB folders, replacing files of the same name. Preserve edits in a separate copy. Run source/preview.py and source/suite.py in background Blender for the product views and dressing room. The baseline and comparison scripts also expect the separate review workspace with the original snapshot and reference downloads. The archive excludes that workspace.
