# ADR 0010 — A city scene is judged by the device buffer it needs

- Status: accepted; the triangle ceilings below are superseded by ADR 0017
- Date: 2026-12-16

## Context

A city scene's build used to stop above 350,000 triangles or 35 MiB. Neither
number came from a measurement or a device. Issue #620 measured what limits a
city scene, on a desktop and an Adreno 7xx phone:

- The whole scene sits in one storage binding of 32 B records: about 118 B per
  textured triangle and 86 B per untextured one. The caps used about 34 of the
  128 MiB that binding gets.
- The renderer requests no limit above the WebGPU default of 128 MiB, so every
  device is held to it: about 1.13M textured or 1.55M untextured triangles.
- The largest buffer that loaded was 110 MiB. Berlin tiled to 1.15M triangles
  (131 MiB) was refused with "needs 131 MiB ... allows 128 MiB".
- Download time binds only while the files are served raw. Load work (hash,
  decode, pack, upload) is linear in triangles and stayed under 1.5 s at 1.34M
  triangles. Files carry their BVH, so loading builds none.
- Doubling to quadrupling the triangles added 6% to 38% to the GPU frame time at
  the same view.

## Decision

- The build check of a city scene is `assertCityMeshFitsDevice`
  (`scripts/city-mesh-budget.ts`): the model's buffer need against 128 MiB, the
  one limit every device shares. The 350,000-triangle and 35 MiB limits are gone,
  and so is the byte assertion on published manifests.
- The 128 MiB is the renderer's request, not a hardware boundary: the adapters
  measured allow from 128 MiB up to 4 GiB. Raising the request is a separate
  change.

## Rejected

- **Keeping 350,000 triangles / 35 MiB.** Nothing breaks at that size, but it
  decides what a scene may look like without being a boundary, and Berlin had
  0.4 MiB of room under it.

## Known limits

- A model between 111 and 128 MiB was not loaded on a device. The loaded and
  refused sizes are 110 and 131 MiB; the 128 MiB limit is what the device
  reports, so such a model is expected to load but is untested.
- The published files are served raw, so the 35 MiB cap no longer bounds download
  size: a file at the ceiling is about 128 MiB. Serving them with
  `Content-Encoding: br` (7.1 of 36.2 MB for Berlin) is a separate change, and how
  long a download may take is the owner's call.
- Chicago's trees (parks only) and Shibuya's LOD2 thinning were chosen to fit the
  removed cap. Both scenes were rebuilt without them in #630.
- The R2 public URL was not tested with `Content-Encoding: br`. #620 showed that
  a brotli-served file passes the unchanged loader (hash and byte count match).
- The phone renders today's scenes at 3 to 6 frames per second, mostly the GI
  and upsample passes; a larger model costs more. The check does not guard
  frame time.
