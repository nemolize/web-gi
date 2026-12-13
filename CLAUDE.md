# web-gi

## Scene meshes — smooth shading on rounded shapes

Building or converting a scene mesh → rounded surfaces (cylindrical towers, curved facades, domes, tree canopies / trunks) get per-vertex smooth normals; real corners keep hard edges.

∵ flat per-face normals on a faceted curve light each facet separately → visible bands; the shape reads as a polygon.

- `normalsByAngle` (`scripts/mesh-normals.ts`) w/ a crease angle. Precedents: `scripts/convert-london.ts` (trees), `wallSmoothing` in `scripts/convert-shinjuku.ts`.
- Pick the crease angle per shape class (curves blend, true corners stay sharp); check the result in the renderer.
