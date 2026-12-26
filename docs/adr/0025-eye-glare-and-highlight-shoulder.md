# ADR 0025 - Glare as the eye scatters it, and a highlight shoulder

- Status: accepted

## Context

The night moon read several times too wide (issue 719). The tone curve clipped
there (ADR 0024), so a faint halo landed near white, and the glare was two
Gaussians sized by the screen height, 3 to 18 times weaker than an eye's at
0.5 to 3 degrees.

## Decision

- Glare is five Gaussians of sigma 0.1 to 1.6 degrees, an octave apart, in the
  proportions of a non-negative fit to the CIE general disability glare
  equation (CIE 146:2002, age 25, pigment factor 0.5). That near power-law
  falloff has no visible rim.
- They scatter 1% of the light, about a good camera lens's amount. This is the
  owner's choice of look; the equation's eye scatters far more.
- It applies at every hour.
- The two narrowest are blurred at half size at a normal field of view and the
  rest a level coarser, each pass widening the last one's result. A zoomed view
  halves first, so that the narrowest is one to two texels.
- A texel also carries the share of its light that came from inside the frame,
  and a pixel gives up only that share. A uniform field stays uniform at the
  edges.
- `highlightShoulder` (asinh, Lupton et al. 2004, plus a linear share) caps the
  metered curve in every view, with the brightest pixel of the frame as its
  white. It keeps the adaptation luminance within 1% of linear. Where that
  softness passes white before the scene's top, the rest clips. Both the
  softness of 4 times the adaptation level and the linear share are perceptual
  and design choices, not physics.
- The display shader caps the eased curve with the shoulder once more, with the
  white the meter measured in the same frame. The white rises at once and falls with the exposure's
  brightening time constant. With the white built into the eased curve, a moon
  coming out from behind a tower was drawn with the curve of the frame without
  it: the halo around it showed as a flat disc.

## Measured effect

Night moon near full, 720 rows, 35 degrees, width at half of peak over the
surround: 49 pixels before, 12 after (true size 10.3). The glare pass median
varied from 0.19 to 0.94 ms of GPU time between runs, against 0.18 ms for two
blurs run alternately with it; the cause of the spread is not known.

## Known limits

- The Gaussians are sized for the centre of the view; a rectilinear lens
  stretches angles towards the edges.
- The scatter is far weaker than an eye's, and ends past 1.6 degrees.
- The viewer's own eye scatters the displayed picture again.
- By day the shoulder reaches white close above the adaptation level, so the
  sun and what lies next to it still clip.
- The brightest pixel sets the shoulder's top, so one firefly can move it: up at
  once, and back over a fraction of a second.
- Manual exposure keeps the camera curve and has no shoulder. A night exposed to
  show its ground blows out the moon and its halo, as a camera would; the owner
  accepted this.

## Rejected

- Easing the curve's parameters on the CPU and letting its white jump there:
  the readback arrives frames late, and those frames would still clip.
- Extended Reinhard (2002) and a plain logarithm: a halo at 1% of the peak
  still showed bright.
- A fixed knee and top: the knee showed as the edge of a plateau.
- A shoulder only where the histogram trim collapses: the same source looked
  different from one view to the next.
- Softening the shoulder until the scene's top fits: with the sun in view it
  darkened the sky.
- Two or three narrow Gaussians: the halo ended in a rim and read as a flat
  ring.
- A pyramid with one Gaussian per halving level, out to 6.4 degrees: its
  coarse levels showed as blocks while the camera moved.
- The eye's glare at night only: no physical ground for dropping it by day.
