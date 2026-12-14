import type { Point } from "./nyc-geojson";
import type { Layer } from "./plateau-mesh";
import { pyramidLayers } from "./sf-pyramid";

const around = (
  [x, y]: Point,
  radius: number,
  sides: number,
  turn = 0,
): Point[] =>
  Array.from({ length: sides }, (_, i) => {
    const angle = turn + (2 * Math.PI * i) / sides;
    return [x + radius * Math.cos(angle), y + radius * Math.sin(angle)];
  });

const scatter = (n: number): number => {
  const v = Math.sin(n * 12.9898) * 43758.5453;
  return v - Math.floor(v);
};

export const trees = (
  centre: Point,
  spread: number,
  count: number,
  height: (point: Point) => number,
  materials: readonly number[],
): Layer[] =>
  Array.from({ length: count }, (_, i) => i).flatMap((i) => {
    const angle = 2 * Math.PI * scatter(i + centre[0]);
    const reach = spread * Math.sqrt(scatter(i * 7 + centre[1]));
    const at: Point = [
      centre[0] + reach * Math.cos(angle),
      centre[1] + reach * Math.sin(angle),
    ];
    const base = height(at) - 4;
    return base < 6
      ? []
      : pyramidLayers(
          around(at, 11 + 8 * scatter(i), 6, angle),
          base,
          base + 26 + 22 * scatter(i * 3),
          materials[i % materials.length] ?? 0,
        );
  });

export const ridge = (
  [ax, ay]: Point,
  [bx, by]: Point,
  tall: number,
  material: number,
): Layer[] =>
  Array.from({ length: 13 }, (_, i) => i).flatMap((i) => {
    const t = i / 12;
    return pyramidLayers(
      around([ax + (bx - ax) * t, ay + (by - ay) * t], 620, 14, i),
      0,
      tall * (0.55 + 0.45 * scatter(i + ax)),
      material,
    );
  });
