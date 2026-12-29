# Collection 05 | Space for a daily ritual

32 original HomeDesigner assets, with editable Blender sources and two compressed GLBs per item. These candidates have no third-party licence claim. No files are added to public/models. They are separate from the production cloud feed, whose existing provenance checks do not accept these sources.

Open index.html for all models, dimensions and file sizes. Use directions.html to rotate any footprint. In the local review app, search for collection5 or open one of the four templates.

- Wellness suite. A cedar sauna with glazed front, slate plunge, slatted relaxation bed, yoga station, free weights and three exercise machines.
- Artist workroom. Navy cabinetry, a standing desk, task chair, felt divider, flat files, easel, tilted drawing surface and a sewing station.
- Woodland playroom. A loft and den, an arched reading seat, low shelving, pull-out bins, an activity table, a rabbit chair and two toys.
- Laundry and mudroom. A stacked appliance cabinet, pet shower, coat and sorting stations, feeding cupboard, ironing board, wall-mounted airer and bicycle dock.

## Implementation

In centimetres, use placement.json for the plan footprint, access recommendations and mounting. Each glTF asset contains the same record under asset.extras.homeDesignerPlacement. GLBs use metres, +Y up, +Z front and a centred base. The airer hangs at 124 cm. The cycle faces a seated user, the reformer and rower expose their long working edges, and the loft ladder is front-right. These are static visual models. Clearances, equipment and children's furniture are visual design suggestions only. Check actual product dimensions and installation requirements before specifying real equipment.

ui1 uses solid material colours. render1 adds mesh detail and WebP patterns where appropriate. Emissive strips are visual materials. The scene and renderer control illumination and glass. Studio images use Cycles on the exported render1 geometry. Cloud publishing, production AI decisions and phone performance have not been tested.

## Reproduction

In a working copy use Blender 5.2 in background factory mode with source/build.py. Run source/placement.py in Python to inject metadata and refresh hashes before running node source/test-placement.mjs. Use background Blender for source/verify.py and source/preview.py. The app review build uses scripts/furniture-local.mjs in the repository.

## References

The design directions draw on [Houzz searches for wellness and play spaces](https://www.houzz.com/magazine/8-design-trends-emerging-in-2026-stsetivw-vs~185246097), [home office interiors](https://www.houzz.com/magazine/the-top-10-new-home-offices-of-2026-stsetivw-vs~186073807) and [kids' bedrooms](https://www.houzz.com/magazine/the-10-most-popular-new-kids-bedrooms-of-2026-stsetivw-vs~186073843). No third-party model, image or texture was imported.
