import { describe, expect, it } from "vitest";

import type { Polygon } from "./nyc-geojson";
import type { Terrain } from "./sf-terrain";
import {
  flattenSeaBed,
  heightAt,
  heightRangeUnder,
  terrainLayers,
} from "./sf-terrain";

const ridge: Terrain = {
  west: 0,
  south: 0,
  spacing: 10,
  size: 3,
  heights: Float32Array.of(0, 0, 0, 10, 0, 0, 0, 0, 0),
};

const rectangle = (
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
): [number, number][] => [
  [minX, minY],
  [maxX, minY],
  [maxX, maxY],
  [minX, maxY],
];

describe("terrain surface", () => {
  it("follows the emitted triangles, not a bilinear surface", () => {
    expect(heightAt(ridge, 5, 5)).toBe(0);
    expect(heightAt(ridge, 2, 8)).toBe(6);
    for (const { triangle } of terrainLayers(ridge, 0)) {
      const k = triangle.corners;
      expect(triangle.up).toBeGreaterThan(0);
      const x = (k[0] + k[3] + k[6]) / 3;
      const y = (k[1] + k[4] + k[7]) / 3;
      expect(heightAt(ridge, x, y)).toBeCloseTo((k[2] + k[5] + k[8]) / 3);
    }
  });

  it("finds a grid vertex inside a footprint whose corners are all lower", () => {
    const spike = {
      ...ridge,
      heights: Float32Array.of(0, 0, 0, 0, 9, 0, 0, 0, 0),
    };

    expect(heightRangeUnder(spike, [[rectangle(7, 8, 13, 12)]]).high).toBe(9);
  });

  it("finds a crest where an edge crosses a cell boundary", () => {
    const peak = {
      ...ridge,
      heights: Float32Array.of(0, 8, 0, 0, 8, 0, 0, 8, 0),
    };

    expect(heightRangeUnder(peak, [[rectangle(5, 2, 15, 4)]])).toEqual({
      low: 4,
      high: 8,
    });
  });

  it("finds a crest where an edge crosses a cell diagonal", () => {
    const corner = {
      ...ridge,
      heights: Float32Array.of(0, 0, 0, 0, 9, 0, 0, 0, 0),
    };
    const strip: Polygon = [
      [
        [2, 8],
        [8, 2],
        [8.05, 2.05],
        [2.05, 8.05],
      ],
    ];

    expect(heightRangeUnder(corner, [strip]).high).toBeCloseTo(4.545);
  });

  it("leaves a courtyard out of the range", () => {
    const polygon: Polygon = [
      rectangle(1, 1, 19, 19),
      rectangle(2, 2, 18, 18).reverse(),
    ];
    const spike = {
      ...ridge,
      heights: Float32Array.of(0, 0, 0, 0, 9, 0, 0, 0, 0),
    };

    expect(heightRangeUnder(spike, [polygon]).high).toBeLessThan(9);
  });

  it("rejects a footprint outside the terrain", () => {
    expect(() =>
      heightRangeUnder(ridge, [[rectangle(15, 15, 25, 18)]]),
    ).toThrow("Outside the terrain");
  });
});

describe("sea bed", () => {
  const coast: Terrain = {
    ...ridge,
    heights: Float32Array.of(1, 1, -3, 1, 1, 1, 1, 1, 1),
  };

  it("is raised to sea level outside the dry area", () => {
    const dry = { minX: 0, minY: 0, maxX: 10, maxY: 10 };

    expect([...flattenSeaBed(coast, dry).heights]).toEqual([
      1, 1, 0, 1, 1, 1, 1, 1, 1,
    ]);
  });

  it("stops the build inside the dry area", () => {
    const dry = { minX: 0, minY: 0, maxX: 20, maxY: 20 };

    expect(() => flattenSeaBed(coast, dry)).toThrow("below sea level");
  });
});
