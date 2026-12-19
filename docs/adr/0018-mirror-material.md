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
- A ray that escapes straight off a mirror shows the sun's disc, because direct
  light cannot sample the sun through a mirror. A chain of mirrors from the
  camera shows the display profile, as a direct view does; a path that has met a
  diffuse or glass vertex adds a uniform disc carrying the sun's irradiance
  (the display profile holds about 1/7 of it).
- A mirror material may set `cutaway`, which makes its triangles one-sided for
  primary rays, as emitters are (`meshOneSidedForPrimary` in `scene-mesh.wgsl`,
  used by the raster pass too): a mirror wall then closes a room the camera
  looks into from outside. Model files cannot set it, and mirrors without it,
  such as a mirror floor, stay visible from both sides. Reflected rays hit both
  sides either way. `windowRoom` uses it: its back and front walls are mirrors
  facing each other, which shows the repeated reflection.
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
- Sunlight reflected by a mirror onto a diffuse surface is found only by
  cosine-sampling the sun's 6.7e-5 sr disc, so it converges slowly; it is not
  covered by a GPU test, and the denoised methods clamp it as above.
- A path takes at most four mirror reflections beyond its diffuse bounces (the
  glass step budget), so facing or concave mirrors darken at depth; water's
  one-bounce reflection shades a mirror it sees as a diffuse surface.
- A diffuse path whose last allowed bounce hits a mirror ends there, as on any
  finite surface.
- A cutaway mirror seen from behind shows nothing to the camera. No spec views
  one from behind on purpose; `sky-sun.spec.js` renders `windowRoom`.
- A mirror anywhere in a scene restarts accumulation for the whole frame on a
  camera move; rejecting only the mirror pixels' history is a later step, and
  a city with one sculpture pays the full cost until then.
- A curved mirror reflects about its smooth shading normal, so at grazing
  angles a ray can leave below the true surface; only flat mirrors are tested.
- Mirror pixels are not spatially denoised: static noise on a mirrored diffuse
  surface falls only through accumulation.
- Measured on one Apple GPU in a desktop browser; Adreno, and GPU time with a
  mirror in a city scene, were not measured.
