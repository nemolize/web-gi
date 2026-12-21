# ADR 0023 - Highlights above the display knee keep their colour

- Status: accepted

## Context

Auto exposure meters the ground, so a low sun in view leaves the sky about 13
times brighter than the grass. The per-channel display curve then pushes every
channel of a bright coloured sky into its shoulder: at 18:00 facing the sun a
sky point with linear RGB `(1.81, 1.36, 0.58)`, exposed at 2.0, showed as
`(245, 243, 235)`. A 3x red/blue difference left 10 display codes, so the sky
read as washed out although almost no pixel clipped.

## Decision

`toneCurve` in `common.wgsl` (mirrored by `toneCurveRgb` in `tone.ts`) keeps the
per-channel curve up to the knee. Past it, the pixel is scaled so its largest
channel sits on the knee, curved, and scaled back so that channel lands exactly
where the per-channel curve puts it; the other channels keep their ratios. As
the largest channel approaches the curve's peak the result blends to the
per-channel curve with a smoothstep, so the sun disc and glare still go white
(without the blend a 5 degree sun disc turned yellow).

Metering and exposure adaptation are unchanged. Input at or below the knee, and
every grey, map exactly as before.

This is a display choice, not derived from physics: how much colour a very
bright pixel keeps is a look decision. The blend range reuses the curve's own
knee output and peak, so it adds no scene-tuned constant.

## Rejected

- Capping exposure by a sky percentile: keeps the sky's colour best, but in the
  motivating frame the ground drops from display code 156 to about 93, and the
  percentile is a tuned value.
- Trimmed or histogram metering: the upper half carries about 5% of the
  metering weight, so trimming the top 5% discards most of the sky signal.
- Moving the knee earlier: darkens the sky but the per-channel curve still
  collapses its colour.

## Not measured

The fixed exposures for San Francisco and Berlin (`SCENE_EXPOSURES`) are kept;
whether auto exposure now holds up there is reported on the pull request.
