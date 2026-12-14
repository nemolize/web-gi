# ADR 0007 — Berlin's TV Tower and cathedral dome are modelled by hand

- Status: accepted
- Date: 2026-12-14

## Context

Berlin's level-of-detail-2 buildings do not describe the scene's two landmarks
([Berlin scene](../berlin.md)):

- the TV Tower is a column 37 m across, the width of its sphere, from the ground
  to about 229 m, with a second column 19 m across up to 253.5 m;
- Berlin Cathedral is one block with a flat roof 43.4 m up, without its dome.

## Decision

`scripts/berlin-landmarks.ts` draws both as surfaces of revolution. Each stands
at the centre of its building's outline.

- **TV Tower: replaces the source building.** The foot, the tapering shaft, the
  sphere and the antenna use the dimensions published on
  [German Wikipedia](https://de.wikipedia.org/wiki/Berliner_Fernsehturm).
- **Cathedral: added on the source building.** The dome's 33 m width, the 15 m
  cross and the 98 m total height are from
  [German Wikipedia](https://de.wikipedia.org/wiki/Berliner_Dom). The height the
  dome springs from, its rise and the lantern's width have no source here and
  were chosen by eye.

With both, the model has 255,382 triangles.

## Rejected

- **The source shapes as they are.** The column is not recognisable as the tower,
  and the block not as the cathedral.

## Known limits

- The foot's curve is a straight cone, and the frame of the antennas above the
  sphere is left out.
- The cathedral's corner towers and the cross bar are not modelled.
