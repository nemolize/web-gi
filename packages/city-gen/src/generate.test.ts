import { describe, expect, it } from "vitest";

import {
  DEFAULT_OPTIONS,
  generateCity,
  generateTerrain,
  landNeighbourHeights,
  MAX_CELLS,
  MAX_TRIANGLES,
  SEA_LEVEL,
  WATER_ID,
} from "./index";

const SEED = 541;

const sameBits = (a: Float32Array, b: Float32Array): boolean => {
  const x = new Uint32Array(a.buffer, a.byteOffset, a.length);
  const y = new Uint32Array(b.buffer, b.byteOffset, b.length);
  return x.length === y.length && x.every((bits, i) => bits === y[i]);
};

describe("generateCity", () => {
  it("gives byte-identical positions for one seed and different ones for another", () => {
    const mesh = generateCity({ seed: SEED });
    const repeat = generateCity({ seed: SEED });
    const other = generateCity({ seed: SEED + 1 });
    expect(sameBits(mesh.positions, repeat.positions)).toBe(true);
    expect(sameBits(mesh.positions, other.positions)).toBe(false);
  });

  it("builds finite, upward-facing triangles within the triangle cap", () => {
    const { positions, normals, materialIds, materials } = generateCity({
      seed: SEED,
    });
    const triangles = materialIds.length;
    expect(triangles).toBe(2 * DEFAULT_OPTIONS.cells ** 2);
    expect(triangles).toBeLessThanOrEqual(MAX_TRIANGLES);
    expect(positions.length).toBe(triangles * 9);
    expect(positions.every(Number.isFinite)).toBe(true);
    expect(normals?.length).toBe(positions.length);
    expect(normals?.every(Number.isFinite)).toBe(true);
    expect(materialIds.every((id) => id < materials.length)).toBe(true);
    for (let i = 0; i < positions.length; i += 9) {
      const p = (k: number): number => positions[i + k] ?? 0;
      const cross =
        (p(5) - p(2)) * (p(6) - p(0)) - (p(3) - p(0)) * (p(8) - p(2));
      expect(cross).toBeGreaterThan(0);
    }
  });

  it("stays within the cap at the largest accepted grid", () => {
    const mesh = generateCity({ seed: SEED, options: { cells: MAX_CELLS } });
    expect(mesh.materialIds.length).toBeLessThanOrEqual(MAX_TRIANGLES);
    expect(mesh.materialIds.length + 2 * (2 * MAX_CELLS + 1)).toBeGreaterThan(
      MAX_TRIANGLES,
    );
  });

  it("rejects options that would break the cap or leave no river", () => {
    expect(() =>
      generateCity({ seed: SEED, options: { cells: MAX_CELLS + 1 } }),
    ).toThrow(RangeError);
    expect(() => generateCity({ seed: SEED, options: { cells: 1 } })).toThrow(
      RangeError,
    );
    expect(() =>
      generateCity({ seed: SEED, options: { width: Number.NaN } }),
    ).toThrow(RangeError);
    expect(() =>
      generateCity({ seed: SEED, options: { riverWidth: 0.001 } }),
    ).toThrow(RangeError);
    expect(() => generateCity({ seed: -1 })).toThrow(RangeError);
    expect(() => generateCity({ seed: 1.5 })).toThrow(RangeError);
  });

  it("paints some triangles as water and some as land", () => {
    const { materialIds } = generateCity({ seed: SEED });
    expect(materialIds.some((id) => id === WATER_ID)).toBe(true);
    expect(materialIds.some((id) => id !== WATER_ID)).toBe(true);
  });
});

describe("generateTerrain", () => {
  it.each([SEED, 1, 2024, 0xffffffff])(
    "carves the river below its land neighbours and ends in the sea (seed %i)",
    (seed) => {
      const terrain = generateTerrain(seed);
      const { side, river, sea, heights } = terrain;
      expect(river.some((flag) => flag === 1)).toBe(true);
      expect(sea.some((flag) => flag === 1)).toBe(true);
      expect(
        sea.every((flag, i) => flag === 0 || (heights[i] ?? 0) <= SEA_LEVEL),
      ).toBe(true);

      let checked = 0;
      for (let row = 0; row < side; row++) {
        for (let column = 0; column < side; column++) {
          if (river[row * side + column] !== 1) continue;
          const here = heights[row * side + column] ?? 0;
          for (const land of landNeighbourHeights(terrain, column, row)) {
            expect(here).toBeLessThan(land);
            checked++;
          }
        }
      }
      expect(checked).toBeGreaterThan(0);
    },
  );

  it("reaches the sea edge on row 0 and keeps the river off the grid border", () => {
    const { side, sea, river } = generateTerrain(SEED);
    for (let column = 0; column < side; column++) {
      expect(sea[column]).toBe(1);
    }
    for (let row = 0; row < side; row++) {
      expect(river[row * side]).toBe(0);
      expect(river[row * side + side - 1]).toBe(0);
    }
  });
});
