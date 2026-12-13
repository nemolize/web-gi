import { describe, expect, it } from "vitest";

import { bridgeLayers } from "./sf-bridge";
import { coastLayers } from "./sf-coast";
import type { Terrain } from "./sf-terrain";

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

describe("coast", () => {
  const terrain: Terrain = {
    west: 0,
    south: 0,
    spacing: 10,
    size: 2,
    heights: Float32Array.of(1, 2, 3, 4),
  };
  const layers = coastLayers(
    terrain,
    { shore: 5, north: 20, east: 30 },
    { ground: 0, water: 1 },
  );

  it("faces up and lays the water flat at sea level", () => {
    for (const { material, triangle } of layers) {
      expect(triangle.up).toBeGreaterThan(0);
      const k = triangle.corners;
      if (material === 1) expect([k[2], k[5], k[8]]).toEqual([0, 0, 0]);
    }
  });

  it("starts the shore at the terrain's own edge heights", () => {
    const shore = layers
      .filter(({ material }) => material === 0)
      .flatMap(({ triangle: { corners: k } }) =>
        [0, 3, 6].map(
          (i) => `${String(k[i])},${String(k[i + 1])},${String(k[i + 2])}`,
        ),
      );

    expect(shore).toEqual(
      expect.arrayContaining(["0,10,3", "10,10,4", "10,0,2"]),
    );
  });
});
