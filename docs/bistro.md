# Bistro scene

`Bistro` is the Amazon Lumberyard Bistro exterior, loaded when it is selected.
Credit: Amazon Lumberyard Bistro, by Amazon Lumberyard, via the McGuire Computer Graphics Archive,
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The converted copy is
simplified (fewer triangles) and drops the vertex normals (flat shading). Base
colour (`map_Kd`) and transparency mask (`map_d`) textures are packed into one
2048 x 2048 atlas at reduced resolution (up to 128 px per material, 256 px for the
masked ones) and sampled with nearest filtering; materials with no texture keep
an approximate colour picked from their name. Normal and specular maps are not used.

The model is not in this repository. The renderer fetches one file, checks its
size and SHA-256 against the manifest, and keeps the previous scene if anything
fails. The manifest table is in `src/gi/mesh-models.ts`.

## Rebuild the file

1. Download these from the
   [McGuire Computer Graphics Archive](https://casual-effects.com/g3d/data10/research/model/bistro/)
   directory: `Exterior.zip` (`exterior.obj`, `exterior.mtl`) and the texture
   archives `BuildingTextures`, `PropTextures` and `OtherTextures` (about 1.4 GB
   in total; they are zip files without the extension). Extract each into its own
   folder next to the folder holding the OBJ and MTL, so the MTL's
   `..\BuildingTextures\...` paths resolve:

   ```
   root/Exterior/exterior.obj   root/Exterior/exterior.mtl
   root/BuildingTextures/...    root/PropTextures/...    root/OtherTextures/...
   ```

2. Convert (under a minute; the large Node heap is for the 2.8 M triangle OBJ):

   ```sh
   node --max-old-space-size=8192 scripts/run-ts.mjs scripts/convert-bistro.ts root/Exterior/exterior.obj root/Exterior/exterior.mtl bistro.wgmb 400000
   ```

   It prints the file's `bytes` and `sha256`. The last argument is the target
   triangle count; the result lands a little above it. Alpha-masked groups of
   5000 triangles or more (foliage) keep one card in four, whole, instead of
   being simplified, so a leaf never loses half of itself. A map the converter cannot read, or textures that do not fit
   the atlas, stop the conversion.

3. Publish `bistro.wgmb` where the app can fetch it cross-origin (an R2 bucket on
   a custom domain with CORS allowing the app's origin and long-lived caching),
   under a name that includes the hash.
4. Update Bistro's entry (URL, `bytes`, `sha256`) in `manifests` in `src/gi/mesh-models.ts` and redeploy. The scene appears in the list only while that entry exists.

The current file is in the R2 bucket `web-gi-models` of the Bantex account, served from its `r2.dev` public URL with CORS open for GET; the object name carries the first eight hex digits of the hash. The `r2.dev` URL is rate limited, so move to a custom domain if traffic grows.

## File format

See `src/gi/mesh-file.ts` for the layout.
