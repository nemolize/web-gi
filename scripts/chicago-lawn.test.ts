import { expect, it } from "vitest";

import { lawnCells, lawnOutlines, partitionLawn } from "./chicago-lawn";
import { heightGrid } from "./lidar-grid";
import { polygonHas } from "./lidar-outline";
import { decodeImagery } from "./naip-imagery";
import type { Point, Polygon } from "./nyc-geojson";
import { signedArea } from "./nyc-geojson";

const square = (
  west: number,
  south: number,
  size: number,
): readonly Point[] => [
  [west, south],
  [west + size, south],
  [west + size, south + size],
  [west, south + size],
];

const area = (polygons: readonly Polygon[]) =>
  polygons
    .flat()
    .reduce((total, ring) => total + Math.abs(signedArea(ring)), 0);

const has = (polygons: readonly Polygon[], point: Point) =>
  polygons.some((polygon) => polygonHas(polygon, point));

it("takes the image's first row as the window's northmost", () => {
  const grid = heightGrid(2, 1);
  const green = [60, 0, 0, 200];
  const grey = [110, 0, 0, 100];
  const imagery = decodeImagery(
    Uint8Array.from([...green, ...grey, ...grey, ...grey, 0xf0]),
    2,
    2,
  );
  const window = { west: 1, south: 1, east: 3, north: 3 };

  expect(lawnCells(grid, window, imagery, () => true)).toEqual([
    2 * grid.side + 1,
  ]);
  expect(lawnCells(grid, window, imagery, () => false)).toEqual([]);
});

it("drops patches and holes too small to be worth their triangles", () => {
  const side = 20;
  const cells = [];
  for (let j = 2; j < 10; j++) {
    for (let i = 2; i < 10; i++) {
      if (i !== 5 || j !== 5) cells.push(j * side + i);
    }
  }
  cells.push(15 * side + 15);

  expect(lawnOutlines(cells, side)).toHaveLength(1);
});

it("splits land into lawn and the rest without overlap", () => {
  const land = [[square(0, 0, 100)]];

  const { lawn, rest } = partitionLawn(
    land,
    [square(10, 10, 60), square(30, 30, 20)],
    [[square(10, 10, 10)]],
    [[square(80, 80, 10)]],
  );

  expect(area(lawn.map(([shell]) => [shell ?? []]))).toBeGreaterThan(0);
  expect(has(lawn, [25, 25])).toBe(true);
  for (const point of [
    [40, 40],
    [15, 15],
    [85, 85],
  ] as const) {
    expect(has(lawn, point)).toBe(false);
  }
  expect(has(rest, [40, 40])).toBe(true);
  expect(has(rest, [15, 15])).toBe(true);
  expect(has(rest, [85, 85])).toBe(false);
  expect(has(rest, [25, 25])).toBe(false);
});

it("leaves no gap where a piece of lawn is very small", () => {
  const land = [[square(0, 0, 10)]];

  const { lawn, rest } = partitionLawn(
    land,
    [square(9.99, 0, 2)],
    [],
    [[square(0, 8, 2)]],
  );
  const covered = [...lawn, ...rest].reduce(
    (total, polygon) =>
      total + polygon.reduce((sum, ring) => sum + signedArea(ring), 0),
    0,
  );

  expect(Math.abs(covered)).toBeCloseTo(96, 6);
});
