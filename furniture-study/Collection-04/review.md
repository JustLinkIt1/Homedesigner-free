# Collection 04 | At home, in company

32 original models, each supplied as one editable Blender project and two metre-scale Meshopt GLBs. These are review candidates. The original source is identified in catalog.json with no third-party licence claim. No model is in public/models. The existing remote catalog does not accept this provenance.

## What to inspect

- Lounge. Look closely at the chrome frame, colour blocking, upholstery channels and edge of the freeform rug. Allow for the rug height when placing furniture.
- Dining. The curved booth faces out of the arc towards the bistro table. On the bar, +Z is the guest side and the shelving opens at the rear.
- Games and music. Leave space on both sides of the games tables and behind the bar. Aim the horn speakers at a listening position. The instruments, games and audio components are static models.
- Terrace. The cabana opens at its foot. The shower and oven face the user. Clearances are layout suggestions for visualisation, not construction requirements.

## Files and checks

Open index.html to see dimensions, weights, triangle counts and angle views. Open directions.html to rotate any footprint. Placement metadata is embedded as asset.extras.homeDesignerPlacement and repeated in placement.json. Axis convention is +Y up, +Z front and -Z rear. Plan positions use cm from the footprint centre. No production AI changes are included.

The ui1 tier uses solid materials. The render1 tier uses denser geometry plus embedded WebP surface patterns where applicable. Previews are Cycles renders of the exported render1 files. Surfaces use colour patterns and material roughness; the weave has no displacement. Metal and glass appearance depends on scene lighting.

With Blender 5.2 in background factory mode run source/build.py, then run source/placement.py with Python, node source/test-placement.mjs, and source/verify.py and source/preview.py in background Blender. Rebuilding writes into this collection, so use a separate working copy. The local review build uses scripts/furniture-local.mjs from the repository root.

## Design references

The briefs draw on the [1stDibs 2026 survey](https://investors.1stdibs.com/news/news-details/2025/2026-Interior-Design-Trends-1stDibs-Survey-Identifies-Maximalism-Chocolate-Brown-and-Vintage-Antiques-as-Top-Designer-Choices/default.aspx), [low seating in Homes and Gardens](https://www.homesandgardens.com/decor/living-rooms/low-slung-furniture-trend) and [Houzz research on games rooms and gardens](https://www.houzz.com/magazine/8-design-trends-emerging-in-2026-stsetivw-vs~185246097). No reference geometry, photography or textures were imported.
