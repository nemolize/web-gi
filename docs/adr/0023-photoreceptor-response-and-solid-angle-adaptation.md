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
saturation at the adaptation luminance, applied to the pixel's luminance:

`R = x^n / (1 + x^n)`, `x = (exposure * Y) / AUTO_EXPOSURE_KEY`, `n = 0.73`.

The channels keep their ratios (`C' = C * R / Y`), so hue and saturation survive;
a channel pushed past 1 is pulled toward the grey of the same luminance. Applied
per channel instead, the response halved the saturation of ordinary surfaces
(grass 0.55 to 0.27) because it is flat in the mid tones.

`n = 0.73` is Hunt's value, a slight reduction of the cellular measurements of
Valeton and van Norren (Pattanaik et al., "Time-Dependent Visual Adaptation for
Fast Realistic Image Display", SIGGRAPH 2000, section 4.1.1). The solid angle
weight follows from perspective projection. A frame turned upside down meters
the same exposure. Temporal adaptation (ADR for PR 697), glare and the lens
flare are unchanged and still work on exposed radiance.

This replaces the row weights, the ACES-like curve and its log shoulder. The
curve never reaches 1, so the sun disc is the only thing that clips to white.

## Not physical, and what follows

- Half saturation equals `A`. In the sources it is not: Pattanaik et al. (2000,
  eqs. 4-5, from Hunt) compute it from the adaptation luminance in cd/m2 and
  it grows roughly as `A^(2/3)` in the photopic range; Reinhard and Devlin
  (2005, eq. 1) use `(f * A)^m` with `m` between 0.2 and 0.9 and apply `m` to
  the half saturation only, not to the input, choosing `m` from the image's key
  "for engineering purposes". `σ = A` is a simplification of both.
- The display step is missing: Pattanaik et al. (section 3.2) note that a
  viewer adapted to a display wants more contrast than the raw response, and
  invert the response at the display's adaptation instead of showing `R`
  directly. Here `R` is written straight to the display as linear light, so the
  result reads softer and hazier than the old curve.
- Mid tones: the adaptation luminance is shown at a response of 0.5, so in Outdoor
  at 18:00 facing the sun the ground and objects come out about 18 codes lighter
  and the sky about 20 darker than with the old curve (the whole-frame mean is
  unchanged). Matching the ground (a response of about 0.41) leaves the sky
  darker and is a tuned value; mapping the adaptation luminance to 0.27, the old
  curve's mid grey, darkened both. Not tuned.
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
