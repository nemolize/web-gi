# ADR 0005 — Buildings on sloped ground stand from the lowest point and clear the highest

- Status: accepted
- Date: 2026-12-14

## Context

The San Francisco scene puts one flat-roofed prism per footprint on terrain that
slopes. The footprint data gives each building lidar statistics, and the ground
comes from a separate, coarser source (a 10 m grid), so the two do not agree
exactly under a building. `hgt_median_m`, the median height above ground, is not
a roof elevation: on a slope the ground it is measured from differs from point
to point.

## Decision

- Walls start at the lowest terrain under the footprint.
- The roof is at `median_1st_m`, the median first-return elevation.
- Where the terrain under the footprint reaches that elevation or comes within
  2 m of it, the roof is raised to 2 m above the highest terrain. The 2 m was
  chosen empirically.

Both extremes are taken over the whole footprint on the emitted triangles, not
at its corners.

## Rejected

- **Lowest ground plus `hgt_median_m`.** It buries the uphill side of a building
  on a slope.
- **Lowering the terrain under each building.** It changes the hills, which are
  the point of the scene.
- **A finer terrain grid.** A 5 m grid over the same square needs about four
  times the ground triangles and would exceed the city-scene limit.

## Consequences

56 of 3,786 roofs are higher than the data says, by at most 5.4 m. Walls on the
uphill side are partly inside the ground.
