# ADR 0022 - ReSTIR GI, ReSTIR + PT fallback and Denoised PT carry the medium by splitting it where they already split their light

- Status: accepted
- Date: 2026-12-21

## Context

[ADR 0021](0021-reference-medium.md) gave Reference PT the haze and fog of a
daylight scene and left the other methods without them (#624, part of #618).
Those methods do not trace one path per pixel: they light a G-buffer surface
(ReSTIR reservoirs for the first bounce, or one path for Denoised PT), filter
that light as albedo-free illumination, and multiply the albedo back at
presentation. Illumination is independent of the eye, so its history survives a
camera move; the light a camera ray scatters on its way to the surface is not.

## Decision

- **Scope.** Every method but ReSTIR BDPT, on a daylight scene
  (`sky.atmosphere`). `mediumScale.z` is the switch, written by `writeMedium`
  from `rendersMedium(settings)`. A scene that is not a daylight scene, and
  ReSTIR BDPT, run the code they ran before: every addition below is behind that
  switch, and the BDPT shaders are composed without the medium.
- **One path function.** `medium-path.wgsl` holds ADR 0021's `mediumPathRadiance`
  with its bounce budget as a parameter, now shared by every method. The surface
  entry points of `scene.wgsl` (`pathRadiance`, `cameraPathRadiance`) call it
  when the switch is on, through a hook `composeScene` inserts only for the
  modules that ask for the medium (`createTracedModule`). `tracePath` stays the
  vacuum loop BDPT's `skySunRadiance` still uses. This keeps ADR 0021's second
  copy of the surface logic: ADR 0021 left the choice between folding it into
  `tracePath` and keeping it to #624. An `override` would not have removed the
  copy, because the two loops differ in structure (a hero channel and ratio per
  path, medium vertices with their own light sampling); sharing the surface step
  means restructuring both, which no measurement here asks for. The copy ends
  when `tracePath` is rewritten to carry medium vertices, or when BDPT gains the
  medium.
- **The camera segment is split from the surface.** A pixel is
  `transmittance * (illumination * albedo + emission) + inscatter`. The
  transmittance is analytic (`mediumTransmittance`, for an escaping ray the
  fog's alone), the surface term is what the method already estimates, and the
  in-scatter is one delta-tracked sample per pixel and frame that continues
  from its first scatter event as a medium path (`mediumCameraSegment`). Both
  the pass branch and the scatter branch of Reference PT's estimator are in
  that sum, so it has the same expectation. It cannot be folded into the
  demodulated illumination: that is filtered and reprojected as if independent
  of the eye, and a sky pixel has no albedo to divide by.
- **TAA's pass composites it.** `taa.wgsl` already traces each pixel's primary
  ray and composites `illumination * albedo + emission`, so it also takes the
  segment. On a daylight scene it runs whatever the anti-aliasing setting; with
  `taa` off it runs in a mode without the sub-pixel offset and without surface
  history (`taaParams.surfaces` is 0), so FXAA and SMAA still apply to the
  result and the surface light is what it was. The in-scatter has its own float32
  history, averaged over up to `maxHistory` still frames. With a still camera
  one 8 x 8 tile in four takes a new sample per frame (a pixel with no history
  always does), so whole workgroups skip the path; each tile refreshes every
  fourth frame and the others keep their history. The half-float surface
  history could not carry it: its samples are too noisy, and its 1/32 weight
  stops averaging at 32 samples. A linear capture reads the pass's output, since
  the medium exists nowhere else.
- **ReSTIR's first segment.** `directContribution` and `giContribution` multiply
  by the analytic transmittance of their segment, so the target functions see
  it, the sun by the fog's transmittance and the first-bounce sky by the fog an
  escaping ray crosses. The path from a GI sample point on is the medium path.
  What the reservoirs leave out is the light that reached the surface after a
  scatter event on its first segment; `shade.wgsl` adds it with one
  cosine-sampled direction (`mediumInscatterIllumination`), the way it already
  adds the first-bounce sky the reservoir weights zero. That makes the first
  segment's pass branch (reservoirs, glass path, sky) and scatter branch one
  estimator.
- **Denoised PT** needs nothing more: its path from the visible surface is
  `mediumPathRadiance`.
- **Settings.** The panel's fog (`fogEnabled`, a visibility, a layer height, a
  scattering limit) is shown for every daylight scene in every method. It starts
  off with nonzero values and returns to them whenever the scene changes
  (`sceneChangePatch`, so also on a failed load's revert and on a link or a
  restored scene), and the comparison matrix resets it when it changes the
  scene. Fog on while ReSTIR BDPT is the method makes the method ReSTIR + PT
  fallback (`withFogMethod`, run by the renderer's `setSettings` and by the
  hook's `updateSettings`), and the panel says why.
- **The reference key** holds the sun's azimuth and elevation and the fog
  settings, so a reference saved under another sun or fog is refused instead of
  compared.

## Rejected

- **Forcing TAA on every daylight scene.** Simple, since the pass exists, but it
  replaces the user's FXAA or SMAA by a jittered history on nearly every scene.
- **The camera segment in the G-buffer's albedo and emission.** They would need
  the in-scatter written before the denoiser, which filters it as surface light.
- **Single scattering by ray marching, or a screen-space froxel fog.** They
  cannot reach the multiple scattering ADR 0021's furnace room needs, and would
  be a second model to keep equal to Reference PT's.
- **The half-float history for the in-scatter.** Measured on `outdoor`,
  visibility 300 m: two ReSTIR GI images of 300 and 600 frames differed by a
  relative L2 of 0.196 against 0.0105 with the float32 history.
- **Several in-scatter samples per pixel and frame.** Costs the same times the
  count and does not add what the history adds when the camera is still.

## Measured effect

### Against Reference PT

`e2e-tests/restir-medium.spec.js` saves a Reference PT image of 600 frames and
compares each method's image from a 4 s window against it with `compareLinear`:
the same camera, sun, medium, resolution (`resolutionScale` 0.4) and bounce
count (3), on scenes without live water. Median of the runs, on one Apple GPU
under Chromium with Metal.

| Case                               | Method               | Frames (method / reference) | Luminance ratio | Relative L2 |
| ---------------------------------- | -------------------- | --------------------------: | --------------: | ----------: |
| `outdoor`, haze only               | ReSTIR GI            |                  1827 / 600 |           0.998 |       0.004 |
|                                    | ReSTIR + PT fallback |                  1842 / 600 |           1.000 |       0.006 |
|                                    | Denoised PT          |                  1988 / 600 |           0.999 |       0.004 |
| `outdoor`, fog 300 m, layer 100 m  | ReSTIR GI            |                   412 / 600 |           0.999 |       0.028 |
|                                    | ReSTIR + PT fallback |                   416 / 600 |           0.996 |       0.027 |
|                                    | Denoised PT          |                   446 / 600 |           0.996 |       0.026 |
| `windowRoom`, fog 40 m, layer 30 m | ReSTIR GI            |                   119 / 600 |           0.997 |       0.088 |
|                                    | ReSTIR + PT fallback |                   120 / 600 |           0.997 |       0.088 |
|                                    | Denoised PT          |                   136 / 600 |           0.997 |       0.080 |

The fog runs use a scattering limit of 64 in both methods. A dense fog's
relative L2 is mostly the noise of the two images, so the convergence below
separates it from a bias: the `outdoor` fog case against a 4000-frame Reference
PT image, at the accumulated frame count in the first column (the methods'
in-scatter history and the denoiser's both stop growing at 512).

| Frames | Reference PT   | ReSTIR GI      | Denoised PT    |
| -----: | -------------- | -------------- | -------------- |
|     64 | not measured   | 0.989 / 0.0885 | 0.987 / 0.0886 |
|    256 | 1.001 / 0.0274 | 0.997 / 0.0244 | 0.997 / 0.0243 |
|    512 | 1.001 / 0.0128 | 0.998 / 0.0136 | 0.998 / 0.0134 |

(Luminance ratio / relative L2.) At 512 frames the methods are at Reference
PT's own noise level; the remaining difference is a luminance ratio 0.2 to 0.3 %
below 1. It is not explained: candidates are the clamp of an in-scatter sample
to the half-float range, `MAX_ILLUMINATION` on a surface's light, and the
denoiser. ReSTIR GI and Denoised PT come out within 0.001 of each other.

### Frame time

GPU time per frame from `window.__gi.measurePerformance()` at 960 x 720, median
of three runs, in ms. The three revisions ran one after the other, three rounds
each, and the table gives the median of the rounds: the same scene differed by
up to a factor of two between two separate sessions on this machine (`windowRoom`
most), so only a comparison inside one table row's rounds means anything.
"Before atmosphere" is the revision before the physical sky (#622); "#623" is
the revision this one builds on.

| Scene, method (fog off)    | Before atmosphere | #623 (Reference PT haze) | This change |
| -------------------------- | ----------------: | -----------------------: | ----------: |
| `outdoor`, ReSTIR GI       |              2.16 |                     2.22 |        3.55 |
| `outdoor`, Denoised PT     |              1.72 |                     1.83 |        3.10 |
| `outdoor`, Reference PT    |              1.60 |                     2.25 |        2.40 |
| `windowRoom`, ReSTIR GI    |              6.03 |                    14.18 |       10.61 |
| `windowRoom`, Denoised PT  |              3.85 |                    14.28 |       14.29 |
| `windowRoom`, Reference PT |             14.00 |                    18.82 |       19.18 |
| `classic`, ReSTIR GI       |              4.02 |                     4.18 |        4.56 |
| `classic`, Denoised PT     |              2.97 |                     3.15 |        3.21 |

The haze costs `outdoor` 1.1 to 1.3 ms, which is the TAA pass: it now runs on
every daylight scene whatever the anti-aliasing setting (`taa` pass: 1.12 ms in
ReSTIR GI, 1.23 in Denoised PT). `classic` is not a daylight scene; its ReSTIR
GI row moved by 0.4 ms and its Denoised PT row by 0.06 ms from #623, a cause
not isolated, and its Reference PT row varied from 5.4 to 9.6 ms between runs of
one revision. The jump of `windowRoom` between "before atmosphere" and #623
belongs to the physical sky ([atmosphere](../atmosphere.md)), not to this
change.

Fog on, in the same session as fog off (one row of the matrix, visibility 100 m,
layer height 30 m, scattering limit 8 as the panel starts it), ms:

| Scene, method              | Fog off | Fog on | Of which TAA pass |
| -------------------------- | ------: | -----: | ----------------: |
| `outdoor`, ReSTIR GI       |    3.59 |  18.37 |             15.64 |
| `outdoor`, Denoised PT     |    3.06 |  17.48 |             15.64 |
| `outdoor`, Reference PT    |    2.24 |  20.20 |                 - |
| `windowRoom`, ReSTIR GI    |   10.58 |  54.88 |             34.86 |
| `windowRoom`, Denoised PT  |    6.66 |  44.94 |             34.85 |
| `windowRoom`, Reference PT |   19.19 |  76.13 |                 - |

The in-scatter sample is the cost, and it is Reference PT's: a fog frame of
ReSTIR GI or Denoised PT takes 0.6 to 0.9 times Reference PT's. ReSTIR GI's
`shade` pass, which adds the first-segment in-scatter sample, takes 1.16 ms
instead of 0.31 on `outdoor` and 14.9 instead of 5.7 on `windowRoom`. These are
a desktop GPU's figures. At the same settings Reference PT took 307 ms on the
Fold5 of ADR 0021; the other methods were not measured on a phone.

### Setup cost

Not in the frame times: the median, after the first, of seven reloads of the
development server to the first accumulated frame, and of five switches from the
Cornell box to `outdoor` to the second frame after it. Two runs of each of #623
and this change, ms:

|                              |     #623 | This change |
| ---------------------------- | -------: | ----------: |
| Page load to the first frame | 364, 365 |    432, 453 |
| Cornell box to `outdoor`     | 335, 319 |    407, 385 |

About 70 ms more on each. Not isolated; candidates are the shader modules, which
carry the medium's code whether or not the scene uses it, and the TAA pipeline
and its float32 history, which the first daylight scene builds. The history is
32 bytes per pixel of the render allocation.

## Known limits

- The scatter branch of a surface's first segment is one sample per pixel and
  frame, not reused by the reservoirs or between pixels; the temporal and
  a-trous passes filter it with the rest of the illumination.
- While the camera moves, the in-scatter of a surface pixel carries at most four
  frames and that of a sky pixel none, so a dense fog is noisy until the camera
  stops. A scene with live water resets TAA's
  history every frame, so there it stays noisy.
- Every in-scatter sample is clamped to the half-float range the TAA output
  keeps, and a surface's light to `MAX_ILLUMINATION`, as before.
- The medium history costs 32 bytes per pixel of the render allocation, whether
  or not the scene is a daylight scene.
- With the denoiser's toggles for direct and indirect light changed, the
  fallback illumination the TAA pass uses for a pixel with no matching lighting
  neighbour returns the whole path rather than the enabled terms, while the
  medium is on.
- With `taa` off, a pixel whose traced hit matches no lighting texel (a mesh
  silhouette) takes a fresh one-sample path every frame, since the pass keeps no
  surface history then; it may flicker. Not measured.
- The tile rule trades convergence for frame time: on `outdoor` (visibility
  300 m, limit 8, 960 x 720) the frame went from 18.4 ms (visibility 100 m, before
  the rule) to 8.4 ms, the TAA pass from 15.6 to 4.4 ms, while a still image
  collects a quarter of the in-scatter samples per frame. In the 4 s window of
  `restir-medium.spec.js` the dense-fog relative L2 went from 0.027 to 0.047 and
  the luminance ratio stayed at 0.998. The two figures are from different fog
  settings and are not a like-for-like pair.
- `shade`'s first-segment in-scatter takes the same tile rule, at four times the
  weight on the tile whose turn it is, so its mean is unchanged and only its
  variance grows. Same settings (`outdoor`, ReSTIR GI, 960 x 720, visibility
  300 m, limit 8), desktop GPU: `shade` 1.69 to 0.66 ms, the frame 8.19 to
  7.13 ms; `restir-medium.spec.js` passes, the dense-fog relative L2 of ReSTIR
  GI 0.047 before and after. Not measured on a phone.
