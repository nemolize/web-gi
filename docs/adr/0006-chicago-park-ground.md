# ADR 0006 — Chicago's lawns come from imagery, its park landmarks from hand

- Status: accepted
- Date: 2026-12-14

## Context

The lidar classes lawns as ground and records no colour, and it sees only the
top of the park landmarks ([Chicago scene](../chicago.md)).

## Decision

1. **Lawn is ground with NDVI of 0 or more** in the raw red and near-infrared
   bands of 2019 NAIP imagery, that is, at least as much near infrared as red.
2. **Landmarks are written as code**, traced on the same imagery with heights
   from the lidar, and the lidar returns they replace are discarded.
3. **Steel is diffuse grey**, standing in for metal the renderer cannot shade.
4. **A failed triangulation is retried with the polygon turned.** `earcut`
   leaves a hole filled in some valid polygons; a quarter turn changes the order
   it bridges holes in. Without it the park's paving does not convert.

## Measured

Share of 1.5 m cells at or above a threshold:

| Area                                            | 0   | 0.05 |
| ----------------------------------------------- | --- | ---- |
| Lawn under the trellis                          | 77% | 62%  |
| Cloud Gate plaza, Columbus Drive, stage seating | 0%  | 0%   |

The lawn under the trellis is patchy because the imagery sees its pipes and
their shadows.

## Rejected

- **A threshold of 0.05.** It loses more of the lawn and gains nothing on
  paving.
- **A 3 × 3 median of the index.** It raised the trellis lawn only to 83%.
- **Relaxing the triangulation's area check.** The missed hole would be paved
  over.

## Known limits

- The imagery's values are not calibrated reflectance, so 0 has no guarantee
  beyond the areas measured.
- The landmarks' plans are good to a few metres.
- A lawn in shadow can read as paving.
