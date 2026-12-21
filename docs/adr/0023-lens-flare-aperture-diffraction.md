# ADR 0023 - The lens flare is the diffraction pattern of a selectable aperture

- Status: accepted

## Context

The flare's star was `abs(cos(3 * angle))^24`: six spokes drawn by hand, tied to
no aperture. A real lens's spikes are Fraunhofer diffraction: the point-spread
function (PSF) is the squared Fourier transform of the aperture. Spikes run
perpendicular to each edge of a polygonal stop, so N blades give N spikes for
even N and 2N for odd N; a circular stop gives the Airy pattern and no spikes.
The ghosts of a real lens are images of the same stop.

## Decision

The `lensFlareBlades` setting (0 = circular, 3 to 12 blades, default 6) is
display-only. It travels in `Uniforms.flags` (four bits from
`LENS_FLARE_BLADES_SHIFT`); a value outside the list reads as 6.

The spikes are the sun's exposed irradiance (`flareState[1]`, the disc's own
radiance cap included) times the PSF of a regular N-gon (`present.wgsl`,
mirrored by `lens-flare.ts`):

- Closed form: each edge contributes `(k . n) L sinc(k . t L / 2)` to the
  transform, derived by the divergence theorem.
- Averaged over a pixel: the fringes between edges are finer than a pixel, so
  vertices add incoherently. The only coherent part kept is the cross term of
  the two edges at each vertex. Each spike's width is kept by averaging its
  `sinc^2` profile over the pixel's chord, using the sine integral's rational
  approximation.
- Per RGB channel at the sRGB primaries' dominant wavelengths. The pattern's
  angular scale follows `lambda / pupil`, so the channels differ only in the
  width of a spike and the cap, which sit below a pixel at this field of view;
  expect no visible colour fringe.
- A circle takes the envelope of the Airy pattern, `4 / (pi x^3)`. Both shapes
  are capped at the on-axis peak, `aperture area / lambda^2`.

The ghosts keep their layout, tints and gain, and take the aperture's outline
(a regular N-gon, or a disc) with the same area as the Gaussian each replaces.

## Deliberate approximations

- The camera is a pinhole, so the lens is assumed: a 24 mm sensor height behind
  an f/8 stop. The focal length follows from the field of view. These are named
  assumptions, not tuned values; the f-number sets only the sub-pixel spike
  width and the peak cap. Not measured against a reference lens.
- Angles use the tangent plane at the sun (`theta = offset * 2 * tanHalfFov`),
  which stretches slightly toward the frame's corners.
- The flare's strength gate (`visible * fade * brightness`, with
  `FLARE_FULL_LUMINANCE`) is unchanged and not physical; it keeps the moon from
  flaring as the exposure gain climbs ([ADR 0022](0022-moonlight-in-the-sun-slot.md)).
- Inside about one pixel of the sun the model is capped, and the sun's own disc
  (about four pixels across) covers that region.
- Ghost layout, tints and gain keep their earlier empirical values, with no
  fixed source.

## Rejected

- An FFT of an aperture mask: it would also take arbitrary shapes, but adds a
  texture, an FFT pass and a recompute on every shape change, for no shape the
  list needs.
- Evaluating the exact coherent transform per pixel: its fringes are finer than
  a pixel and would alias into noise.
