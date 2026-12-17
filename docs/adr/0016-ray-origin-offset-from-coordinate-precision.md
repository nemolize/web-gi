# ADR 0016 — Ray origins move off a surface by a number of f32 spacings, not a length

- Status: accepted
- Date: 2026-12-18

## Context

`RAY_EPS = 1e-4` and `SURFACE_EPS = 1e-3` were lengths in model units. A city
scene is 500 m per unit, so they were 5 cm and 50 cm: a sun ray leaving flat
ground was lifted above any occluder lower than 50 cm, and shadow segments lost
50 cm at both ends. A Cornell box (about 1 m per unit) never noticed.

## Decision

1. **`originOffset(p)` in `common.wgsl`** is `ORIGIN_OFFSET_ULPS` (128) f32
   spacings at the larger of `p`'s largest coordinate and `ORIGIN_MIN_MAGNITUDE`
   (1). It replaces both constants as the lift of a ray origin along the normal,
   as the nearest hit a ray accepts, and as the shrink at each end of a shadow
   segment (`visibleSegmentLength`).
2. **An origin moved along the ray** (`offsetAlongRay`, which `firstBounceOrigin`
   and the bounce rays use) is moved far enough to clear the surface by
   `originOffset(p)`: the step is `originOffset(p)` divided by the cosine to the
   normal. It keeps the cosine the first-bounce source pdf has (#613), and a
   fixed step would lift a grazing ray by almost nothing. The cosine is floored
   at `ORIGIN_MIN_COSINE` (1/16), so no step is longer than 16 offsets.
3. **`SURFACE_EPS` stays** only as the tolerance for comparing two surface
   positions in the BDPT shaders; it moves no ray origin.
4. **128, 1/16 and the floor of 1 unit are chosen empirically, no fixed
   source.** They are deliberate biases: the offset approximates the rounding of
   a computed hit and its barycentric solve and costs the shadow of any feature
   lower than it (1.5 cm at 500 m per unit, 2 units from the origin); the floor
   bounds how far a grazing ray skips; the unit floor stands for the rounding a
   hit near the origin inherits from its ray, since scenes are authored around
   the unit cube.

## Measured

1,024-frame Reference renders (`e2e-tests/render-difference.ts`), `relativeL2`
against 128 ulps; luminance is the render's mean over the 128-ulp render's:

| ulps | classic | glassShapes | sphereField | sphereField luminance | trees   | vending |
| ---- | ------- | ----------- | ----------- | --------------------- | ------- | ------- |
| 2    | 0.00000 | 0.00166     | 0.10579     | +7.6%                 | 0.00001 | 0.00001 |
| 4    | 0.00000 | 0.00006     | 0.06624     | +5.8%                 | 0.00001 | 0.00001 |
| 8    | 0.00000 | 0.00000     | 0.03192     | +3.5%                 | 0.00001 | 0.00006 |
| 16   | 0.00000 | 0.00000     | 0.01157     | +1.6%                 | 0.00001 | 0.00006 |
| 32   | 0.00000 | 0.00000     | 0.00291     | +0.6%                 | 0.00001 | 0.00001 |
| 64   | 0.00000 | 0.00001     | 0.00027     | +0.1%                 | 0.00000 | 0.00000 |
| 256  | 0.00000 | 0.00000     | 0.00000     | 0.0%                  | 0.00001 | 0.00006 |
| 512  | 0.00000 | 0.00000     | 0.00000     | 0.0%                  | 0.00006 | 0.00009 |

Shinjuku at 8 and 512: 0.00002 and 0.00008. Against 1,024 ulps, 128 differs by
0.00001 (sphereField), 0.00030 (trees) and 0.00044 (vending). Below 128 the
analytic spheres brighten (the quadratic solve rounds a hit inside the sphere
and the ray re-enters it); everything else sits on the plateau from 8 up. 256
would put the offset at 3 cm at 500 m per unit within 2 units.

Against the base commit: classic 0.00002, glassShapes 0.00004, sphereField
0.00094, vending 0.0014, Shinjuku 0.011, trees 0.035. The city-scale difference
is the removed 50 cm offset: it sits at tree bases and under crowns, and the new
image does not move with the ulp multiple.

Fixing only the lift and keeping the old fixed step along the ray, the furnace
spec of a diffuse sphere (`e2e-tests/sky-furnace.spec.js`) failed at 128, 256
and 512 ulps and passed from 1,024: a grazing first-bounce ray left the surface
at a height of a few hundredths of the step.

On the benchmark scene `streetLowOccluders` (20 cm and 50 cm boxes) the shadow
patch against a lit patch is 1.0 on the base commit and at most 0.5 now
(`e2e-tests/street-low-occluders.spec.js`).

## Known limits

- `sphereField` leaves only a factor of two below the 128 where it settles, and
  no analytic scene larger than it was measured.
- A ray flatter than `ORIGIN_MIN_COSINE` (about 0.4% of a cosine-weighted
  hemisphere) starts up to 16 offsets along its line, 24 cm at 500 m per unit.
- BDPT reconnection checks and the camera-connection visibility window
  (`bdptCameraVisible`) still compare positions with `SURFACE_EPS` (1 mm at 1 m
  per unit, 50 cm at 500 m per unit): out of scope here.
- The offset follows the origin's coordinate magnitude, not the length of the
  ray that produced it, so a far camera looking at a hit near the origin leans
  on the floor.
