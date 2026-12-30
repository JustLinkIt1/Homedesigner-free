# Collection 09 · Compact bathroom

Six original Blender assets for review. The collection contains reusable components only. Project files, house drawings and photographs stay outside this library.

## Catalogue notes

Use the stable type IDs in the parent import index. All entries use metres in glTF, centimetres in the index, a bottom-centre pivot and a +Z front. Place the back against a wall. Heights are measured from the finished floor to the model base.

| ID | Base (cm) | Use |
| --- | ---: | --- |
| maison_suspendu | 9 | Wall-hung bowl, upright seat and separate flush plate |
| maison_lave | 33 | Compact hand basin with trap and tap. Rim at 85 cm |
| maison_triptych | 113 | Mirrored cabinet with an open shelf. Simulated silver finish |
| maison_lin | 44 | Towel and paper holder with a clear span between them. The bounding box overlaps the basin when mounted around it |
| maison_barre | 174 | Linear wall light. The diffuser is emissive |
| maison_rampant | 154 | Sloped soffit rising towards the room. Fit it to the actual stair geometry |

Use the same original-asset review and publication process as earlier collections. No cloud URLs or distribution licence are assigned in this package. The local review build uses the assets directly. A Git commit does not update a hosted catalogue.

## Rebuild and verify

Run Blender in factory background mode with source/build.py. Run the parent import-tags.py with Python to refresh the embedded tags, hashes, sizes and index. In factory background Blender run source/verify.py to check both GLB tiers and source/preview.py to render the thumbnails and views. The editable .blend files are individual parts.
