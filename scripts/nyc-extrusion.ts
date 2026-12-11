import earcut, { deviation } from "earcut";

import { cross, length, sub, vec3 } from "@/gi/math";

import type { Point, Polygon } from "./nyc-footprints";
import type { Placement, SoupTriangle } from "./plateau-city";
import { placePoint, soupTriangle } from "./plateau-city";
import type { Layer } from "./plateau-mesh";

const heightPoints = (points: readonly Point[], height: number): number[] =>
  points.flatMap(([x, y]) => [x, y, height]);

export const survivesMeshStorage = (
  { corners: [ax, ay, az, bx, by, bz, cx, cy, cz] }: SoupTriangle,
  placement: Placement,
): boolean => {
  const quantize = (x: number, y: number, z: number) => {
    const [px, py, pz] = placePoint(placement, x, y, z);
    return vec3(Math.fround(px), Math.fround(py), Math.fround(pz));
  };
  const a = quantize(ax, ay, az);
  const b = quantize(bx, by, bz);
  const c = quantize(cx, cy, cz);
  return length(cross(sub(b, a), sub(c, a))) > 0;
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
  const indices = earcut(coordinates, holes, 2);
  const areaError = deviation(coordinates, holes, 2, indices);
  if (indices.length === 0 || !Number.isFinite(areaError) || areaError > 1e-8) {
    throw new Error("Triangulation does not cover the polygon");
  }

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
