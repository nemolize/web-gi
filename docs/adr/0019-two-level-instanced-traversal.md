# ADR 0019 — Instanced meshes: a stackless top level, per-prototype headers, and shaders specialised per scene type

- Status: accepted
- Date: 2026-12-19

## Context

#639 introduced `MeshWorld` (prototypes placed by instances) but every shader still read one mesh. #640 traces and draws instances without copying prototype triangles, so a prop repeated N times costs one BVH and one triangle list.

## Decision

- **Layout.** The `clusters` record at `uni.clusterCount` becomes a world header for an instanced scene: first instance record, instance count, first top-level node, node count. Each prototype keeps its own mesh header (BVH, materials, atlas), extended with its first triangle in the shared positions and its first row in the shared shading. An instance is two records holding the rotation rows, translation, scale, its prototype's header and its first surface id.
- **Top level.** Preorder nodes with a skip index (`mesh-instances.ts`), so the top-level walk needs no stack beside the prototype walk's `MESH_STACK_DEPTH = 32`.
- **Ray transform.** `ro' = R^T (ro - T) / s`, `rd' = R^T rd / s`, no normalisation, so `t` is the world distance and the origin offset is computed once from the world origin. Normals map back with `R`. Positive uniform scale only, which `makeMeshWorld` already enforces.
- **Surface ids.** `MESH_ID_BASE + first surface id + prototype-local triangle`, the id `worldSurfaceId` computes. The raster pass writes `rg32uint`: the shared triangle index and the instance, plus one (0 for none or a flat scene); one draw per prototype with the instance ids as an instance-rate vertex attribute.
- **Emissive prototypes are refused** by `makeMeshWorld` unless the world is the one identity instance the flat path draws. Per-instance emitter indices are #641.
- **Specialisation.** `composeScene(..., instanced)` emits a `MESH_INSTANCED` constant that the shaders read, and the renderer builds a second pipeline set (and BDPT layout) the first time an instanced scene is installed.

## Rejected

- **One shader that tests an instanced flag in the uniforms at run time.** The flat scenes then compile the instanced loop too. Measured on the desktop (Apple, Metal) `city` and `walk` fixtures, the `gi` pass cost 6-8% more than on `main` with the same node visits; folding the test to `false` gave it back.
- **Instance records sorted by prototype.** The raster draws need contiguous instance runs, but sorting would renumber the world's instance ids; a vertex buffer of ids keeps them.

## Known limits

- On the same desktop run the flat scene's `meshRaster` pass reads 0.23 ms against 0.20 ms on `main` (`rg32uint` instead of `r32uint`, plus an instance-rate fetch); a single-channel target recovered 0.01 ms of it. Every other pass is at or below `main`.
- The shading row of a prototype is stored as a float, so the total shading rows of all prototypes must stay below 2^24 (`meshSceneFitsDevice` checks it).
- Not measured on the Fold5 (Adreno).
