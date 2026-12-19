# ADR 0018 - A mirror is a delta scatterer that reuses the glass path

- Status: accepted
- Date: 2026-12-19

## Context

The renderer had diffuse, glass shapes and a one-bounce water reflection. Water
cannot show a mirror in a mirror, and Cloud Gate needs one on mesh triangles
(#616). Every method had to show it, including ReSTIR and BDPT, whose reuse is
built for diffuse vertices.

## Decision

- A mesh material's surface type `mirror` sets `materialIndex` to
  `MIRROR_MATERIAL` (2048). Values 1 up to 2047 stay the glass shapes (a scene
  with 2048 or more is refused), and `isGlass` / `isMirror` in `common.wgsl`
  guard every read of the glass table.
- `tracePath` and `bdptSampleScatter` reflect with throughput 1 and consume no
  diffuse bounce, so every method that handles glass handles a mirror, and
  mirror-to-mirror reflection needs nothing more.
- ReSTIR `gi` and `pt-fallback` add an unreused cosine-sampled estimate for
  light that reaches a diffuse surface through a mirror, as they already do for
  glass in `pt-fallback`.
- Mirror-only chains from the camera show the sun's disc (`fromCamera`); a chain
  through any other vertex keeps the plain sky, as the sun is also lit directly.
- A scene with a mirror restarts accumulation on camera motion and keeps BDPT's
  full reuse vertex capacity, as a glass scene does.
- The a-trous filter passes a mirror's pixels through and never borrows from
  them; the temporal denoise matches the G-buffer's material marker.

## Rejected

- **A separate scatter kind beside the glass index.** It touches every pass for
  no behaviour the reserved value does not give; revisit when a third kind
  (metal, rough mirror) arrives.
- **A primary-ray-only reflection loop like water's.** It cannot show a mirror
  in a diffuse surface's light.

## Known limits

- The denoised methods clamp a path's radiance at `MAX_ILLUMINATION` (200), so a
  mirror shows the sun's disc dimmer than a direct view (measured about 5% of it
  at sun irradiance 1); the reference renderer and BDPT show it in full.
- A diffuse path whose last allowed bounce hits a mirror ends there, as on any
  finite surface.
- Mirror pixels are not spatially denoised: static noise on a mirrored diffuse
  surface falls only through accumulation.
- Measured on one Apple GPU in a desktop browser; Adreno, and GPU time with a
  mirror in a city scene, were not measured.
