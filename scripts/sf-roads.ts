import { vec3 } from "@/gi/math";

import type { Point } from "./nyc-geojson";
import type { Layer } from "./plateau-mesh";
import type { Height } from "./sf-solids";
import { beam, quad } from "./sf-solids";

const lengthsAlong = (path: readonly Point[]): number[] =>
  path.slice(1).reduce(
    (sums, [bx, by], i) => {
      const [ax, ay] = path[i] ?? [bx, by];
      return [...sums, (sums[i] ?? 0) + Math.hypot(bx - ax, by - ay)];
    },
    [0],
  );

export const pathLength = (path: readonly Point[]): number =>
  lengthsAlong(path).at(-1) ?? 0;

export const alongPath = (
  path: readonly Point[],
  metres: number,
): { readonly at: Point; readonly heading: Point } => {
  const lengths = lengthsAlong(path);
  const found = lengths.findIndex((length) => length > metres);
  const i = found < 0 ? path.length - 2 : Math.max(0, found - 1);
  const [ax, ay] = path[i] ?? [0, 0];
  const [bx, by] = path[i + 1] ?? [ax, ay];
  const size = Math.hypot(bx - ax, by - ay);
  const t = (metres - (lengths[i] ?? 0)) / size;
  return {
    at: [ax + (bx - ax) * t, ay + (by - ay) * t],
    heading: [(bx - ax) / size, (by - ay) / size],
  };
};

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
  const points = steps(path, 6);
  const lanes = Math.ceil(width / 8);
  const sections = points.map(([x, y], i) => {
    const [ax, ay] = points[i - 1] ?? [x, y];
    const [bx, by] = points[i + 1] ?? [x, y];
    const length = Math.hypot(bx - ax, by - ay);
    const [nx, ny] = [-(by - ay) / length, (bx - ax) / length];
    return Array.from({ length: lanes + 1 }, (_, lane) => {
      const side = offset - width / 2 + (width * lane) / lanes;
      const [px, py] = [x + nx * side, y + ny * side];
      return vec3(px, py, height([px, py]) + lift);
    });
  });
  return sections.slice(1).flatMap((section, i) => {
    const last = sections[i] ?? section;
    return section.slice(1).flatMap((left, lane) => {
      const right = section[lane] ?? left;
      return quad(
        [last[lane] ?? right, right, left, last[lane + 1] ?? left],
        material,
      );
    });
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
    return vec3(px, py, height([px, py]) + up);
  };
  return [
    ...beam(at(-30, 12), at(30, 12), 24, 16, material.body),
    ...beam(at(-21, 24), at(21, 24), 22, 10, material.trim),
    ...beam(at(-31, 31), at(31, 31), 27, 5, material.body),
  ];
};
