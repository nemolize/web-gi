# Instancing baseline

The measurements every instancing change (#644) is judged against. Nothing here
uses instancing: the trees and vending machines are expanded copies, so stored
and logical triangles are equal. Compare a later change against these rows.

## Fixtures

| Fixture   | Scene                            | What it is                                                                                                              |
| --------- | -------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `city`    | Shinjuku (0.4% exact repetition) | One fixed orbit view over the city                                                                                      |
| `trees`   | `instancingTrees`                | 10,000 copies of one untextured 100-triangle tree on a 100 x 100 grid, 5 m apart, plus a 2-triangle ground              |
| `vending` | `instancingVending`              | 1,000 copies of one 12-triangle vending machine (2 emissive triangles each) on a 25 x 40 grid, plus a 2-triangle ground |
| `walk`    | Shinjuku                         | The `city` framing glides 400 m along x in 600 presented frames, from the camera stepped once per presented frame       |

The two benchmark scenes are not in the scene picker; the script opens them
through the stored last scene. Camera, sun time, GI method and the other
settings are `BASELINE_SETTINGS` and `BASELINE_CAMERAS` in
`src/gi/instancing-baseline.ts`. Moving-resolution reduction is off, so `walk`
renders at the same size as the others. Each device renders about 307,200
pixels (640 x 480 on the desktop, 366 x 838 on the portrait Fold5 canvas), so
the pixel count matches but the framing differs.

## Metrics

- **Stored triangles**: triangles in the uploaded mesh. **Logical triangles**: triangles a ray can hit, counting every instance.
- **Resident bytes**: summed size of the scene's four GPU buffers (the small one holding quads, lights and glass shapes, the clusters, the mesh positions and the mesh shading). **Peak bytes**: the largest simultaneous total from renderer start, a replaced scene's buffers counted until they are destroyed. Neither is physical VRAM.
- **GPU time per pass**: median of the three runs of `measurePerformance()` (`timestamp-query`). On the desktop `present` includes the wait for the display, so it is not GPU cost there.
- **BVH node visits per ray**: one ray of each type per pixel of the fixed camera, run in a separate pipeline that counts every node read, AABB misses included. It is a census of the ray types, not the rays of one rendered frame. `finiteVisibility` is 0 where the scene has no emissive mesh. `primaryClosest` is the cost of a primary BVH traversal, which a ReSTIR frame without TAA gets from the raster pass instead.
- **Frame time**: intervals between presented frames after warm-up, at least 300, nearest-rank percentiles. They are bound by the display refresh rate on the desktop, so read them as stalls rather than GPU cost.
- **Relative L2**: linear-RGB `relativeL2` of a 5 s GPU-completion-paced ReSTIR window against a Reference PT image from the same camera, 1,024 frames unless the cell names a shorter reference (a shorter one is noisier, so that value is not comparable with the 1,024-frame rows). For `walk` the camera stops at the path's end first, and GPU time per pass, the node-visit census and this difference are all read there; only the frame-time rows and the resident bytes are read during the walk.
- `unavailable: <reason>` means the metric could not be read on that device.

## Running it

Start the dev server (`pnpm run dev`), then:

```sh
node scripts/run-ts.mjs e2e-tests/measure-instancing-baseline.ts \
  --url http://localhost:5173 --out desktop.json --device Desktop
```

For a phone over adb Wi-Fi debugging, with Chrome open on it:

```sh
adb -s <serial> forward tcp:9222 localabstract:chrome_devtools_remote
adb -s <serial> reverse tcp:5173 tcp:5173
node scripts/run-ts.mjs e2e-tests/measure-instancing-baseline.ts \
  --url http://localhost:5173 --out fold5.json --device Fold5 \
  --cdp http://127.0.0.1:9222
node scripts/run-ts.mjs scripts/format-instancing-baseline.ts desktop.json fold5.json
```

`--fixtures city,trees` limits the run; `--reference-frames N` shortens the reference
for every fixture of the run. The Fold5 `city` and `walk` 1,024-frame reference
times out, so those two rows take their `referenceDifference` from two more Fold5
runs (same `--cdp` and `--device Fold5`, one `--out` file each):
`--fixtures city --reference-frames 256` and `--fixtures walk --reference-frames 512`.
Copy it into the matching record of the full run's `fold5.json`; every other cell
stays from the full run, and the formatter takes one report per device.

## Baseline

Desktop: Apple Metal 3 (Chrome, headed, 1280 x 720). Fold5: Galaxy Z Fold5,
Qualcomm Adreno 7xx (Chrome 159).

### city

| Metric                             | Desktop                                                                                                                                                                                                  | Fold5                                                                                                                                                                                                       |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Adapter                            | apple / metal-3                                                                                                                                                                                          | qualcomm / adreno-7xx                                                                                                                                                                                       |
| Render size                        | 640x480                                                                                                                                                                                                  | 366x838                                                                                                                                                                                                     |
| Stored triangles                   | 229743                                                                                                                                                                                                   | 229743                                                                                                                                                                                                      |
| Logical triangles                  | 229743                                                                                                                                                                                                   | 229743                                                                                                                                                                                                      |
| Resident bytes                     | 19.07 MiB                                                                                                                                                                                                | 19.07 MiB                                                                                                                                                                                                   |
| Peak bytes                         | 19.07 MiB                                                                                                                                                                                                | 19.07 MiB                                                                                                                                                                                                   |
| GPU time per pass (ms)             | meshRaster 0.21, gbuffer 0.06, lightingGbuffer 0.01, di 0.68, diSpatial 1.10, gi 6.78, giSpatial 0.72, shade 1.77, temporal 0.03, atrous0 0.06, atrous1 0.05, atrous2 0.05, upsample 0.97, present 10.60 | meshRaster 1.05, gbuffer 0.39, lightingGbuffer 0.07, di 0.07, diSpatial 0.07, gi 153.75, giSpatial 3.80, shade 21.56, temporal 0.07, atrous0 0.26, atrous1 0.26, atrous2 0.26, upsample 20.38, present 0.07 |
| BVH node visits per ray            | primaryClosest 181.81 (307200 rays), secondaryClosest 92.78 (305821 rays), finiteVisibility 0.00 (0 rays), environmentVisibility 62.36 (149121 rays)                                                     | primaryClosest 131.19 (306708 rays), secondaryClosest 91.77 (251488 rays), finiteVisibility 0.00 (0 rays), environmentVisibility 65.74 (117280 rays)                                                        |
| Frame time median / p95 / p99 (ms) | 12.00 / 13.40 / 14.20                                                                                                                                                                                    | 199.20 / 411.60 / 599.80                                                                                                                                                                                    |
| Frame intervals over 2x the median | 0 of 315                                                                                                                                                                                                 | 46 of 300                                                                                                                                                                                                   |
| Relative L2 against the reference  | 0.1412 (5.0 s, 403 frames, reference 1024)                                                                                                                                                               | 0.3426 (5.1 s, 24 frames, reference 256)                                                                                                                                                                    |

### trees

| Metric                             | Desktop                                                                                                                                                                                                 | Fold5                                                                                                                                                                                                      |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Adapter                            | apple / metal-3                                                                                                                                                                                         | qualcomm / adreno-7xx                                                                                                                                                                                      |
| Render size                        | 640x480                                                                                                                                                                                                 | 366x838                                                                                                                                                                                                    |
| Stored triangles                   | 1000002                                                                                                                                                                                                 | 1000002                                                                                                                                                                                                    |
| Logical triangles                  | 1000002                                                                                                                                                                                                 | 1000002                                                                                                                                                                                                    |
| Resident bytes                     | 79.86 MiB                                                                                                                                                                                               | 79.86 MiB                                                                                                                                                                                                  |
| Peak bytes                         | 79.86 MiB                                                                                                                                                                                               | 79.86 MiB                                                                                                                                                                                                  |
| GPU time per pass (ms)             | meshRaster 0.57, gbuffer 0.06, lightingGbuffer 0.01, di 0.02, diSpatial 0.52, gi 4.46, giSpatial 0.31, shade 2.01, temporal 0.03, atrous0 0.06, atrous1 0.04, atrous2 0.04, upsample 1.15, present 8.51 | meshRaster 2.82, gbuffer 0.39, lightingGbuffer 0.07, di 0.07, diSpatial 0.07, gi 78.58, giSpatial 1.44, shade 16.97, temporal 0.07, atrous0 0.20, atrous1 0.20, atrous2 0.20, upsample 16.06, present 0.07 |
| BVH node visits per ray            | primaryClosest 117.22 (307200 rays), secondaryClosest 70.26 (239737 rays), finiteVisibility 0.00 (0 rays), environmentVisibility 48.96 (170718 rays)                                                    | primaryClosest 78.44 (306708 rays), secondaryClosest 72.37 (191924 rays), finiteVisibility 0.00 (0 rays), environmentVisibility 49.88 (138681 rays)                                                        |
| Frame time median / p95 / p99 (ms) | 10.10 / 11.40 / 14.20                                                                                                                                                                                   | 117.20 / 235.90 / 342.50                                                                                                                                                                                   |
| Frame intervals over 2x the median | 0 of 323                                                                                                                                                                                                | 22 of 300                                                                                                                                                                                                  |
| Relative L2 against the reference  | 0.1802 (5.0 s, 479 frames, reference 1024)                                                                                                                                                              | 0.2539 (5.0 s, 40 frames, reference 1024)                                                                                                                                                                  |

### vending

| Metric                             | Desktop                                                                                                                                                                                                 | Fold5                                                                                                                                                                                                   |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Adapter                            | apple / metal-3                                                                                                                                                                                         | qualcomm / adreno-7xx                                                                                                                                                                                   |
| Render size                        | 640x480                                                                                                                                                                                                 | 366x838                                                                                                                                                                                                 |
| Stored triangles                   | 12002                                                                                                                                                                                                   | 12002                                                                                                                                                                                                   |
| Logical triangles                  | 12002                                                                                                                                                                                                   | 12002                                                                                                                                                                                                   |
| Resident bytes                     | 1.19 MiB                                                                                                                                                                                                | 1.19 MiB                                                                                                                                                                                                |
| Peak bytes                         | 1.19 MiB                                                                                                                                                                                                | 1.19 MiB                                                                                                                                                                                                |
| GPU time per pass (ms)             | meshRaster 0.08, gbuffer 0.14, lightingGbuffer 0.03, di 0.96, diSpatial 0.17, gi 1.39, giSpatial 0.52, shade 0.99, temporal 0.07, atrous0 0.16, atrous1 0.11, atrous2 0.11, upsample 0.53, present 4.35 | meshRaster 0.13, gbuffer 0.33, lightingGbuffer 0.07, di 0.46, diSpatial 0.33, gi 3.74, giSpatial 0.66, shade 2.62, temporal 0.07, atrous0 0.20, atrous1 0.20, atrous2 0.20, upsample 1.77, present 0.07 |
| BVH node visits per ray            | primaryClosest 21.70 (307200 rays), secondaryClosest 28.33 (222878 rays), finiteVisibility 55.02 (222873 rays), environmentVisibility 28.03 (221414 rays)                                               | primaryClosest 15.96 (306708 rays), secondaryClosest 25.30 (183815 rays), finiteVisibility 54.19 (183812 rays), environmentVisibility 24.90 (183104 rays)                                               |
| Frame time median / p95 / p99 (ms) | 8.30 / 10.10 / 11.00                                                                                                                                                                                    | 16.70 / 27.40 / 37.00                                                                                                                                                                                   |
| Frame intervals over 2x the median | 1 of 303                                                                                                                                                                                                | 6 of 303                                                                                                                                                                                                |
| Relative L2 against the reference  | 0.0247 (5.0 s, 2047 frames, reference 1024)                                                                                                                                                             | 0.0210 (5.0 s, 237 frames, reference 1024)                                                                                                                                                              |

### walk

| Metric                             | Desktop                                                                                                                                                                                                 | Fold5                                                                                                                                                                                                       |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Adapter                            | apple / metal-3                                                                                                                                                                                         | qualcomm / adreno-7xx                                                                                                                                                                                       |
| Render size                        | 640x480                                                                                                                                                                                                 | 366x838                                                                                                                                                                                                     |
| Stored triangles                   | 229743                                                                                                                                                                                                  | 229743                                                                                                                                                                                                      |
| Logical triangles                  | 229743                                                                                                                                                                                                  | 229743                                                                                                                                                                                                      |
| Resident bytes                     | 19.07 MiB                                                                                                                                                                                               | 19.07 MiB                                                                                                                                                                                                   |
| Peak bytes                         | 19.07 MiB                                                                                                                                                                                               | 19.07 MiB                                                                                                                                                                                                   |
| GPU time per pass (ms)             | meshRaster 0.22, gbuffer 0.05, lightingGbuffer 0.01, di 0.02, diSpatial 1.17, gi 4.68, giSpatial 0.65, shade 1.51, temporal 0.03, atrous0 0.06, atrous1 0.05, atrous2 0.04, upsample 0.94, present 8.15 | meshRaster 1.11, gbuffer 0.33, lightingGbuffer 0.07, di 0.07, diSpatial 0.07, gi 101.38, giSpatial 3.28, shade 19.92, temporal 0.07, atrous0 0.26, atrous1 0.26, atrous2 0.26, upsample 12.58, present 0.07 |
| BVH node visits per ray            | primaryClosest 209.49 (307200 rays), secondaryClosest 71.23 (296643 rays), finiteVisibility 0.00 (0 rays), environmentVisibility 53.22 (143849 rays)                                                    | primaryClosest 133.69 (306708 rays), secondaryClosest 71.63 (234698 rays), finiteVisibility 0.00 (0 rays), environmentVisibility 56.33 (97420 rays)                                                         |
| Frame time median / p95 / p99 (ms) | 11.70 / 12.80 / 14.90                                                                                                                                                                                   | 164.40 / 417.60 / 601.10                                                                                                                                                                                    |
| Frame intervals over 2x the median | 0 of 601                                                                                                                                                                                                | 107 of 599                                                                                                                                                                                                  |
| Relative L2 against the reference  | 0.1040 (5.0 s, 500 frames, reference 1024)                                                                                                                                                              | 0.1995 (5.0 s, 34 frames, reference 512)                                                                                                                                                                    |

On the Fold5 the 1,024-frame reference did not finish inside the renderer's
reference-capture timeout (5 minutes) for `city` and `walk`. A reference frame
costs more than the ReSTIR frame times above: `city` did not finish 512 either.
Those two rows use a shorter reference (the frame count is in the cell), so
their image difference is measured against a noisier reference than the other
rows and is not directly comparable with them.

## A two-level world with one identity instance (#640)

The flat path after the two-level traversal (#640), against `main` before it, on the same desktop (Apple Metal 3, Chrome, headed, 1,280 x 720), alternating the two checkouts. `main` ran three times and the branch twice; the BVH node visits are identical in every run.

| Fixture | Pass              | `main`           | #640 branch |
| ------- | ----------------- | ---------------- | ----------- |
| `city`  | `gi` (ms)         | 7.27, 7.28, 7.47 | 7.12, 7.12  |
| `city`  | `shade` (ms)      | 2.04, 2.04, 2.05 | 1.82, 1.82  |
| `city`  | `meshRaster` (ms) | 0.20, 0.20, 0.20 | 0.23, 0.23  |
| `walk`  | `gi` (ms)         | 4.98, 4.98, 4.99 | 4.84, 4.82  |
| `walk`  | `shade` (ms)      | 1.71, 1.71, 1.71 | 1.56, 1.56  |
| `walk`  | `meshRaster` (ms) | 0.22, 0.22, 0.22 | 0.24, 0.24  |

On the Fold5 (Adreno), with `main` and the branch both on the Shinjuku model of #657 (identical BVH node visits: `city` 79.85 / 75.41, `walk` 58.87 / 55.11), `gi` in ms, each pair run back to back:

| Pair (order)     | `city` `main` | `city` branch | `walk` `main` | `walk` branch |
| ---------------- | ------------- | ------------- | ------------- | ------------- |
| 1 (`main` first) | 73.1          | 84.8          | 41.6          | 52.2          |
| 2 (`main` first) | 101.3         | 105.1         | 55.3          | 57.9          |
| 3 (branch first) | 116.4         | 120.1         | 65.0          | 58.1          |
| 4 (branch first) | 134.9         | 121.0         | 65.5          | 67.3          |

The phone slows as it warms up (`main` alone goes from 73 to 135 ms), so the second run of a pair looks slower whichever build it is. The branch is slower in the pairs where it ran second and not in the others; no regression shows beyond that drift, which is about 10% within a pair.
