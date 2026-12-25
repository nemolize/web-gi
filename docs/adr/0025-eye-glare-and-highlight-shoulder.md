# ADR 0025 - Glare as the eye scatters it, and a highlight shoulder

- Status: accepted

## Context

The night moon read several times too wide (issue 719). The tone curve clipped
there (ADR 0024), so a faint halo landed near white, and the glare was two
Gaussians sized by the screen height, 3 to 18 times weaker than an eye's at
0.5 to 3 degrees.

## Decision

- Glare follows the narrow part of the CIE general disability glare equation
  (CIE 146:2002, age 25, pigment factor 0.5): Gaussians of sigma 0.1, 0.2 and
  0.4 degrees, 20% of the light in total. The weights come from a non-negative
  fit of seven octaves over 0.2 to 10 degrees; the four wider ones are left out
  because a halo that far out looked like a badly defocused lens (owner's
  decision).
- It applies at every hour; the eye does not stop scattering by day.
- All three are blurred at one level, half size at a normal field of view, each
  pass widening the last one's result. A zoomed view halves first, so that the
  narrowest Gaussian is one to two texels.
- A texel also carries the share of its light that came from inside the frame,
  and a pixel gives up only that share. A uniform field stays uniform at the
  edges.
- Where the histogram trim collapses, `highlightShoulder` (asinh, Lupton et
  al. 2004, plus a linear share) takes the brightest pixel of the frame to
  white. It keeps the adaptation luminance within 1% of linear where the top
  allows. Both the softness of 4 times the adaptation level and the linear
  share are perceptual and design choices, not physics.

## Measured effect

Night moon near full, 720 rows, 35 degrees, width at half of peak over the
surround: 49 pixels before, 13 after (true size 10.3). The glare pass median is
about 0.37 ms of GPU time (0.17 ms before).

## Known limits

- The Gaussians are sized for the centre of the view; a rectilinear lens
  stretches angles towards the edges.
- The eye's long faint tail past about a degree is not drawn.
- The viewer's own eye scatters the displayed picture again.
- Where the histogram trim does not collapse, as with the sun by day, bright
  light still clips.
- The brightest pixel sets the shoulder's top, so one firefly can move it.

## Rejected

- Extended Reinhard (2002) and a plain logarithm: a halo at 1% of the peak
  still showed bright.
- A fixed knee and top: the knee showed as the edge of a plateau.
- A pyramid with one Gaussian per halving level, out to 6.4 degrees: its
  coarse levels showed as blocks while the camera moved.
- The eye's glare at night only: no physical ground for dropping it by day.
