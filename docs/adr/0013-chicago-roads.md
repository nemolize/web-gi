# ADR 0013 — Chicago's roads are centrelines given a width, marked by rule

- Status: accepted
- Date: 2026-12-15

## Context

The [Chicago scene](../chicago.md) drew one grey ground, so streets could not be
told from sidewalks. The centrelines of The National Map carry a name and a
class but no width, lane count or marking.

## Decision

1. **A road's width follows its class**, with four wide park drives named. The
   figures are curb to curb, read by eye on the 2019 imagery at one spot each.
   The 7 m of a ramp and the 16 m of a controlled-access highway were not
   measured. Where such a drive is
   drawn as two lines, each takes its class width.
2. **Lane lines and crosswalks are placed by rule**: one lane per 3.5 m, the
   broken line of the MUTCD (10 ft of paint, 30 ft gap), and a crosswalk on each
   arm where two differently named streets cross.
3. **Markings are texture tiles**, since lines as geometry would not fit the file.
4. **Pieces of a centreline are joined and straightened to 2 m**, and clipping
   snaps to about a millimetre.
5. **Clipping subtracts one shape at a time.**
6. **A road on ground the shoreline data calls water is drawn 0.1 m above it**,
   where the survey has ground returns (3 m cells with 2 or more, beside the
   road), the point lies in the water outline, and no bridge deck is within 6 m;
   under a bridge the bank's returns sit at the water's level. Navy Pier's
   road lay 8 to 10 m inside the lake outline, with 2,888 ground returns on it
   and none on the slip beside it.

## Measured

| Choice                             | Effect                                   |
| ---------------------------------- | ---------------------------------------- |
| Unjoined pieces                    | about 73,000 road triangles, over 35 MiB |
| Straightened to 1 m, quarter metre | 36,761,300 bytes, 61 KB over the budget  |
| Straightened to 2 m, quarter metre | 36,236,712 bytes, paving over its edges  |
| Straightened to 2 m, the choice    | 36,621,004 bytes, 288,735 triangles      |
| Lakeshore lawns, 1 cell, 12 cells  | 37,217,356 bytes, 596 KB over the budget |
| Lakeshore lawns, 3 cells, 80       | 36,785,180 bytes, 85 KB over the budget  |
| Lakeshore lawns, 6 cells, 200      | 36,695,144 bytes, 289,342 triangles      |
| All cuts in one clipping call      | `polygon-clipping` 0.15.7 throws         |
| Unjoined pieces, centimetre snap   | `polygon-clipping` 0.15.7 throws         |

A quarter-metre snap moved paving up to 0.18 m over the water and lawn beside it.

## Rejected

- **Draping the aerial imagery over the ground**, for the reason of
  [ADR 0012](0012-chicago-facades.md).
- **Road width from the gap between buildings.** The gap holds sidewalks and
  setbacks, and beside a park there is no second wall.
- **A second clipping library** built on integer coordinates. Not tried.

## Known limits

- The model is within 5 KB of the 35 MiB budget, so the next addition to the
  scene has to free space first.
- Widths are good to a few metres, and lane counts are guesses from them.
- No centre line: which streets are two-way is not in the data.
- Roads stop at the river. The source's own roads also end early: the one on
  Navy Pier and East Ohio Street each stop short, so their last stretches are
  traced on the imagery (`scripts/chicago-traced-roads.ts`).
- The asphalt's 0.1 and the paint's 0.5 albedo have no source.
- Nearest sampling without mipmaps can shimmer on distant lines while the camera
  moves; it was not measured.
- Needles thinner than 5 cm that clipping leaves are dropped.
