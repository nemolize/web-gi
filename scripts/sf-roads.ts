import { vec3 } from "@/gi/math";

import type { Point } from "./nyc-geojson";
import type { Layer } from "./plateau-mesh";
import { beam, quad } from "./sf-solids";

type Height = (x: number, y: number) => number;

const steps = (path: readonly Point[], length: number): Point[] =>
  path.slice(1).flatMap((b, i) => {
    const a = path[i] ?? b;
    const count = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / length);
    return Array.from(
      { length: count + (i === path.length - 2 ? 1 : 0) },
      (_, n): Point => [
        a[0] + ((b[0] - a[0]) * n) / count,
        a[1] + ((b[1] - a[1]) * n) / count,
      ],
    );
  });

export const ribbon = (
  path: readonly Point[],
  height: Height,
  { width, lift, offset = 0 }: { width: number; lift: number; offset?: number },
  material: number,
): Layer[] => {
  const points = steps(path, 12);
  const sides = points.map(([x, y], i) => {
    const [ax, ay] = points[i - 1] ?? [x, y];
    const [bx, by] = points[i + 1] ?? [x, y];
    const length = Math.hypot(bx - ax, by - ay);
    const [nx, ny] = [-(by - ay) / length, (bx - ax) / length];
    const at = (side: number) => {
      const [px, py] = [x + nx * side, y + ny * side];
      return vec3(px, py, height(px, py) + lift);
    };
    return [at(offset - width / 2), at(offset + width / 2)] as const;
  });
  return sides.slice(1).flatMap(([right, left], i) => {
    const [lastRight, lastLeft] = sides[i] ?? [right, left];
    return quad([lastRight, right, left, lastLeft], material);
  });
};

export const cableCar = (
  [x, y]: Point,
  [dx, dy]: Point,
  height: Height,
  material: { readonly body: number; readonly trim: number },
): Layer[] => {
  const at = (along: number, up: number) => {
    const [px, py] = [x + dx * along, y + dy * along];
    return vec3(px, py, height(px, py) + up);
  };
  return [
    ...beam(at(-30, 12), at(30, 12), 24, 16, material.body),
    ...beam(at(-21, 24), at(21, 24), 22, 10, material.trim),
    ...beam(at(-31, 31), at(31, 31), 27, 5, material.body),
  ];
};
