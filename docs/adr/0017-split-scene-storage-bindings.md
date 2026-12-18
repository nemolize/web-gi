# ADR 0017 — The scene's storage is split by role across four bindings

- Status: accepted
- Date: 2026-12-18

## Context

ADR 0010 left one binding as the model-size ceiling: the `clusters` buffer held the occluder clusters, the BVH, the triangles (64 B), the UV records (32 B) and the atlas, and 128 MiB per binding allowed about 1.13M textured or 1.55M untextured triangles. Traversal reads only the positions and the material id (40 B per triangle); the oct normals and UVs are read on a hit. BDPT temporal and gather already use 8 of the default 8 storage buffers per stage, so adding a binding without merging others would need a raised device limit.

## Decision

- Group 0 keeps four storage buffers: one holding the quads, lights and glass shapes; the clusters buffer (occluder clusters, mesh header, BVH nodes, materials, atlas); the triangle positions with the material id (40 B per triangle); the oct normals with the UVs (24 B, or 48 B textured).
- `meshSceneFitsDevice` judges each binding against the device limit on its own. The ceilings become about 3.35M untextured triangles (bound by the 40 B positions) and about 2.8M textured (bound by the 48 B shading).
- The offsets of the lights and glass shapes inside the shared buffer are a header record at its start, not uniforms. With the offsets as extra uniform fields, a Metal run of the BDPT spatial pass did not finish, while the same code with the offsets as constants did. This was seen in repeated runs of one spec; the cause is not identified.
- A light's quad index is stored as a float (exact below 2^24, like the other integers in these buffers), so one `vec4f` array can hold all three record types.

## Rejected

- **Requesting a higher adapter limit or a fifth binding.** It would need a raised `maxStorageBuffersPerShaderStage`; the default of 8 is all BDPT temporal and gather leave.
- **16-bit quantisation.** It halves the bytes but costs traversal time on the desktop and needs a shared grid and per-tile UV ranges; it stays a later step if the ceiling is not enough.

## Known limits

- The textured ceiling is about 2.5x the old one, not the 2.96x first estimated: FP32 normals and UVs need 48 B per triangle.
- Measured on a Galaxy Z Fold5 (Adreno 740): the whole-frame GPU time of the 1M-triangle street-trees fixture is within the run-to-run spread of `main`, and a 2.0M untextured and a 1.3M textured model load and render. Shinjuku (230,000 triangles) is 256 ms against 265 ms before the split. Near the new ceiling, 3.2M untextured and 2.7M textured triangles (street-trees geometry repeated) load and render with no GPU error, at about 360 and 410 ms of GPU time per frame and a peak of about 211 MB and 311 MB of scene buffers.
