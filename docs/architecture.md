# Pipeline and architecture

One frame, in **dispatch order** (`src/gi/renderer.ts`). Arrows are the order
passes are encoded in, not a data-dependency graph — every pass reads the
G-buffer, and shading reads both the DI and the GI reservoir.

The selected mode picks one of three routes. ReSTIR and the path tracer share
the denoiser; the reference renderer bypasses everything and presents directly.

```mermaid
flowchart TD
    G["G-buffer"] --> DI["DI candidates<br/>+ temporal reuse"]
    G --> PT["1 spp path tracing"]

    DI --> DIS["DI spatial reuse"]
    DIS --> GI["GI sample generation<br/>+ temporal reuse"]
    GI --> GIS["GI spatial reuse"]
    GIS --> SH["Shading"]

    SH --> TA["Temporal accumulation"]
    PT --> TA
    TA --> AT["À-trous filter ×3"]
    AT --> RS["Resolve<br/><i>render pass</i>"]
    REF["Reference path tracing"] --> RS

    subgraph reuse ["ReSTIR path"]
        DI
        DIS
        GI
        GIS
        SH
    end

    subgraph denoise ["Shared denoiser"]
        TA
        AT
    end
```

Every pass above is a compute shader under `src/gi/shaders/` with
`common.wgsl` and the scene kernel prepended, so group 0 is identical across
them and one explicit bind group layout is reused. The kernel comes from
`composeScene` (`shaders/scene-source.ts`): `scene.wgsl` plus the triangle mesh
traversal of `scene-mesh.wgsl`, which wraps the tracers and costs a flag check
on a scene without a mesh. BDPT compiles `scene.wgsl` unchanged for a scene
without a mesh (its spatial pass stalls when the source grows) and uses a second
layout with the same entries, `sceneMesh`, for a scene with one. Group 0 holds
four storage buffers, so a pass that adds four of its own stays at the default
limit of 8 (ADR 0017): the quads, lights and glass shapes in one buffer, the
occluder clusters with the mesh header, BVH nodes, materials and atlas, and for
a mesh the triangle positions with the material id, and the normals with the
UVs. Traversal reads only the positions; the normals and UVs are read on a hit.
The exception is the resolve,
which is a **render** pass (`present.wgsl`, `common.wgsl` only) with its own
group 0 — it tone-maps the filtered illumination into the swap-chain. Just before it,
one compute pass (`glare.ts`) builds the glare halos and the flare's sun position from the
linear image; the present pass adds them before the tone curve, so the capture and the
reference accumulation never see them.

## Display anti-aliasing

Primary rays are unjittered (`gbuffer.wgsl` explains why), so edges would
stair-step. The **Anti-aliasing** setting (`antiAliasing`: `off`, `fxaa`,
`smaa`) filters the finished image instead, in `antialias.ts`. With a filter on,
the resolve draws into a texture in the swap-chain format rather than the
canvas, and FXAA (one pass) or SMAA 1x (edges, blend weights, blend: three
passes) writes the canvas from it. Reference PT and ReSTIR BDPT bypass it,
because their jittered averages already anti-alias.

The filters run after glare and the resolution cross-fade, only in the present
step, so the linear capture and diagnostics never see them, and changing the
setting does not reset accumulation. While the render is reduced for camera
motion the textures keep their full allocation, and every fetch is clamped to
the frame's active rectangle. SMAA's two lookup tables are decoded on first use;
until they are ready FXAA stands in.

The filters' edge-search distances are fixed;
[ADR 0001](adr/0001-no-aa-search-range-option.md) records why a selectable range was dropped.

### Temporal anti-aliasing

`taa` is the one option that recovers coverage no pixel-centre ray sampled.
Lighting, ReSTIR and the denoiser keep the unjittered G-buffer, so their
history is untouched; `taa.wgsl` runs after the resolve (and the lighting
upsample) and before the meter, glare and present passes. For each pixel it
traces one primary ray with a sub-pixel Halton offset (`traceScenePrimary`, the
BVH path, also in mesh scenes), composites `illumination * albedo + emission` for
that hit, and accumulates the result in a half-float history before exposure.
Illumination comes from the render pixels on the hit's surface (the same
plane, normal and material test as the upsample), or from
`illumination-fallback.wgsl`'s path sample when none matches.

