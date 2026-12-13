import { describe, expect, it } from "vitest";

import type { Polygon } from "./nyc-geojson";
import type { Terrain } from "./sf-terrain";
import {
  heightAt,
  heightRangeUnder,
  readElevation,
  terrainLayers,
} from "./sf-terrain";

const tiff = (
  northUpRows: readonly (readonly number[])[],
  position = { west: 100, north: 200, spacing: 10 },
): Uint8Array => {
  const size = northUpRows.length;
  const tile = 4;
  const across = Math.ceil(size / tile);
  const tiles = across * across;
  const entries = 11;
  const offsetsAt = 8 + 2 + entries * 12 + 4;
  const scaleAt = offsetsAt + tiles * 4;
  const tiepointAt = scaleAt + 24;
  const dataAt = tiepointAt + 48;
  const view = new DataView(new ArrayBuffer(dataAt + tiles * tile * tile * 4));
  view.setUint16(0, 0x4949);
  view.setUint16(2, 42, true);
  view.setUint32(4, 8, true);
  view.setUint16(8, entries, true);
  let entry = 10;
  const tag = (id: number, type: number, count: number, value: number) => {
    view.setUint16(entry, id, true);
    view.setUint16(entry + 2, type, true);
    view.setUint32(entry + 4, count, true);
    view.setUint32(entry + 8, value, true);
    entry += 12;
  };
  tag(256, 3, 1, size);
  tag(257, 3, 1, size);
  tag(258, 3, 1, 32);
  tag(259, 3, 1, 1);
  tag(277, 3, 1, 1);
  tag(322, 3, 1, tile);
  tag(323, 3, 1, tile);
  tag(324, 4, tiles, tiles === 1 ? dataAt : offsetsAt);
  tag(339, 3, 1, 3);
  tag(33550, 12, 3, scaleAt);
  tag(33922, 12, 6, tiepointAt);
  for (let t = 0; t < tiles; t++) {
    view.setUint32(offsetsAt + t * 4, dataAt + t * tile * tile * 4, true);
  }
  [position.spacing, position.spacing, 0].forEach((v, i) => {
    view.setFloat64(scaleAt + i * 8, v, true);
  });
  [0, 0, 0, position.west, position.north, 0].forEach((v, i) => {
    view.setFloat64(tiepointAt + i * 8, v, true);
  });
  northUpRows.forEach((row, r) => {
    row.forEach((height, c) => {
      const t = Math.floor(r / tile) * across + Math.floor(c / tile);
      const at = (r % tile) * tile + (c % tile);
      view.setFloat32(dataAt + (t * tile * tile + at) * 4, height, true);
    });
  });
  return new Uint8Array(view.buffer);
};

const extent = { pixelWest: 100, pixelNorth: 200, spacing: 10, size: 5 };
const rows = Array.from({ length: 5 }, (_, r) =>
  Array.from({ length: 5 }, (__, c) => r * 10 + c),
);

describe("elevation raster", () => {
  it("turns north-up pixel centres into south-up vertices across tiles", () => {
    const terrain = readElevation(tiff(rows), extent);

    expect([terrain.west, terrain.south]).toEqual([105, 155]);
    expect(heightAt(terrain, 105, 155)).toBe(40);
    expect(heightAt(terrain, 145, 195)).toBe(4);
  });

  it.each([
    ["a no-data cell", tiff([[-9999, 0, 0, 0, 0], ...rows.slice(1)]), extent],
    ["another size", tiff(rows), { ...extent, size: 6 }],
    ["another position", tiff(rows), { ...extent, pixelWest: 90 }],
    ["another spacing", tiff(rows), { ...extent, spacing: 5 }],
    ["no TIFF header", new Uint8Array(16), extent],
  ])("rejects %s", (_, bytes, expected) => {
    expect(() => readElevation(bytes, expected)).toThrow();
  });
});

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
