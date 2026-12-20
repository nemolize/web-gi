# ADR 0021 - Reference PT carries haze and fog through one delta-tracked medium

- Status: accepted
- Date: 2026-12-19

## Context

`medium.ts` (ADR-less, [medium](../medium.md)) describes the air and an optional
fog layer, and the sky and the sun come from the atmosphere
([atmosphere](../atmosphere.md)). Reference PT, the ground truth the other
methods are compared with, had no participating medium: distant geometry kept
its colour, and a scene could not declare fog (#623, part of #618).

## Decision

- **Scope.** Reference PT only, and only for a daylight scene (`sky.atmosphere`
  set). `mediumScale.z` in the uniforms switches it on; the other methods never
  read the lanes, and a scene without the switch runs the plain path tracer, so
  it renders as before. `scene-water.wgsl` was split into the reflection lobe,
  the radiance of the reflected ray and the old wrapper, so the medium can
  trace that ray itself; the other methods call the wrapper unchanged.
- **Where.** `Scene.fog` (extinction per metre at the reference height, scale
  height in metres). Air and aerosol are `medium.ts`'s constants, repeated in
  `reference-medium.wgsl` and checked against it by a unit test.
- **Transport.** Delta tracking against a per-segment majorant: the extinction
  at the segment's lowest point, an upper bound because density only falls with
  height. A scatter event continues the path, so multiple scattering is not a
  separate term; absorption ends it. Each path picks one colour channel as its
  hero, which decides every event, and the other channels are weighted by
  spectral MIS (Wilkie et al. 2014; PBRT 4). Counting events with the channels'
  mean probabilities instead was unbiased but noisy for Rayleigh air: a first
  run read a 100 km target's contrast 5 % (green) and 10 % (blue) off.
- **What lies on a segment.** A segment that ends on a surface carries air,
  aerosol and fog. A segment that escapes carries fog alone, because the sky
  table already holds the whole atmosphere along such a ray. An escaping ray
  that climbs is cut where the fog it has left is under `1e-4` of optical depth.
- **Light.** At a medium vertex the light is sampled and the phase function is
  sampled, and the two are combined by the power heuristic: sampling only the
  light has unbounded variance near an emitter, which the first furnace run
  showed as fireflies of ten times the wall radiance. A surface vertex samples
  the light as before, through the medium's transmittance, which is analytic
  along the segment. The sun is attenuated by fog alone: its air and aerosol
  are in `sunIrradiance`, which `atmosphere.md` defines at the reference height.
- **Limits that are biases.** A path ends after `MEDIUM_MAX_EVENTS` (2048)
  scatter events, or the panel's lower limit (default 8, a fast preview); a segment ends after `MEDIUM_MAX_STEPS` (1024) tentative
  collisions as if clear; an escaping ray's
  fog beyond the `1e-4` cut is dropped.

  The scatter limit darkens a dense fog because the tail of long chains is
  heavy (a path can wander in a conservative layer with no ground below it).
  Mean brightness on `outdoor` (scale height 30 m, visibility 300 / 100 / 30 m)
  at limits 128, 512 and 2048: 0.615 / 0.740 / 0.833, 0.658 / 0.792 / 0.894 and
  0.670 / 0.808 / 0.911, so 128 is 8 to 9 % and 512 about 2 % below 2048, at
  every density. Frame time at 960 x 720 and visibility 100 m is 67, 183 and
  469 ms (2 ms with no fog). A fog a scene declares uses 2048; the panel
  defaults to 8 and exposes the limit (see the closure figures). A second reading of the
  numbers (not verified): the deficit shrinks as a power of the cap (about `N^-0.9` from three
  points), 2048 is provisional, not converged, and a white furnace test without
  a ground would show whether the tail is a random walk in the unbounded layer.
  A path that reaches the limit (a local lamp's light gets no closure) adds, besides the light at its last vertex, an
  approximate remainder when its heading ray leaves the scene without a hit: the
  sky radiance in that direction plus the sun's irradiance, fog-attenuated, times
  `sin(elevation) / pi` (the radiance a deep conservative layer returns: all it
  receives), if the sun is not blocked there. Whether a ground that cannot
  run out removes the heavy tail itself was not measured. A white furnace makes the sky term exact; both are deliberate
  biases that vanish as the limit grows, since fewer paths reach it. Brightness
  as a fraction of the limit-2048 value on `outdoor` at visibility 300 / 100 /
  30 m: limit 8 gives 0.86 / 0.86 / 0.65 (0.80 / 0.78 / 0.56 with the sky term
  alone, 0.47 / 0.43 without any closure at 100 m), limit 32 gives 0.89 / 0.88 /
  0.88 and limit 128 about 0.96. At limit 2048 the closure adds about 2 %. It
  narrows the gap but does not close it: the dense fog's multiple scattering is
  not a one-line equilibrium. Cheaper ways to end the chains (an approximate residual with Russian
  roulette, a radiative-transfer table) were not tried.

## Rejected

- **Ray marching with single scattering.** It cannot reach the multiple
  scattering the issue asks for, and fog's strongly forward phase function
  makes the single scattering a small part of the light (the furnace room's
  first-order radiance at the centre pixel is about a ninth of the wall's).
- **A medium inside `tracePath`.** Every other method compiles that function;
  a separate path keeps their code, their compile time and their output as
  they were, at the cost of a second copy of its surface logic. #624 puts the
  medium in the other methods, and then either folds this path into `tracePath`
  (behind an `override` so a pipeline without the medium compiles it out) or
  keeps the copy; that decision is #624's, and the copy must not outlive it.
- **Applying the medium to the other methods here.** #624.

## Measured effect

960 x 720, the median of three runs of `window.__gi.measurePerformance()` on
one Apple GPU under Chromium with Metal, in ms (`outdoor` varies run to run,
0.9 to 4.4, so its first two rows do not differ):

| Scene, Reference PT | no medium | haze only | fog on |
| ------------------- | --------: | --------: | -----: |
| `outdoor`           |      1.88 |      2.43 |   60.2 |
| `windowRoom`        |      17.0 |      20.9 |      - |

The fog was extinction 0.02 per metre with a 50 m scale height, over a scene
that spans about 90 m: every pixel scatters several times, and each scatter
casts a sun and a light shadow ray.

## Measured on phones

`outdoor`, Reference PT, visibility 100 m, scale height 30 m, GPU time per frame (median of three runs), Chrome over adb:

| Device (GPU, render size)                                   |  No fog | Limit 128   |     Limit 32 |      Limit 8 | Limit 512    |
| ----------------------------------------------------------- | ------: | ----------- | -----------: | -----------: | ------------ |
| Fold5, SC-55D (Adreno 7xx, 660 x 1513)                      | 27.7 ms | 1712 ms     |       666 ms |       307 ms | device lost  |
| Fold7, SM-F966Q (Adreno 8xx, 691 x 1445; Mises, Chrome 141) | 14.0 ms | device lost | not measured | not measured | not measured |

On the Fold5, fog at the 128 limit is 62 times the no-fog frame (30 times on the desktop). On the Fold7 the 128 limit lost the GPU device; the lower limits were not measured because the adb connection dropped.

## Known limits

- Until #624, a comparison against Reference PT on a daylight scene
  (`comparison-session.ts`) includes haze that ReSTIR, Denoised PT and BDPT do
  not render: about 0.4 % at the `outdoor` scene's size, more for a city. With
  the panel's fog on it includes the fog too, and the reference key does not
  tell, so turn the fog off before saving a reference to compare against.
- The sun's air and aerosol attenuation is the one at the reference height for
  every point, so a point high above it is lit slightly too dimly (about 2 %
  for blue light 500 m up with the sun at 60 degrees, from the coefficients).
- A ray that escapes reads the sky as seen from the reference height, as the
  sky does everywhere else.
- The airlight of a 100 km path was 20 to 26 % brighter than the sky table's
  horizon radiance in the test case, with the colour within 5 %. About half of that is
  the missing ground: a downward ray that escapes reads the horizon sky, which
  is brighter than a ground. With a ground 3 km below the three channels read
  1.13 / 1.08 / 1.16 of the horizon (1.20 / 1.21 / 1.26 without it); a deeper
  ground leaves more downward directions past the quad's 400 km edge and reads
  higher (1.20 / 1.19 / 1.33 at 20 km). The rest (cause not isolated: the
  table's own multiple-scattering approximation is one candidate).
- No ground lies below the reference height: density there stays constant
  and a ray escaping downward reads the sky at the horizon.
