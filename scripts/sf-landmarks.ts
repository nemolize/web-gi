import { vec3 } from "@/gi/math";

import type { Point } from "./nyc-geojson";
import type { Layer } from "./plateau-mesh";
import { pyramidLayers } from "./sf-pyramid";
import { beam, box } from "./sf-solids";

export type Paint = Record<
  "white" | "dark" | "roof" | "red" | "green" | "rock",
  number
>;

const ringOf = (x: number, y: number, radius: number, sides: number) =>
  Array.from({ length: sides }, (_, i): Point => {
    const angle = (2 * Math.PI * i) / sides;
    return [x + radius * Math.cos(angle), y + radius * Math.sin(angle)];
  });

const column = (
  [x, y, z]: readonly [number, number, number],
  radius: number,
  high: number,
  material: number,
): Layer[] => {
  const ring = ringOf(x, y, radius, 12);
  return ring.flatMap(([px, py]) =>
    box([px, py, z], [radius * 0.3, radius * 0.3, high], material),
  );
};

export const ferryBuilding = (x: number, y: number, paint: Paint): Layer[] => [
  ...box([x, y, 0], [60, 290, 34], paint.white),
  ...box([x, y, 34], [44, 280, 10], paint.roof),
  ...box([x, y, 0], [38, 38, 130], paint.white),
  ...[-1, 1].flatMap((side) => [
    ...box([x + side * 19.5, y, 92], [2, 24, 24], paint.dark),
    ...box([x, y + side * 19.5, 92], [24, 2, 24], paint.dark),
  ]),
  ...box([x, y, 130], [26, 26, 24], paint.white),
  ...pyramidLayers(
    [
      [x - 13, y - 13],
      [x + 13, y - 13],
      [x + 13, y + 13],
      [x - 13, y + 13],
    ],
    154,
    190,
    paint.green,
  ),
];

export const pier = (x: number, y: number, paint: Paint): Layer[] => [
  ...box([x + 90, y, 0], [180, 36, 6], paint.rock),
  ...box([x + 100, y, 6], [150, 24, 16], paint.white),
  ...box([x + 100, y, 22], [150, 18, 5], paint.roof),
];

export const palm = (
  x: number,
  y: number,
  z: number,
  paint: Paint,
): Layer[] => [
  ...box([x, y, z], [4, 4, 30], paint.rock),
  ...[0, 1, 2, 3, 4, 5].flatMap((i) => {
    const angle = (Math.PI * i) / 3;
    return beam(
      vec3(x, y, z + 32),
      vec3(x + 15 * Math.cos(angle), y + 15 * Math.sin(angle), z + 25),
      5,
      2,
      paint.green,
    );
  }),
];

export const coitTower = (
  x: number,
  y: number,
  z: number,
  paint: Paint,
): Layer[] => [
  ...column([x, y, z], 30, 190, paint.white),
  ...box([x, y, z], [46, 46, 190], paint.white),
  ...column([x, y, z + 190], 22, 45, paint.white),
  ...box([x, y, z + 235], [48, 48, 10], paint.roof),
];

export const alcatraz = (x: number, y: number, paint: Paint): Layer[] => [
  ...pyramidLayers(ringOf(x, y, 190, 9), 0, 60, paint.rock),
  ...box([x, y, 0], [190, 110, 42], paint.rock),
  ...box([x, y, 42], [160, 60, 30], paint.white),
  ...box([x, y, 72], [164, 64, 6], paint.roof),
  ...box([x - 115, y, 0], [14, 14, 110], paint.white),
  ...box([x - 115, y, 110], [20, 20, 12], paint.dark),
  ...box([x + 100, y + 30, 0], [16, 16, 90], paint.rock),
  ...box([x + 100, y + 30, 90], [34, 34, 18], paint.roof),
];

export const cableCar = (
  [x, y, z]: readonly [number, number, number],
  [dx, dy]: Point,
  paint: Paint,
): Layer[] => {
  const length = Math.hypot(dx, dy);
  const at = (along: number, height: number) =>
    vec3(x + (dx / length) * along, y + (dy / length) * along, z + height);
  return [
    ...beam(at(-40, 6), at(40, 6), 30, 22, paint.red),
    ...beam(at(-30, 24), at(30, 24), 28, 16, paint.white),
    ...beam(at(-42, 35), at(42, 35), 34, 7, paint.red),
  ];
};
