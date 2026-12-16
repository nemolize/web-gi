# ADR 0012 — A failed triangulation is retried with the polygon turned

- Status: accepted
- Date: 2026-12-14

## Context

The mesh converters triangulate ground and roof polygons with `earcut` and stop
when the triangles do not cover the polygon's area. `earcut` leaves a hole
filled in some valid polygons: Chicago's paving, once split from the lawns, is
one, and `scripts/nyc-extrusion.test.ts` holds a seven-point case.

## Decision

`triangulateSurface` tries the polygon at each quarter turn and takes the first
result that covers it. A quarter turn changes the order in which `earcut`
bridges holes. The first turn is none at all, so polygons that already converted
give the same triangles.

## Measured

On the failing paving polygon the mismatch was 23.6 square metres as given and
under 1e-15 of the area at 90 degrees.

## Rejected

- **Relaxing the area check.** The missed hole would be paved over.
- **Cutting the ground into tiles.** The mismatch stayed, and grew with 100 m
  tiles.

## Known limits

A polygon that fails at all four turns still stops the conversion.
