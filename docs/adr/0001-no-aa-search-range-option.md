# ADR 0001: No selectable anti-aliasing search range

- Status: accepted
- Date: 2026-12-08

## Context

The display anti-aliasing filters (FXAA and SMAA, `docs/architecture.md#display-anti-aliasing`) estimate edge coverage by walking along an edge for a fixed number of steps. A request asked for "2x / 4x" variants of both filters.

"2x / 4x" is ambiguous. Spatial supersampling (rendering more pixels per output pixel) and temporal methods (sub-pixel jitter with history) were considered and rejected for this change: primary rays are deliberately unjittered because jitter flips edge pixels between surfaces and invalidates the denoiser's history (`src/gi/shaders/gbuffer.wgsl`), and the temporal route is tracked separately as TAA (#526). What the owner meant was a wider kernel: a multiplier on the filters' edge-search distance.

That option was built (#532, search range `1x` / `2x` / `4x`): FXAA 7 / 14 / 28 steps, SMAA 16 / 32 / 64 orthogonal steps and 8 / 16 / 16 diagonal steps (the diagonal area lookup covers distances up to 20).

## Measurement

Headed browser, each filter at 1x twice (the pair is the noise baseline, since accumulation keeps running between shots) and at 4x; changed pixels counted with a per-channel threshold of 8. The Sponza rows count the 3D view only; the Cornell box rows count the whole screenshot, side panel included.

| Scene                       | Pixels the filter changes (Off vs 1x) | 1x vs 1x (noise) | 1x vs 4x                                      |
| --------------------------- | ------------------------------------- | ---------------- | --------------------------------------------- |
| Cornell box (default), FXAA | not measured                          | about 1,000      | about 600 more than noise                     |
| Cornell box (default), SMAA | not measured                          | about 400        | about 800 more than noise                     |
| Sponza, FXAA                | about 20,000                          | about 3,400      | between about 800 and 4,700 more than noise   |
| Sponza, SMAA                | about 40,000                          | about 4,000      | between about 1,000 and 7,100 more than noise |

In Sponza the 1x vs 4x difference is 0.1% to 0.7% of the 3D view (about 1 million pixels; a larger share of the edge pixels the filter touches). In the Cornell box it is 0.05% to 0.06% of the whole screenshot (about 1.3 million pixels). The Sponza difference is of the same size as the noise itself, so the measurement cannot tell a small effect from none. Nobody compared the images side by side. A wider search only matters for edges that run nearly horizontal or vertical past the 1x reach (about 21 px for FXAA, 32 px for SMAA).

## Decision

Do not offer a search-range option. The measured effect is small and indistinguishable from noise in the scene with the most long edges that was tried, so a control and a variant to explain are not worth it. FXAA and SMAA keep the single, previous search distance (FXAA 7 steps, SMAA 16 orthogonal / 8 diagonal), and the setting, uniform field and selector are removed (#532 reverted).

## Consequences

- One control fewer, and no filter variant to explain.
- The decision rests on a measurement that could not separate the effect from noise; a measurement with accumulation frozen would settle it. If a scene with long shallow edges proves the filters stop short, revisit with that scene as the test, and keep the SMAA diagonal cap at 16.
- Supersampling and temporal accumulation remain the routes to more sub-pixel coverage; the latter is #526.
