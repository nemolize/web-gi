import { describe, expect, it } from "vitest";

import { bridgeLayers } from "./sf-bridge";

const extent = (values: readonly number[]): [number, number] => [
  Math.min(...values),
  Math.max(...values),
];

describe("bridge", () => {
  const corners = (size: number) =>
    bridgeLayers(1000, 2000, 1, size).map(({ triangle }) => triangle.corners);
  const heights = (size: number) =>
    corners(size).flatMap((k) => [k[2], k[5], k[8]]);
  const eastings = (size: number) =>
    corners(size).flatMap((k) => [k[0], k[3], k[6]]);

  it("stands on the water, centred on the point given", () => {
    const [low, high] = extent(heights(1));
    const [west, east] = extent(eastings(1));

    expect(low).toBe(0);
    expect(high).toBeGreaterThanOrEqual(260);
    expect((west + east) / 2).toBeCloseTo(1000);
  });

  it("shrinks every dimension together", () => {
    const [, high] = extent(heights(0.5));
    const [west, east] = extent(eastings(0.5));

    expect(high).toBeCloseTo(extent(heights(1))[1] / 2);
    expect(east - west).toBeCloseTo(
      (extent(eastings(1))[1] - extent(eastings(1))[0]) / 2,
    );
  });
});
