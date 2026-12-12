# ADR 0002 — Angle-based smoothing during mesh conversion

- Status: accepted
- Date: 2026-12-10

## Context

The PLATEAU mesh uses flat normals. On the ventilation shafts around Shinjuku
Station's West Exit rotary, the resulting bands make the cylindrical walls
look like separate flat panels. The rims and neighbouring structures should
retain their own shading.

## Decision

At conversion time, join the normal fans across a shared edge between two
eligible faces when their normals form an angle of at most the configured
threshold (30° by default). Use
corner-angle-weighted normals within each fan. Keep boundary edges,
non-manifold edges, and edges outside the selection sharp.

The threshold follows the [Blender Shade Auto Smooth default](https://docs.blender.org/api/master/bpy.ops.object.html#bpy.ops.object.shade_auto_smooth).
On the four shafts, the curved-wall seam angles reach 42.86°. Shinjuku uses a
45° threshold only for the near-vertical building faces within the measured
shaft footprints. The rims, floors, and surrounding structures remain outside
those normal fans.

## Consequences

- Other converters can opt in and choose eligible faces from source groups or
  geometry. Existing converters and authored normal data keep their own
  shading. Applying the angle alone to a whole model can smooth intentionally
  faceted details and shallow creases.
- This changes the normals in the existing WGMB format. Positions, silhouettes,
  and triangle order stay as supplied. WGMB stores three full vertex normals
  per triangle when enabled, so Shinjuku adds about 7.9 MiB. The renderer
  interpolates normals when it loads a mesh with that section.
