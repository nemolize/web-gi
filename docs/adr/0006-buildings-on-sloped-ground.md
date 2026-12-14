# ADR 0006 — Buildings on sloped ground stand from the lowest point and clear the highest

- Status: accepted
- Date: 2026-12-14

## Context

The San Francisco scene puts one flat-roofed prism per footprint on drawn
terrain whose hills are far steeper than the real ones. The lidar roof
elevation belongs to the real ground, so it cannot be used on the drawn one.

## Decision

- A building's height is `median_1st_m` less the lowest real (3DEP) ground under
  it, at least 8 m; heights over 40 m are stretched by 1.45.
- Walls start at the lowest drawn terrain under the footprint.
- Where the drawn terrain under the footprint reaches the roof or comes within
  2 m of it, the roof is raised to 2 m above the highest terrain.

The 8 m, 40 m, 1.45 and 2 m were chosen empirically. Terrain extremes are taken
over the whole footprint on the emitted triangles, not at its corners.

## Rejected

- **The lidar roof elevation as it is.** It buries buildings wherever the drawn
  hill is higher than the real one.
- **Lowering the terrain under each building.** It flattens the hills, which are
  the point of the scene.

## Consequences

Many roofs are higher than their real height would give. The current build's
count and largest raise are in the
[scene page](../san-francisco.md#build-differences). Walls on the uphill side
are partly inside the ground.
