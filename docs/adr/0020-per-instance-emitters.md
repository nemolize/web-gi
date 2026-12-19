# ADR 0020 - Emitters of a shared prototype are expanded per instance into world-space quads

- Status: accepted
- Date: 2026-12-19

## Context

ADR 0019 refused emissive prototypes in an instanced world, because an emitter
triangle carried a global packed surface index in its material slot, which a
prototype shared by several instances cannot hold (#641).

## Decision

- **Expansion.** Every instance writes its prototype's emitters into the
  existing `Quad` / `Light` ABI in world space, after the analytic quads, in
  instance order and then the prototype's emitter order (`collectMeshEmitters`).
  Under a positive uniform scale `s` and rotation `R`: area `s^2 A`, edges
  `s R u` and `s R v`, normal `R n`, radiance unchanged. A light's selection
  probability is recomputed from the placed power, so the area PDF
  `selectPdf / A'` needs no further change, and every pass that samples or
  replays lights (ReSTIR DI, path tracing, BDPT) keeps its code.
- **Index.** A prototype triangle that emits carries `-(local emitter + 1)`.
  A hit adds `emitterBase`, the packed surface index of the instance's first
  emitter, held in the last lane of the instance's second record (0 when the
  prototype has no emitters, so other scenes' bytes do not move). The flat mesh
  keeps its global index, with `emitterBase` 0. Each instance's emitters thus
  have their own `quadIndex`, and BDPT's replay, which compares `quadIndex`,
  cannot reconnect through one copy onto another.
- **Emitter normal.** The quad is already in world space, so a hit's
  geometric emitter normal is not rotated again.
- **O(1) emitter PDF.** `bdptEmitterPdfArea` no longer scans the lights. With
  `selectPdf = power / total` and `power = luminance(emission) * area * pi`,
  the area cancels: the area PDF is `luminance(emission) * pi / total`. The
  small-scene header's third lane holds `total` (`totalLightPower`).
- **Raster eye.** The raster vertex stage tested one-sidedness with the world
  camera against a prototype-space triangle, which culled instanced emitters;
  it now uses the eye in prototype space.

## Rejected

- **Reading the prototype's emitter table per instance in the shader.** It
  would need a transform of the light sample and a second light ABI; expansion
  reuses the one that exists, at the cost of one quad per instance and emitter.
- **Storing `selectPdf` in the quad's spare lane.** Equally feasible: quads
  live in the small buffer, so the same recorded digests (scenes with lights)
  move either way. The header lane was kept because it leaves the quad ABI
  unchanged; the cost is that BDPT re-derives the selection PDF from the total.

## Known limits

- Packed quads and lights grow with instances times emitters, so a scene with
  very many emissive props pays for each copy (`meshSceneFitsDevice` counts
  them). Hierarchical light selection is a later decision.
- A change to an instance's transform or emitter set is a scene replacement
  (`installScene`), which resets accumulation and releases BDPT history.
- Not measured on the Fold5 (Adreno).
