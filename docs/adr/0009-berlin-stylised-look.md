# ADR 0009 — Berlin is drawn stylised over its real layout

- Status: accepted
- Date: 2026-12-14

## Context

Built from the city's data alone, the [Berlin scene](../berlin.md) read as flat:
one wall colour, a bare ground and no detail on the walls. The owner compared
screenshots and chose a stylised look that keeps the real layout.

## Decision

- Each building takes one of six wall colours and three window shapes, and a
  roof colour, chosen from its id. None is taken from the real building.
- Windows are a repeating tile of four bays by four storeys over 11.2 m by
  12.8 m, whatever the building's real storeys are.
- Each tree of the city's register gets an eight-triangle crown without a trunk,
  drawn 1.3 times as wide as recorded.
- The scene opens at 18:15 on a June evening with the exposure fixed at 0.85,
  as automatic exposure washes its sky out.

The model grows from 255,382 triangles and 31,613,128 bytes to 287,982 and
36,248,968, leaving under 0.5 MiB of the 35 MiB limit. Frame time was not
measured reliably: it ranged from 11 to 41 ms with either model on one machine.

## Rejected

- **A diorama with invented places and heights**, as for another city: it gives
  up the real layout.
- **Twenty-triangle tree crowns.** All the trees would not fit under the size
  limit.

## Known limits

- Window rows show as grain from far away, as the renderer has no mipmaps.
- Window columns can jump between the facets of a curved wall, the cathedral's
  drum among them.
- The colour and window values were chosen by eye.
