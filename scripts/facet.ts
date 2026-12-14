import earcut from "earcut";

import type { Vertex } from "./citygml";
import { soupTriangle } from "./plateau-city";
import type { Layer } from "./plateau-mesh";

export const newellAreaVector = (ring: readonly Vertex[]): Vertex => {
  const [ox, oy, oz] = ring[0] ?? [0, 0, 0];
  let x = 0;
  let y = 0;
  let z = 0;
  ring.forEach(([px, py, pz], i) => {
    const [qx, qy, qz] = ring[(i + 1) % ring.length] ?? [px, py, pz];
    x += (py - oy) * (qz - oz) - (pz - oz) * (qy - oy);
    y += (pz - oz) * (qx - ox) - (px - ox) * (qz - oz);
    z += (px - ox) * (qy - oy) - (py - oy) * (qx - ox);
  });
  return [x, y, z];
};

/**
 * Triangles of a planar polygon in 3D, rings as exterior then holes, wound like
 * the exterior ring. A ring of no area gives none.
 */
export const triangulateFacet = (
  rings: readonly (readonly Vertex[])[],
  material: number,
): Layer[] => {
  const normal = newellAreaVector(rings[0] ?? []);
  const size = normal.map(Math.abs);
  const dropped = size.indexOf(Math.max(...size));
  if (!size[dropped]) return [];
  const u = dropped === 0 ? 1 : 0;
  const v = dropped === 2 ? 1 : 2;

  const points = rings.flat();
  const origin = points[0] ?? [0, 0, 0];
  const flat = points.flatMap((p) => [
    (p[u] ?? 0) - (origin[u] ?? 0),
    (p[v] ?? 0) - (origin[v] ?? 0),
  ]);
  const holes: number[] = [];
  let count = 0;
  for (const ring of rings) {
    if (count > 0) holes.push(count);
    count += ring.length;
  }
  const indices = earcut(flat, holes, 2);
  const vertices = points.flatMap(([x, y, z]) => [x, y, z]);

  const layers: Layer[] = [];
  for (let i = 0; i < indices.length; i += 3) {
    const [a = 0, b = 0, c = 0] = indices.slice(i, i + 3);
    const face = newellAreaVector([a, b, c].map((at) => points[at] ?? origin));
    const facing =
      face[0] * normal[0] + face[1] * normal[1] + face[2] * normal[2];
    if (facing === 0) continue;
    layers.push({
      material,
      triangle:
        facing > 0
          ? soupTriangle(vertices, a, b, c)
          : soupTriangle(vertices, a, c, b),
    });
  }
  return layers;
};
