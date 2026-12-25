# ADR 0025 - Glare as the eye scatters it, and a highlight shoulder

- Status: accepted

## Context

The night moon read several times too wide (issue 719). The tone curve clipped
there (ADR 0024), so a faint halo landed near white, and the glare was two
Gaussians sized by the screen height, 3 to 18 times weaker than an eye's at
0.5 to 3 degrees.

## Decision

- Glare follows the CIE general disability glare equation (CIE 146:2002,
  age 25, pigment factor 0.5): seven Gaussians an octave apart from sigma 0.1
  degrees, 26% of the light in total. The weights are a non-negative fit of
  relative error over 0.2 to 10 degrees (at most 8%, 1.7% RMS).
- It applies at every hour; the eye does not stop scattering by day.
- Each Gaussian runs on its own level of a halving pyramid, so all share one
  small kernel.
- A texel also carries the share of its light that came from inside the frame,
  and a pixel gives up only that share. A uniform field stays uniform at the
  edges.
- Where the histogram trim collapses, `highlightShoulder` (asinh, Lupton et
  al. 2004, plus a linear share) takes the brightest pixel of the frame to
  white. It keeps the adaptation luminance within 1% of linear where the top
  allows. Both the softness of 4 times the adaptation level and the linear
  share are perceptual and design choices, not physics.

## Measured effect

Night moon near full, 720 rows, width at half of peak over the surround, in
pixels: 49 to 12 at 35 degrees (true size 10.3), 174 to 40 at 10 degrees (true
size 37.2). The glare pass median went from about 0.17 to 0.3 ms of GPU time.

## Known limits

- The Gaussians are sized for the centre of the view; a rectilinear lens
  stretches angles towards the edges.
- The equation stops at 0.1 degrees, and the Gaussians put 5% of the light
  inside it.
- The viewer's own eye scatters the displayed picture again.
- Where the histogram trim does not collapse, as with the sun by day, bright
  light still clips, and the stronger glare makes the sun read wider.
- The brightest pixel sets the shoulder's top, so one firefly can move it.

## Rejected

- Extended Reinhard (2002) and a plain logarithm: a halo at 1% of the peak
  still showed bright.
- A fixed knee and top: the knee showed as the edge of a plateau.
- The eye's glare at night only: no physical ground for dropping it by day.
