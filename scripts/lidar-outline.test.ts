import { expect, it } from "vitest";

import {
  curvedRing,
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
  const outline = (shape?: "round") =>
    regionPolygons(disc, SIDE, () => false, { ...options, shape })[0]?.[0];
  expect(outline("round")).toHaveLength(24);
  expect(signedArea(outline("round") ?? [])).toBeCloseTo(disc.length);
  expect(outline()?.length).toBeLessThan(24);
});

/** The change of direction at each corner of a ring, in degrees. */
const turns = (ring: readonly Point[]) =>
  ring.map(([x, y], i) => {
    const [px, py] = ring[(i + ring.length - 1) % ring.length] ?? [x, y];
    const [nx, ny] = ring[(i + 1) % ring.length] ?? [x, y];
    const turn = Math.atan2(ny - y, nx - x) - Math.atan2(y - py, x - px);
    return (
      (Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) * 180) / Math.PI
    );
  });
const sharpest = (ring: readonly Point[]) => Math.max(...turns(ring));

it("turns gently round a traced curve", () => {
  const lens: number[] = [];
  for (let j = 0; j < SIDE; j++) {
    for (let i = 0; i < SIDE; i++) {
      if (Math.hypot((i + 0.5 - 10) / 9, (j + 0.5 - 10) / 7) <= 1) {
        lens.push(j * SIDE + i);
      }
    }
  }
  const [ring = []] = traceRings(lens, SIDE);
  expect(sharpest(curvedRing(ring))).toBeLessThan(40);
});

it("keeps the corners between long facades of a curved plan", () => {
  const [ring = []] = traceRings(rectangle(2, 2, 16, 16), SIDE);
  const curved = curvedRing(ring);
  expect(sharpest(curved)).toBeCloseTo(90);
  expect(curved).toHaveLength(4);
});

it("rounds the join of a long facade and a curved end", () => {
  const curved = curvedRing([
    [0, 0],
    [20, 0],
    [22, 6],
    [22, 8],
    [20, 14],
    [0, 14],
  ]);
  const angles = turns(curved);
  curved.forEach(([x], i) => {
    if (x > 10) expect(angles[i]).toBeLessThan(40);
  });
});

it("keeps a facade corner after the corner beside it is cut", () => {
  const curved = curvedRing([
    [0, 0],
    [10, 0],
    [10, 9],
    [9, 11],
    [7, 12],
    [0, 12],
  ]);
  expect(Math.max(...turns(curved))).toBeGreaterThan(80);
});
