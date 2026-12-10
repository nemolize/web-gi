# London scene

`London` shows a kilometre of Westminster around the Palace of Westminster,
Westminster Bridge, and the Thames. It uses the Environment Agency's
[2022 LiDAR Composite Digital Surface Model (DSM), 1 m, last return][dsm].
The data were cropped, triangulated, simplified, and given flat colours.

© Environment Agency copyright and/or database right 2022. All rights reserved.
The data are licensed under the [Open Government Licence v3.0][ogl], which
allows adapting and publishing them with the attribution above.

The DSM measures the upper surface of the city, including roofs, trees, and
bridge decks. It gives one height at each position, so the mesh has sloped
facades at roof edges and fills in under bridge decks. The Thames colour follows
the survey's flat 3.11 m and 3.25 m water levels and a low elevation band in the
southern river corridor. The colour is approximate near banks and boats.

Set the Sun controls to 51.5° N and 0.1° W to use Westminster's solar angles
for the selected date and time.

## Rebuild

Follow the [Shibuya workflow](shibuya.md) for the crop, scene registration,
WGMB packaging, and publication. For London, the input is two GeoTIFFs in
British National Grid (EPSG:27700). The conversion uses the DSM for the whole
surface, including the ground and buildings, and uses no third-party footprints
or road layers.

1. Download the two last-return DSM tiles from Environment Agency and extract
   the GeoTIFFs.

   ```sh
   source_url=https://environment.data.gov.uk/tiles/collections/survey/lidar_composite_last_return_dsm/2022/1
   curl -fL "$source_url/TQ2575" -o TQ2575.zip
   curl -fL "$source_url/TQ3075" -o TQ3075.zip
   unzip TQ2575.zip TQ27ne_LZ_DSM_1m.tif
   unzip TQ3075.zip TQ37nw_LZ_DSM_1m.tif
   shasum -a 256 TQ27ne_LZ_DSM_1m.tif TQ37nw_LZ_DSM_1m.tif
   ```

   | Input                  | SHA-256                                                            |
   | ---------------------- | ------------------------------------------------------------------ |
   | `TQ27ne_LZ_DSM_1m.tif` | `3b0fdd3e89251706411558ef91df8892094fa5799934a929ff75919d9c83805c` |
   | `TQ37nw_LZ_DSM_1m.tif` | `c9c06d02a7e0bc185a30acc281c4c9f00cc9625f770d6f8c7f3ba9d59b435948` |

2. Extract pixel centres from the window with outer bounds E 529840–530841
   and N 178990–179991. The resulting 1001 × 1001 samples span 1 km. The script
   checks the grid and requires valid elevations across the entire crop.

   ```sh
   uv run --python 3.12 --no-project --with rasterio==1.5.2 \
     python scripts/extract-london-dsm.py \
     TQ27ne_LZ_DSM_1m.tif TQ37nw_LZ_DSM_1m.tif westminster.f32
   ```

3. Convert the grid to WGMB. The converter places the model in the app's sun
   frame (east is `+x`, south is `+z`). It simplifies the 2,000,000 grid
   triangles to 299,998, preserving the crop boundary, for a file of
   18,727,136 bytes (17.9 MiB). It enforces the same 350,000-triangle and
   35 MiB limits and default WebGPU buffer checks as Tokyo Station and Shibuya.

   ```sh
   node scripts/run-ts.mjs scripts/convert-london.ts westminster.f32 london.wgmb
   ```

4. Follow [Shibuya's publish steps](shibuya.md#publish) using `london` as the
   object name prefix. Check bytes, SHA-256, and CORS on the public download.
   Record the verified URL, bytes, and SHA-256 in the `london` manifest entry in
   `src/gi/mesh-models.ts`.

[dsm]: https://www.data.gov.uk/dataset/cf3f1137-c12b-44a1-a835-e80fe4a60b92/lidar-composite-digital-surface-model-dsm-1m
[ogl]: https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/
