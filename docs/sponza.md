# Sponza scene

`Sponza` shows the open-roof atrium of Sponza Palace in Dubrovnik. The default
view looks along the colonnades from inside the courtyard. The time-of-day
controls change how the sun enters through the roof opening.

Crytek Sponza, © 2010 Frank Meinl, Crytek, based on Marko Dabrovic's original.
The [McGuire archive's model record](https://casual-effects.com/g3d/data10/common/model/crytek_sponza/info.js)
identifies this OBJ distribution as [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/).
The conversion retains all 262,267 triangles and rotates, scales and positions
the mesh to frame the atrium. It uses flat shading and approximate material
colours, with no textures or transparency masks.

## Rebuild and publish

1. Download the [McGuire archive's sponza.zip](https://casual-effects.com/g3d/data10/common/model/crytek_sponza/sponza.zip)
   (SHA-256 `da005cbee0be2df2abc8513f3ceb61bcb6f69aac112babcd9c00169a27c2770c`).
   Extract only `sponza.obj` and `sponza.mtl`.
2. Convert from the repository root. The converter prints the byte count and
   SHA-256 for the manifest.

   ```sh
   node scripts/run-ts.mjs scripts/convert-sponza.ts /path/to/sponza.obj /path/to/sponza.mtl sponza.wgmb
   ```

3. With authorized access to the Bantex Cloudflare account, publish to its
   `web-gi-models` R2 bucket. Use the first eight characters of the output's
   SHA-256 in the object name. The public URL and GET CORS policy are shared
   with [Bistro](bistro.md).

   ```sh
   hash_prefix=$(shasum -a 256 sponza.wgmb | cut -c1-8)
   pnpm exec wrangler r2 object put "web-gi-models/sponza-${hash_prefix}.wgmb" \
     --remote --file sponza.wgmb --content-type application/octet-stream \
     --cache-control 'public, max-age=31536000, immutable'
   ```

4. Verify the public URL's response bytes, SHA-256 and GET CORS header. Update
   the Sponza entry in `src/gi/mesh-models.ts` with the verified values. The
   picker only lists Sponza while that manifest is present.