The result reaches the later passes through `FLAG_COMPOSITED`: like
`FLAG_BDPT`, it tells them the colour target already holds composited radiance.
`taa.ts` decides per frame (`taaMode`) whether history may be used: `still`
(camera unchanged, normally 32 samples at equal weight, then 1/32), `moving`
(reproject only pixels whose four neighbours lie on the same surface, carrying at most 4 samples; silhouette
pixels fall back to the centre sample) or `fresh` (no history). Fresh covers the
first frame, TAA being off on the previous frame, a change of render size, and
any accumulation reset (scene, allocation, a radiance-changing setting, a glass
scene's camera move). Exposure is not an input, because the history holds
radiance before exposure. While the render size is restored after motion, the
cross-fade shows the previous TAA result and never feeds back into history.

For pixels centred on animated water, the new sample gets at least half the
weight in both `still` and `moving` mode. The unjittered G-buffer marks these
pixels so the weight stays consistent as the jittered ray crosses the shoreline.
Elsewhere, TAA averages the lighting over about 32 still frames.

The linear capture bypasses TAA and the display filters. Tests can read TAA's
output before exposure with `__gi.captureComposited()`. Reference PT and ReSTIR
BDPT bypass TAA and the display filters.

### The medium resolve

On a daylight scene every method that renders the medium (all but ReSTIR BDPT
and Reference PT, which carries its own; [medium](medium.md), ADR 0022) also
runs this pass, whatever the anti-aliasing setting. With `taa` off the pass
only composites: no sub-pixel offset and no surface history (the shader's
`taaParams.surfaces` is 0), so the fresh `illumination * albedo + emission` is
what a non-TAA frame would show, times the camera segment's transmittance. The
light that segment scatters into the ray is added from its own float32 history,
averaged over up to `maxHistory` still frames: those samples are far noisier
than a surface's, and the half-float history would lose their small increments.
The display filters (FXAA, SMAA) still run on the result, and the linear
capture reads the pass's output (`captureComposited`'s image) instead of the
uncomposited one, since the medium exists only there. While the camera moves the
in-scatter history carries at most 4 frames, as the surface history does.

## Mesh primary visibility

In a scene with a triangle mesh, a render pass (`mesh-raster.wgsl`) draws the
mesh once, pulling vertices from the mesh positions buffer, into a triangle-index
target and a reverse-Z depth buffer. The G-buffer pass then reads that index
instead of tracing primary rays through the BVH: it intersects the ray with the
named triangle's plane, still traces the analytic shapes, and keeps the nearer
hit (`traceScenePrimaryRastered` in `scene-mesh.wgsl`). One-sided emitters are
culled in the vertex shader as `intersectMeshTriangle` culls them for primary
rays. Scenes without a mesh, Reference PT and every secondary or shadow ray are
unchanged.

## Accumulation and camera motion

At a fixed resolution, ReSTIR and the denoised path tracer preserve diffuse
irradiance history across camera motion and reject it on disocclusion. The
default **Smooth camera motion** option scales each render dimension during
motion (default half) and restores it after a settable wait (default 200 ms)
without movement. Both transitions keep
ReSTIR reservoirs: their row stride is the allocation width, and temporal reuse
reprojects into the previous frame's dimensions. Temporal illumination likewise
reprojects the previous filtered image with its original dimensions, rejecting
samples across depth or normal discontinuities. GPU target allocations retain
their full capacity; only the active rectangle and canvas backing size change.
Reference rendering stays at full resolution, and glass scenes restart
accumulation on motion because their radiance is view-dependent. See
[interaction rendering](interaction-rendering.md) for the trade-offs and measurements.

ReSTIR BDPT also uses the G-buffer water marker. While the ripples are moving,
the new radiance sample gets at least half the temporal weight, and the spatial
filter uses only its finest scale on those pixels.

