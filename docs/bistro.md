# Bistro scene

`Bistro` is the Amazon Lumberyard Bistro exterior, loaded when it is selected.
Credit: Amazon Lumberyard Bistro, by Amazon Lumberyard via NVIDIA ORCA,
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The converted copy is
simplified (fewer triangles), drops the textures and gives each material an
approximate colour picked from its name.

The model is not in this repository. The renderer fetches one file, checks its
size and SHA-256 against the manifest, and keeps the previous scene if anything
fails. The manifest lives in `src/gi/mesh-models.ts`.

## Rebuild the file

1. Download `Exterior.zip` from the
   [McGuire Computer Graphics Archive](https://casual-effects.com/g3d/data10/research/model/bistro/Exterior.zip)
   and extract `exterior.obj` and `exterior.mtl` into an empty directory.
2. Convert (about five seconds):

   ```sh
   node scripts/run-ts.mjs scripts/convert-bistro.ts exterior.obj exterior.mtl bistro.wgmb 250000
   ```

   It prints the file's `bytes` and `sha256`. The last argument is the target
   triangle count.

3. Publish `bistro.wgmb` where the app can fetch it cross-origin (an R2 bucket on
   a custom domain with CORS allowing the app's origin and long-lived caching),
   under a name that includes the hash.
4. Record the URL, `bytes` and `sha256` in the manifest, and redeploy.

## File format

Little-endian. Eight header words (magic `WGMB`, version, triangles, nodes,
materials, flags, maximum depth, zero), then the BVH nodes, positions, normals
(when flagged), material ids and materials. `src/gi/mesh-file.ts` is the
reference.
