import { describe, expect, it } from "vitest";

import {
  DEFAULT_OPTIONS,
  generateTerrain,
  landNeighbourHeights,
  MAX_CELLS,
  MIN_CELLS,
  SEA_LEVEL,
} from "./index";

const SEED = 541;

describe("generateTerrain", () => {
  it.each([
    [SEED, DEFAULT_OPTIONS.cells, DEFAULT_OPTIONS.riverWidth],
    [1, MIN_CELLS, DEFAULT_OPTIONS.width / MIN_CELLS],
    [2024, DEFAULT_OPTIONS.cells, DEFAULT_OPTIONS.width / 4],
    [0xffffffff, MAX_CELLS, DEFAULT_OPTIONS.width / 4],
  ])(
    "keeps each river bed column non-increasing downstream (seed %i, %i cells)",
    (seed, cells, riverWidth) => {
      const { side, coastRow, leftBank, rightBank, heights } = generateTerrain(
        seed,
        { cells, riverWidth },
      );

      for (let column = leftBank + 1; column < rightBank; column++) {
        expect(heights[coastRow * side + column] ?? NaN).toBeLessThan(
          heights[cells * side + column] ?? NaN,
        );
        for (let row = cells; row > 0; row--) {
          const upstream = heights[row * side + column] ?? NaN;
          const downstream = heights[(row - 1) * side + column] ?? NaN;
          expect(downstream).toBeLessThanOrEqual(upstream);
        }
      }
    },
  );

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

  it("keeps every river vertex below the banks on both sides of its row", () => {
    const { side, leftBank, rightBank, river, heights } = generateTerrain(SEED);
    let checked = 0;
    for (let row = 0; row < side; row++) {
      for (let column = 0; column < side; column++) {
        if (river[row * side + column] !== 1) continue;
        const here = heights[row * side + column] ?? 0;
        expect(here).toBeLessThan(heights[row * side + leftBank] ?? 0);
        expect(here).toBeLessThan(heights[row * side + rightBank] ?? 0);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it("ends the river in the sea and keeps it off the grid border", () => {
    const { side, sea, river } = generateTerrain(SEED);
    for (let column = 0; column < side; column++) {
      expect(sea[column]).toBe(1);
    }
    let mouths = 0;
    for (let row = 1; row < side; row++) {
      for (let column = 0; column < side; column++) {
        if (
          river[row * side + column] === 1 &&
          sea[(row - 1) * side + column] === 1
        ) {
          mouths++;
        }
      }
    }
    expect(mouths).toBeGreaterThan(0);
    for (let row = 0; row < side; row++) {
      expect(river[row * side]).toBe(0);
      expect(river[row * side + side - 1]).toBe(0);
    }
  });

  it("follows the shore and both banks", () => {
    const { side, coastRow, leftBank, rightBank, x, z, heights } =
      generateTerrain(SEED);
    const coast = Array.from(
      { length: side },
      (_, column) => coastRow * side + column,
    ).filter((i) => heights[i] === SEA_LEVEL);
    expect(new Set(coast.map((i) => z[i])).size).toBeGreaterThan(1);

    const gridStep = DEFAULT_OPTIONS.width / (side - 1);
    const bank = Array.from(
      { length: side - coastRow },
      (_, row) => x[(coastRow + row) * side + leftBank] ?? 0,
    );
    expect(Math.max(...bank) - Math.min(...bank)).toBeGreaterThan(gridStep);
    for (let row = 1; row < bank.length; row++) {
      expect(Math.abs((bank[row] ?? 0) - (bank[row - 1] ?? 0))).toBeLessThan(
        gridStep,
      );
    }
    const widthAt = (row: number) =>
      (x[row * side + rightBank] ?? 0) - (x[row * side + leftBank] ?? 0);
    for (let row = 0; row < side; row++) {
      expect(widthAt(row)).toBeCloseTo(DEFAULT_OPTIONS.riverWidth, 5);
    }
  });
});