With **Lighting resolution** below Full (1/2 by default), a copy pass follows
the G-buffer, every lighting and denoising pass runs at that fraction of each
dimension, and an upsample pass follows the à-trous filter. See
[interaction rendering](interaction-rendering.md#reduced-resolution-lighting).

## Scene representation

The scene is a small set of parallelograms with perpendicular edges plus
optional analytic glass spheres and boxes, and diffuse spheres.
Quad intersections invert the barycentric solve with two dot products and skip
the need for any acceleration structure. A closed room provides another
shortcut: it is the convex hull of everything in it, so a shadow ray — a segment
between two points on its interior surfaces — can never reach a wall. So the
walls are sorted last and occlusion queries stop before them.

**That shortcut is an invariant, not an optimisation detail**, and only a scene
that declares `closedWalls` gets it: adding geometry outside a closed room, or
making it concave, silently breaks shadow rays. An open scene (`windowRoom`, cut
by a window) tests every quad. Unit tests guard both, and separately the struct
packing offsets that have to agree with the WGSL layout by hand.

## Mirror material

A mesh material with the `mirror` surface type (file type `2`, GPU bit 19 of the
material record) is a colourless perfect reflector: it reflects every ray in
the mirror direction, transmits nothing and cannot emit. It reuses the glass
delta-scatter path: `materialIndex` `MIRROR_MATERIAL` (2048, exact in the
G-buffer's half-float marker) names it, so path tracing, the reference
renderer, ReSTIR PT fallback, ReSTIR GI and BDPT treat it as a specular vertex
with no new reservoir or MIS case. `FLAG_HAS_MIRROR` marks a scene that has one.
[ADR 0018](adr/0018-mirror-material.md) records the choices.

ReSTIR reservoirs hold diffuse first hits, so light that reaches a diffuse
surface through a mirror comes from an unreused cosine-sampled term in
`shade.wgsl` (`unreusedDeltaIllumination`) in both ReSTIR methods.

## Sky and sun

An escaped ray returns the sky. Daylight scenes use the physical atmosphere
(`docs/atmosphere.md`): the CPU tabulates the sky for the sun's elevation
(`skyTable` in `sky-table.ts`) and `atmosphereRadiance` in `scene.wgsl` reads
the table, mirrored by `skyRadianceFromTable` there. Other scenes use a
horizon-to-zenith gradient (`skyRadiance`, mirrored in `scene.ts`). The sun's
position comes from latitude, longitude, date and clock time (`solarAngles`);
its strength and colour from the incident irradiance attenuated once by the
atmosphere (`sunIrradianceAtGround`). The camera also sees the sun as a disc at its true
size (0.53 degrees across) and only for camera rays; the glare makes it easy to find. The sun is a delta
directional light, not an entry in the light list: one deterministic shadow ray
per diffuse vertex through every cluster (a shadow ray to infinity is not
between two interior surfaces), with no reservoir and no MIS weight, since
nothing can find it by BSDF sampling. The sun casts no caustics through glass.

Each technique adds them its own way: the path tracers inside `tracePath`,
ReSTIR GI as an unreused first-bounce term in `shade.wgsl`, and BDPT as one
unidirectional camera walk per pixel in `bdpt-resolve.wgsl`. In ReSTIR + PT
fallback, a camera-visible diffuse surface samples the atmospheric sky directly. It
chooses between cosine lobes around the surface normal and the zenith with
equal probability, then weights the visible radiance by the Lambertian
integrand divided by the mixture PDF. The GI reservoir gives escaped
first-bounce rays zero weight, so this term accounts for that light once.
Gradient skies and the other sky paths still use escaped BSDF samples.
The sky and sun lanes in `Uniforms` start at `SKY_LANES_OFFSET` from
`uniforms.ts`, and the sky table at `SKY_LUT_OFFSET`.

## Known bias

The reuse passes use the `M`-weighted combination (Bitterli et al. 2020,
Algorithm 4) with the 1/Z correction for spatial reuse, and clamp the temporal
history length. That combination is biased, and the visibility test used to
reject GI candidates is not reflected in the 1/Z normalisation.

A `compareLinear` sweep across both scenes, three camera positions, and every
combination of spatial-neighbour count and bounce depth put the residual well
under a percent of luminance, in either direction — it is not consistently dark.
Run one to see the figures for a given build rather than trusting this sentence.

ReSTIR reservoirs remain restricted to diffuse vertices. Glass shapes are
evaluated as delta paths in the shading pass and are never stored in a reservoir
for spatial or temporal reconnection.
