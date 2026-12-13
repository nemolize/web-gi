import { expect, it } from "vitest";

import {
  isSimple,
  polygonHas,
  regionPolygons,
  simplifyRing,
  traceRings,
} from "./lidar-outline";
import type { Point, Polygon } from "./nyc-geojson";
import { signedArea } from "./nyc-geojson";

const SIDE = 20;
const rectangle = (
  west: number,
  south: number,
  east: number,
  north: number,
): number[] => {
  const cells: number[] = [];
  for (let j = south; j < north; j++) {
    for (let i = west; i < east; i++) cells.push(j * SIDE + i);
  }
  return cells;
};
const courtyard = rectangle(2, 2, 14, 14).filter(
  (cell) => !rectangle(5, 5, 11, 11).includes(cell),
);
const options = { tolerance: 1, minHoleCells: 4 };
const areas = (polygons: Polygon[]) =>
  polygons.map((polygon) => polygon.map(signedArea));

it("traces an outer ring counter-clockwise and a hole clockwise", () => {
  expect(
    traceRings(courtyard, SIDE)
      .map(signedArea)
      .sort((a, b) => a - b),
  ).toEqual([-36, 144]);
});

it("keeps cells that meet only at a corner in separate simple rings", () => {
  const rings = traceRings([0, SIDE + 1], SIDE);
  expect(rings.map(signedArea)).toEqual([1, 1]);
});

it("reduces a staircase to its corners", () => {
  const [ring = []] = traceRings(rectangle(2, 2, 9, 6), SIDE);
  expect(simplifyRing(ring, 0.5)).toHaveLength(4);
});

it("keeps an empty courtyard and fills one a taller tier stands in", () => {
  expect(areas(regionPolygons(courtyard, SIDE, () => false, options))).toEqual([
    [144, -36],
  ]);
  expect(areas(regionPolygons(courtyard, SIDE, () => true, options))).toEqual([
    [144],
  ]);
  expect(
    areas(
      regionPolygons(courtyard, SIDE, () => false, {
        ...options,
        minHoleCells: 100,
      }),
    ),
  ).toEqual([[144]]);
});

it("rejects rings that cross or touch", () => {
  const square: Point[] = [
    [0, 0],
    [4, 0],
    [4, 4],
    [0, 4],
  ];
  expect(isSimple([square])).toBe(true);
  expect(
    isSimple([
      [
        [0, 0],
        [4, 4],
        [4, 0],
        [0, 4],
      ],
    ]),
  ).toBe(false);
  expect(
    isSimple([
      square,
      [
        [0, 2],
        [2, 3],
        [2, 1],
      ],
    ]),
  ).toBe(false);
});

it("counts a point in a hole as outside", () => {
  const [polygon = []] = regionPolygons(courtyard, SIDE, () => false, options);
  expect(polygonHas(polygon, [3, 3])).toBe(true);
  expect(polygonHas(polygon, [8, 8])).toBe(false);
  expect(polygonHas(polygon, [18, 8])).toBe(false);
});

it("replaces a ring known to be round with a polygon of the same area", () => {
  const disc: number[] = [];
  for (let j = 0; j < SIDE; j++) {
    for (let i = 0; i < SIDE; i++) {
      if (Math.hypot(i + 0.5 - 10, j + 0.5 - 10) <= 8) {
        disc.push(j * SIDE + i);
      }
    }
  }
  const outline = (round: boolean) =>
    regionPolygons(disc, SIDE, () => false, { ...options, round })[0]?.[0];
  expect(outline(true)).toHaveLength(24);
  expect(signedArea(outline(true) ?? [])).toBeCloseTo(disc.length);
  expect(outline(false)?.length).toBeLessThan(24);
});
