# Furniture and wallpaper import guide

The study is a local review library of 214 models and 12 wall coverings. Read import-index.json for file paths relative to furniture-study, hashes, byte sizes, dimensions in placement, placement hints and classification. import-index.csv is a flat interchange version with pipe-delimited lists. Use the index from the same package as the files because inserting metadata changes the file hash.

- id is the stable asset key. Preserve the existing type key for the five overrides. action separates those replacements from additions.
- productType is a specific furniture or covering type. rooms is an array of suggested spaces. style is a readable design label. tags supplies prefixed, lowercase search terms for type, room and style. Wallpapers also have pattern tags. The first collection's style labels and all room assignments are editorial suggestions.
- GLB units are metres, +Y up, +Z front. The top-level glTF asset.extras.homeDesignerPlacement describes the footprint and placement in centimetres. For surface objects, baseCm is null until a support has been chosen. Sample scenes use host height. No parent-child constraint is created.
- Collection 07 adds 30 models. The source decorators specify product type, rooms, style and mounting. Use placement.align and railHeightCm to position treatments, avoidOpenings for artwork and allowFurnitureAbove for rugs. Anchor the hanging pothos to the ceiling and keep it outside walking paths.
- Collection 08 includes kitchen objects, lights, botanicals, wall accents and soft furnishings. Use supportRequired for tabletop pieces and avoidOpenings for walls. Place ceiling fixtures above furniture and keep them clear of walkways. Emissive materials alone do not ensure dynamic lighting.
- Collection 09 adds six wall-mounted WC components. Preserve the mounting heights and +Z fronts. The towel and paper holder share one mesh with an open centre for the basin. The soffit rises away from its back wall. The mirror uses a baked highlight, and the light has an emissive edge.
- The WebP files carry tags in XMP dc:subject. Their scaleCm is the width and height of a repeat. These are colour textures, not height maps.
- The import ZIP contains metadata-enriched copies of all 428 GLBs, their thumbnails, the 12 WebPs and two matching indexes. The first four collections in Git retain their original bytes, with tags in the index. The latest five also carry asset.extras.homeDesignerTags in Git.
- Run Python on furniture-study/import-tags.py with an optional output ZIP path to regenerate. The script updates Collections 05 through 09 placement and catalog files, validates the earlier hashes and writes the two indexes. Run after rebuilding any geometry.

## Scope

Original review assets. No cloud source or third-party licence is asserted. Do not treat this index as a production cloud manifest. The loopback review build adds material swatches and models locally. Existing catalog assets and bundled wall textures are outside the import pack. The app does not yet consume these placement hints in production AI generation.
