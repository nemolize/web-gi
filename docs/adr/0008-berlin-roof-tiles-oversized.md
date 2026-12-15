# ADR 0008 — Berlin's roof tiles are drawn larger than life

- Status: accepted
- Date: 2026-12-14

## Context

The owner asked for tiles on the [Berlin scene](../berlin.md)'s roofs. The
scene is 2 km wide, and the renderer samples a mesh texture at the nearest texel
with no mipmaps.

## Decision

Pitched roofs carry a tile pattern drawn in code, one tile 1.25 m across. This is
a deliberate departure from the real size, about 30 cm, made for looks.

Compared in screenshots of the default view and a close one: at 1.25 m the rows
of tiles can be read up close. From the default view neither size reads as tiles;
both add a little grain.

The model has 255,382 triangles with or without the tiles. The file grows from
25,221,608 to 31,613,128 bytes, and takes the same data again into GPU memory:
a texture stores coordinates for every triangle, so the walls and ground pay as
much as the roofs. About 5 MiB are left under the 35 MiB limit.

## Rejected

- **Tiles at their real size.** Too fine to read up close, with curved moiré
  bands on some roofs.

## Known limits

- Shimmer while the camera moves was not measured.
- Flat roofs have no texture, and the pattern is the same on every building.
