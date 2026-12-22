# ADR 0023 - Display response follows the photoreceptor model, adapted over the visual field

- Status: accepted

## Context

Facing the low sun in the Outdoor scene washed the whole frame out. Auto
exposure metered mostly the ground (rows weighted by `v^4`) and keyed it to
mid grey, so the sky, about 13 times brighter than the grass, landed on the
display curve's shoulder: a 3x red/blue difference was left with about 10
display codes. The metering weights, the `0.18` key, the ACES-like curve and
its shoulder were all empirical.

## Decision

Adaptation luminance `A` is the log-average of luminance over the visual field,
each sample weighted by the solid angle it covers (cosine to the view axis,
cubed). Exposure scales radiance so `A` maps to `AUTO_EXPOSURE_KEY`, and the
display curve is a photoreceptor (Naka-Rushton) response with its half
saturation at the adaptation luminance, per channel:

`R = x^n / (1 + x^n)`, `x = (exposure * C) / AUTO_EXPOSURE_KEY`, `n = 0.73`.

`n = 0.73` is Hunt's value as used by Pattanaik et al. (2000); the solid angle
weight follows from perspective projection. A frame turned upside down meters
the same exposure. Temporal adaptation (ADR for PR 697), glare and the lens
flare are unchanged and still work on exposed radiance.

This replaces the row weights, the ACES-like curve and its log shoulder. The
curve never reaches 1, so the sun disc is the only thing that clips to white.

## Not physical, and what follows

- Half saturation equals `A`: a simplification, not unique physiologically.
- `R` is written straight to the display as linear light. A viewer adapted to
  the display would restore some of the contrast the flat curve gives up; the
  result reads softer and hazier than the old curve.
- Radiance has no absolute unit (ADR 0015), so `AUTO_EXPOSURE_KEY` stays a
  relative unit, not a calibrated one.
- Moonlit ground gets brighter (display code about 38 to 76 in a CPU
  estimate); the night look is not tuned here.

## Rejected

- Joint RGB compression above the old knee: kept a coloured sky coloured but
  the knee and its blend were display choices, and it left the ground-weighted
  metering in place.
- Capping exposure at a percentile of sky luminance: the percentile is a
  tuned value and the ground dropped from display code 156 to about 93.
- Illuminance (incident-light) exposure, intra-ocular scatter for glare, and
  local adaptation: valid, larger changes; not part of this change.
