# ADR 0004 — Chicago's buildings are derived from lidar, with corrections

- Status: accepted
- Date: 2026-12-13

## Context

Chicago has no building dataset whose terms clearly allow publishing a derived
model ([Chicago scene](../chicago.md#other-sources-considered)), so the scene
is built from the public-domain USGS point cloud. The survey's classes and a
1.5 m grid do not describe buildings on their own.

## Decision

`scripts/convert-chicago.ts` corrects for the following.

1. **Unclassified returns are roofs.** The survey leaves most towers, Willis
   Tower among them, unclassified, so the building class alone loses them.
2. **Cells low over a bridge deck are left out.** Trains, stations and railings
   are not classed as deck. A cell is judged by its own height above a nearby
   deck, which leaves 41,061 cells out.
3. **Curved towers are named.** The traced outline turns too sharply at each
   step to shade as a curve, so the two Marina City towers are drawn round and
   seven other curved plans have their outline averaged, keeping the corners
   between straight edges.
4. **A lower roof runs under the taller tier beside it.** Each outline is
   simplified on its own, which otherwise leaves slits down to the ground.
5. **Only dense vegetation becomes trees** (in the parks alone until #630,
   then across the whole crop). Wires, lamp posts and
   lattices are classed as vegetation too but do not fill their surroundings.
   The Pritzker Pavilion trellis is left out of the trees by name.

## Rejected

- **A share of deck returns per roof region.** It dropped whole buildings that
  stand beside a low ramp, and with a higher share it kept wide stations as
  blocks in the street.
- **Detecting round plans by their overlap with a disc.** It also rounded
  squares with cut or ragged corners: 20 outlines were replaced, of which only
  the two Marina City towers were clearly round.
- **A wider smoothing crease instead of named towers.** It smooths the 45° cut
  corners that must stay sharp.

## Known limits

- A few elevated-railway stations can remain as small blocks.
- A building far below a neighbouring deck loses the cells beside it.
- A curved building that is not named shades as facets.
- Trunks and Cloud Gate are not modelled; trees outside the parks were not until #630. Lawns and
  the other park landmarks are covered by [ADR 0011](0011-chicago-park-ground.md).

The thresholds were chosen empirically on this survey.
