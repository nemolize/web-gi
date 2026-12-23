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

The `lensFlareBlades` setting (0 = circular, 3 to 12 blades, default 0) is
display-only. It travels in `Uniforms.flags` (four bits from
`LENS_FLARE_BLADES_SHIFT`); a value outside the list reads as the default.

The spikes are the sun's exposed irradiance (`flareState[1]`, uncapped: the
cap on the drawn disc's radiance does not apply) times the flare strength (`flareState[0].z`: the
unblocked share of the disc's area times the frame-edge fade) times the PSF of a
regular N-gon (`shaders/lens-flare.wgsl`,
mirrored by `lens-flare.ts`):

- Closed form: each edge contributes `(k . n) L sinc(k . t L / 2)` to the
  transform, derived by the divergence theorem.
- Averaged over a pixel: the fringes between edges are finer than a pixel, so
  vertices add incoherently. The only coherent part kept is the cross term of
  the two edges at each vertex. Each spike's width is kept by averaging its
  `sinc^2` profile over the pixel's chord, using the sine integral's rational
  approximation.
- Per RGB channel at the sRGB primaries' dominant wavelengths. A spike narrower
  than a pixel is averaged over the pixel, so its brightness scales with its
  width: about 1.3 times stronger in red than in blue, which tints the spikes
  warm (measured on the CPU mirror), while the pattern's angular scale follows
  `lambda / pupil`.
- A circle takes the envelope of the Airy pattern, `4 / (pi x^3)`. Both shapes
  are capped at the on-axis peak, `aperture area / lambda^2`.

The sun is not a point. Its disc (the radius the renderer already draws) blurs
a spike across its axis and a ghost's edge, which is what separates a real
flare from the ideal one: at 29 degrees and 1080p the disc is about 19 pixels
across, so a spike a pixel wide becomes about 16 pixels wide at 200 pixels out
and its peak falls to about 1/13 (energy conserved). A spike's blur is a box
with the variance of the disc's projection (`3/4 R^2`, closed form, no LUT). A
ghost images the disc scaled by `|1 - k|`, `k` being how far it sits along the
line to the frame centre, so ghosts nearer the sun stay sharper than far ones.
The disc is taken as uniform: a limb-darkened sun is about 10% narrower, and its
coefficients were not checked here.

The ghosts keep their layout and tints, and take the aperture's outline (a
regular N-gon, or a disc) with the same area as the Gaussian each replaces.
Their brightness follows the sun's exposed irradiance like the spikes. The four
share the energy of every two-reflection path of a 12-surface lens: 66 pairs at
`R^2` each, `R` being 0.5 percent per coated surface, so about 0.17 percent of
the irradiance in total, spread over each ghost's own solid angle.

The earlier saturation cap on the flare's strength is gone, and so is the cap
on the disc radiance the flare used (`SUN_DISC_MAX`, which still limits the
drawn disc). Diffraction and internal reflection are linear in the source, so
the flare is the exposed irradiance times the lens response and nothing else
([#693](https://github.com/nemolize/web-gi/issues/693)). Both caps weakened the
moon against the sun, and the radiance cap also weakened a noon sun: the
irradiance it stands for is about 2.0, against about 7.0 before the
atmosphere. A full moon now flares as it does in a long exposure at night, and
a noon sun's spikes are about three times as strong as before (its ghosts are
weaker, below).

`visible` is the only other factor: the share of the disc's solid angle that a
camera ray sees (`glare-flare.wgsl`). 64 `traceScenePrimary` rays, uniform over
the disc in antipodal pairs, run once a frame, so it is the same in every
render mode and at every resolution. A sun partly below the horizon is not
drawn there, so those rays count as blocked and the share follows the area
`flareState[1]` was divided by. Glass, water and mirrors block, because the
renderer draws no disc through glass and a reflection is not at the sun's
screen position. A partly covered disc changes in steps of 1/64.

The earlier tests read the rendered image instead. Counting pixels above a
fixed luminance depended on exposure. Counting pixels that held at least half
of what the unblocked disc draws let a blocker's own brightness pass where the
drawn disc is dim: a fully covered sun kept a strength of 0.38 in the
`outdoor` scene ([#704](https://github.com/nemolize/web-gi/issues/704)). A
G-buffer depth test was rejected too: reference mode writes no G-buffer, and it
would tie the share to the pixel grid.

Making the flare respond to every bright pixel, through glass included, is
[#705](https://github.com/nemolize/web-gi/issues/705).

## Deliberate approximations

- The camera is a pinhole, so the lens is assumed: a 24 mm sensor height behind
  an f/8 stop. The focal length follows from the field of view. These are named
  assumptions; the f-number sets the spike width and the peak cap, and because a
  spike narrower than a pixel is averaged over it, spike brightness grows with
  the f-number (f/8 is about 1.9 times f/4). It is the one knob that plays the
  role of the removed spike gain. f/8 is a typical stopped-down value, not
  matched to the old star's look. Not measured against a reference lens.
- The cross term between the two edges at a vertex is softened by
  `lambda / (pi * edge length)` (`crossTermSoftening`) so it stays finite along
  a spike, where the exact amplitude diverges and the `sinc` profile takes over.
- Per-pixel cost is not measured: at full flare strength the cutoff gate culls no
  in-frame pixel, so every pixel evaluates the model while the sun is in view.
- Angles use the tangent plane at the sun (`theta = offset * 2 * tanHalfFov`),
  which stretches slightly toward the frame's corners.
- Inside about one pixel of the sun the model is capped, and the sun's own disc
  (several pixels across, about 19 at 29 degrees and 1080p) covers that region.
- Ghost layout and tints keep their earlier empirical values. The ghost energy
  is a physical estimate, not a measurement: 12 surfaces and 0.5 percent per
  surface are typical, not those of a particular lens, and transmission losses
  are ignored. It is about 5 times weaker than the earlier gain at 29 degrees and about 25
  times at 62 degrees (the ratio grows with `tanHalfFov^2`), which was
  set by eye to the noon look. A real prescription is issue 695.

## Rejected

- An FFT of an aperture mask: it would also take arbitrary shapes, but adds a
  texture, an FFT pass and a recompute on every shape change, for no shape the
  list needs.
- Evaluating the exact coherent transform per pixel: its fringes are finer than
  a pixel and would alias into noise.
