# Collection 07 · The finishing touches

Thirty original accessories, plants, artworks, window and door treatments, and rugs. Start with index.html for the gallery, measurements.csv for sizes or directions.html to rotate the plan footprints. All designs, including the ten prints, were created procedurally. The references below informed the selection. No external model or image assets were used.

## Design references

- The [1stDibs 2026 designer survey](https://investors.1stdibs.com/news/news-details/2025/2026-Interior-Design-Trends-1stDibs-Survey-Identifies-Maximalism-Chocolate-Brown-and-Vintage-Antiques-as-Top-Designer-Choices/default.aspx) prompted the irregular Wool shoal rug, dark wood and cocoa accents, and the mix of graphic and vintage-inspired objects.
- [Homes & Gardens on curtains in 2026](https://www.homesandgardens.com/interior-design/curtain-trends-2026) informed the layered voile pair, the gathered tiebacks and the return of decorative trims.
- [Livingetc on tapestry](https://www.livingetc.com/features/the-narrative-tapestry-renaissance) inspired the woven landscape with individual fringes. The porcelain relief and the Eclipse wall sculpture cast real shadows from raised geometry.
- [Gardening Know How on 2026 houseplants](https://www.gardeningknowhow.com/houseplants/best-houseplants-to-buy-in-2026-according-to-experts) informed the trailing greenery. The other plants cover upright, broad-leaf, sculptural and flowering silhouettes.

## Local review

Run node scripts/furniture-local.mjs from the repository with existing dependencies and serve dist-furniture on loopback. Search collection7. The three templates are Textile salon, Garden studio and Linen retreat. The review build redirects remote catalog requests to an empty local manifest. If polygon-clipping is unavailable, the build uses a geometry fallback. Do not rely on that build for complex floor editing.

Use the GLB asset.extras.homeDesignerTags and homeDesignerPlacement fields, also mirrored in catalog.json and placement.json. The file coordinates are metres, floor or support at Y = 0, +Z front and +Y up. The placement data uses centimetres. Use source/placement.mjs to rotate a wall anchor or resolve a base height. Leave space below the hanging plant. Fit the curtain rail to the opening, including door swing clearance. Artwork should avoid openings. Surface pieces need a host height and enough support area. The demo scenes use fixed positions, without automatic attachment or resizing.

## Export and checks

Use a working copy. Rebuilding replaces generated files. In the repository, Collection-07 sits under furniture-study. The included PNGs suffice to build the models. To edit the prints, run source/prints.mjs with Node and sharp available. Run source/build.py in a new factory background Blender 5.2 process with the bundled glTF exporter. Run source/placement.py with standard Python to reapply tags after export. If editing classifications, run furniture-study/import-tags.py from the repository instead. Run source/verify.py and source/preview.py separately in background Blender, then node source/test-placement.mjs. Refresh the static contact sheet and HTML gallery after changing designs.

The two tiers use Meshopt with embedded WebP for mapped materials. The review GLBs were reimported into Blender for triangle, dimension, centring, floor and hash checks. The JavaScript tests exercise rotations, wall anchors and support heights. These checks cover model data. They do not measure mobile frame rate, cloth motion or transparency sorting. The textiles are static. All models are original candidates with no price or third-party licence assigned. Production validation and automatic AI placement still require integration.
