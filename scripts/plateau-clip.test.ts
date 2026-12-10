import { describe, expect, it } from "vitest";

import { rectAround, soupTriangle } from "./plateau-city";
import type { ConvexOpening } from "./plateau-clip";
import { clipTriangle, cutConvexOpening } from "./plateau-clip";

const area = (corners: readonly number[]): number => {
  const [ax = 0, ay = 0, , bx = 0, by = 0, , cx = 0, cy = 0] = corners;
  return Math.abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay)) / 2;
};

describe("clipping", () => {
  const extent = rectAround(0, 0, 10);
  const triangle = (
    corners: readonly number[],
  ): ReturnType<typeof soupTriangle> => soupTriangle(corners, 0, 1, 2);

  it("keeps a triangle that is inside", () => {
    const inside = triangle([0, 0, 0, 4, 0, 0, 0, 4, 0, 0, 0, 0]);
    const clipped = clipTriangle(inside, extent);
    expect(clipped).toHaveLength(1);
    expect(area(clipped[0]?.corners ?? [])).toBeCloseTo(8);
  });

  it("cuts a triangle at the edge and keeps the area that lies inside", () => {
    const crossing = triangle([0, 0, 0, 20, 0, 0, 0, 20, 0]);
    const total = clipTriangle(crossing, extent).reduce(
      (sum, { corners }) => sum + area(corners),
      0,
    );
    expect(total).toBeCloseTo(100);
  });

  it("interpolates height along a cut edge", () => {
    const sloped = triangle([0, 0, 0, 20, 0, 20, 0, 5, 0]);
    const heights = clipTriangle(sloped, extent).flatMap(({ corners }) => [
      corners[2],
      corners[5],
      corners[8],
    ]);
    expect(Math.max(...heights.map((z) => z ?? 0))).toBeCloseTo(10);
  });

  it("keeps the facing of a clipped triangle", () => {
    const floor = triangle([0, 0, 0, 20, 0, 0, 0, 20, 0]);
    expect(floor.up).toBeCloseTo(1);
    expect(clipTriangle(floor, extent).every(({ up }) => up > 0.99)).toBe(true);
  });

  const opening: ConvexOpening = [
    [1, 1],
    [2, 1],
    [2, 2],
    [1, 2],
  ];

  it("cuts an opening out of a sloped road without changing its height plane", () => {
    const road = triangle([0, 0, 0, 4, 0, 4, 0, 4, 0]);
    const pieces = cutConvexOpening(road, opening);
    expect(
      pieces.reduce((sum, { corners }) => sum + area(corners), 0),
    ).toBeCloseTo(7);
    for (const piece of pieces) {
      expect(area(piece.corners)).toBeGreaterThan(0);
      expect(piece.up).toBe(road.up);
      for (const i of [0, 3, 6]) {
        expect(piece.corners[i + 2]).toBeCloseTo(piece.corners[i] ?? 0);
      }
    }
  });

  it("drops roads inside and keeps roads disjoint from the opening intact", () => {
    const inside = triangle([1, 1, 0, 2, 1, 0, 1, 2, 0]);
    const outside = triangle([0, 0, 0, 2, 0, 0, 0, 2, 0]);
    expect(cutConvexOpening(inside, opening)).toEqual([]);
    expect(cutConvexOpening(outside, opening)).toEqual([outside]);
  });
});
