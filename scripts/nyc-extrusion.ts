import earcut, { deviation } from "earcut";

import type { Point, Polygon } from "./nyc-geojson";
import { soupTriangle } from "./plateau-city";
import type { Layer } from "./plateau-mesh";

const heightPoints = (points: readonly Point[], height: number): number[] =>
  points.flatMap(([x, y]) => [x, y, height]);

const QUARTER_TURNS = [
  (x: number, y: number) => [x, y],
  (x: number, y: number) => [-y, x],
  (x: number, y: number) => [-x, -y],
  (x: number, y: number) => [y, -x],
];

export const UNCOVERED = "Triangulation does not cover the polygon";

// Earcut can leave a valid polygon's hole filled; turning the polygon changes
// the order it bridges holes in (docs/adr/0008).
const coveringTriangles = (
  coordinates: readonly number[],
  holes: number[],
): number[] => {
  for (const turn of QUARTER_TURNS) {
    const turned = coordinates.flatMap((x, i) =>
      i % 2 === 0 ? turn(x, coordinates[i + 1] ?? 0) : [],
    );
    const indices = earcut(turned, holes, 2);
    const areaError = deviation(turned, holes, 2, indices);
    if (indices.length > 0 && areaError <= 1e-8) return indices;
  }
  throw new Error(UNCOVERED);
};

export const triangulateSurface = (
  polygon: Polygon,
  elevation: number,
  material: number,
): Layer[] => {
  const [originX, originY] = polygon[0]?.[0] ?? [0, 0];
  const points = polygon.flat();
  const coordinates = points.flatMap(([x, y]) => [x - originX, y - originY]);
  const holes: number[] = [];
  let pointCount = 0;
  for (const ring of polygon) {
    if (pointCount > 0) holes.push(pointCount);
    pointCount += ring.length;
  }
  const indices = coveringTriangles(coordinates, holes);
  const surfacePoints = heightPoints(points, elevation);
  const layers: Layer[] = [];
  for (let i = 0; i < indices.length; i += 3) {
    const [a, b, c] = indices.slice(i, i + 3);
    if (a === undefined || b === undefined || c === undefined) {
      throw new Error("Triangulation returned an incomplete triangle");
    }
    const triangle = soupTriangle(surfacePoints, a, b, c);
    if (triangle.up === 0) continue;
    layers.push({
      material,
      triangle:
        triangle.up > 0 ? triangle : soupTriangle(surfacePoints, a, c, b),
    });
  }
  return layers;
};

export const extrudeFootprint = (
  polygon: Polygon,
  ground: number,
  roof: number,
  wallMaterial: number,
  roofMaterial: number,
): Layer[] => {
  const layers = triangulateSurface(polygon, roof, roofMaterial);
  for (const ring of polygon) {
    const corners = [
      ...heightPoints(ring, ground),
      ...heightPoints(ring, roof),
    ];
    for (let i = 0; i < ring.length; i++) {
      const next = (i + 1) % ring.length;
      layers.push(
        {
          material: wallMaterial,
          triangle: soupTriangle(corners, i, next, next + ring.length),
        },
        {
          material: wallMaterial,
          triangle: soupTriangle(
            corners,
            i,
            next + ring.length,
            i + ring.length,
          ),
        },
      );
    }
  }
  return layers;
};
