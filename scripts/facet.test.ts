import { expect, it } from "vitest";

import type { Vertex } from "./citygml";
import { triangulateFacet } from "./facet";

const wall: Vertex[] = [
  [0, 0, 0],
  [4, 0, 0],
  [4, 0, 4],
  [0, 0, 4],
];
const window: Vertex[] = [
  [1, 0, 1],
  [1, 0, 3],
  [3, 0, 3],
  [3, 0, 1],
];

const areaAlongY = (corners: readonly number[]) => {
  const [ax = 0, , az = 0, bx = 0, , bz = 0, cx = 0, , cz = 0] = corners;
  return ((bz - az) * (cx - ax) - (bx - ax) * (cz - az)) / 2;
};

it("covers a vertical polygon around its hole, facing as the ring runs", () => {
  const areas = triangulateFacet([wall, window], 1).map(({ triangle }) =>
    areaAlongY(triangle.corners),
  );
  expect(areas.every((area) => area < 0)).toBe(true);
  expect(areas.reduce((a, b) => a + b, 0)).toBeCloseTo(-12);
});

it("gives nothing for a ring of no area", () => {
  const line: Vertex[] = [
    [0, 0, 0],
    [1, 0, 0],
    [2, 0, 0],
  ];
  expect(triangulateFacet([line], 1)).toEqual([]);
});
