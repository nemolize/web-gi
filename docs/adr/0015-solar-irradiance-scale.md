# ADR 0015 - The incident solar irradiance is one number for every daylight scene

- Status: accepted

## Context

The Preetham sky and the sun were scaled by eye, scene by scene (the window
room's sun was twice the outdoor scenes'). The physical atmosphere needs one
incident irradiance for the sky, the direct sunlight and the visible disc
([atmosphere](../atmosphere.md)).

## Decision

`SOLAR_IRRADIANCE` is 7 in each channel, in render units. Exposure is metered,
so the number only sets daylight against emitters; it is chosen empirically,
with no fixed source, so that an overhead noon sun at the ground (about 6.6,
6.2, 5.3) keeps the outdoor scenes as bright as the old values (7, 6.3, 5).

## Rejected

- Keeping a per-scene irradiance: the sky and the sun would no longer share one
  model, which is the point of the change.
- A physical figure (solar constant in W/m2): it needs a conversion to the
  render's unit that no other quantity in the renderer uses.

## Measured effect

Not measured beyond the noon match above. The window room's sun halves (14 to
7); its lamp keeps its emission, so the lamp weighs more against the sun.
