import type { Vec3 } from "@/gi/math";
import { add, cross, dot, normalize, scale, sub, vec3 } from "@/gi/math";

import type { Point } from "./nyc-geojson";
import { soupTriangle } from "./plateau-city";
import type { Layer } from "./plateau-mesh";

export type Height = (point: Point) => number;

/** Marks faces the converter shades smoothly. */
export const rounded = (layers: readonly Layer[]): Layer[] =>
  layers.map((layer) => ({ ...layer, rounded: true }));

/** Corners of a regular polygon, counter-clockwise. */
export const around = (
  [x, y]: Point,
  radius: number,
  sides: number,
  turn = 0,
): Point[] =>
  Array.from({ length: sides }, (_, i) => {
    const angle = turn + (2 * Math.PI * i) / sides;
    return [x + radius * Math.cos(angle), y + radius * Math.sin(angle)];
  });

export const quad = (
  [a, b, c, d]: readonly [Vec3, Vec3, Vec3, Vec3],
  material: number,
): Layer[] => {
  const vertices = [a, b, c, d].flatMap(({ x, y, z }) => [x, y, z]);
  return [
    { material, triangle: soupTriangle(vertices, 0, 1, 2) },
    { material, triangle: soupTriangle(vertices, 0, 2, 3) },
  ];
};

export const beam = (
  from: Vec3,
  to: Vec3,
  width: number,
  depth: number,
  material: number,
  // The direction `depth` runs along when the bar stands upright.
  facing: Vec3 = vec3(1, 0, 0),
): Layer[] => {
  const axis = normalize(sub(to, from));
  const up = Math.abs(axis.z) > 0.99 ? facing : vec3(0, 0, 1);
  const side = normalize(cross(axis, up));
  const lift = cross(side, axis);
  const ring = (at: Vec3): [Vec3, Vec3, Vec3, Vec3] => {
    const corner = (u: number, v: number) =>
      add(at, add(scale(side, (u * width) / 2), scale(lift, (v * depth) / 2)));
    return [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
  };
  const start = ring(from);
  const end = ring(to);
  const faces: [Vec3, Vec3, Vec3, Vec3][] = [
    start,
    end,
    ...start.map((corner, i): [Vec3, Vec3, Vec3, Vec3] => {
      const next = (i + 1) % 4;
      return [
        corner,
        start[next] ?? corner,
        end[next] ?? corner,
        end[i] ?? corner,
      ];
    }),
  ];
  const middle = scale(add(from, to), 0.5);
  return faces.flatMap((face) => {
    const [a, b, c, d] = face;
    const normal = cross(sub(b, a), sub(c, a));
    return quad(
      dot(normal, sub(a, middle)) > 0 ? face : [a, d, c, b],
      material,
    );
  });
};

export const box = (
  [x, y, z]: readonly [number, number, number],
  [eastWest, northSouth, high]: readonly [number, number, number],
  material: number,
): Layer[] =>
  beam(vec3(x, y, z), vec3(x, y, z + high), northSouth, eastWest, material);
