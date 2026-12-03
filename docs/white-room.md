# The White Room

The White Room by [Jay-Artist](https://www.blendswap.com/blends/view/41683),
via [Benedikt Bitterli's Rendering Resources](https://benedikt-bitterli.me/resources/).
The Mitsuba archive's `LICENSE.txt` specifies
[CC BY 3.0](https://creativecommons.org/licenses/by/3.0/).

The conversion positions the mesh around the default camera, approximately
matching the original view. It uses flat diffuse shading, keeps solid RGB
diffuse reflectance from the XML, and assigns flat colors in place of bitmap
textures. Plastic, metal, opaque dielectrics and opacity-masked surfaces are
approximated as opaque diffuse surfaces. The small radio glass cover is omitted.
The app's atmospheric sun and sky replace the original rectangular emitters.

## Residual noise through the windows

Chrome 158 on Apple Metal WebGPU, at 320 × 256 with the default camera, a
154° sun azimuth, a 30° elevation and fixed exposure. Both modes used their
default denoising and reuse settings. Four pairs of independently seeded
renders per mode accumulated the same number of frames, waiting for GPU
completion after each frame. A separate sun-only pass split the lower 38% of
the frame, below the windows, into shaded (29,372 pixels) and sunlit
(1,668 pixels) surfaces.

The table reports the median estimated RMS variation in linear luminance,
normalized to the region's mean. For each pair, the estimate is the RMS
difference between replicas divided by √2.

| Method               | Shaded, 32 frames | Sunlit, 32 frames | Shaded, 128 frames | Sunlit, 128 frames |
| -------------------- | ----------------: | ----------------: | -----------------: | -----------------: |
| ReSTIR GI            |             13.3% |              4.5% |               9.7% |               3.1% |
| ReSTIR + PT fallback |             13.4% |              4.4% |               9.7% |               3.1% |

The shaded area retained roughly three times the relative variation of the
sunlit area after 128 frames in both modes. ReSTIR + PT fallback directly
samples the sky at the first diffuse surface. The modes also differ in light
transport, so these measurements characterize each mode's output.

## Rebuild and publish

1. Download [the Mitsuba 3 archive](https://benedikt-bitterli.me/resources/mitsuba/living-room-2.zip)
   (SHA-256 `848553497c430de971e6924487ca0ac15629b61d61e276a454be1635d5b137d7`).
   Extract `LICENSE.txt`, `scene_v3.xml` and `models/` from its top-level
   `living-room-2` directory. Keep the model paths relative to the XML.
2. Flatten the transforms and materials into an OBJ and MTL, then run the WGMB
   converter from the repository root. It simplifies 600,241 input triangles
   to 303,409 and prints the byte count and SHA-256 for the manifest.

   ```sh
   python3 scripts/prepare-white-room.py /path/to/living-room-2/scene_v3.xml white-room.obj
   node scripts/run-ts.mjs scripts/convert-white-room.ts white-room.obj white-room.mtl white-room.wgmb
   ```

3. Publish the WGMB file to the `web-gi-models` R2 bucket using the same public
   URL and GET CORS policy as [Bistro](bistro.md). Use the first eight characters
   of the file's SHA-256 in the object name.

   ```sh
   hash_prefix=$(shasum -a 256 white-room.wgmb | cut -c1-8)
   pnpm exec wrangler r2 object put "web-gi-models/white-room-${hash_prefix}.wgmb" \
     --remote --file white-room.wgmb --content-type application/octet-stream \
     --cache-control 'public, max-age=31536000, immutable'
   ```

4. Verify the public response's bytes, SHA-256 and GET CORS header. Update
   the White Room entry in `src/gi/mesh-models.ts` with the verified values.
