import { describe, expect, it } from "vitest";

import { readElevation } from "./sf-elevation-tiff";
import { heightAt } from "./sf-terrain";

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
