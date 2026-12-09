import { describe, expect, it } from "vitest";

import {
  DEFAULT_OPTIONS,
  generateCity,
  generateTerrain,
  GRASS_ID,
  landNeighbourHeights,
  MAX_CELLS,
  MAX_EXTENT,
  MAX_TRIANGLES,
  MIN_CELLS,
  SAND_ID,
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

  it.each([
    [SEED, DEFAULT_OPTIONS.cells, DEFAULT_OPTIONS.riverWidth],
    [3629, 8, 3],
    [1361257433, 16, 1.5],
  ])(
    "builds finite, upward-facing triangles within the cap (seed %i, %i cells)",
    (seed, cells, riverWidth) => {
      const { positions, normals, materialIds, materials } = generateCity({
        seed,
        options: { cells, riverWidth },
      });
      const triangles = materialIds.length;
      expect(triangles).toBe(2 * cells ** 2);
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
    },
  );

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
    expect(() =>
      generateCity({ seed: SEED, options: { cells: MIN_CELLS - 1 } }),
    ).toThrow(RangeError);
    expect(() =>
      generateCity({ seed: SEED, options: { width: Number.NaN } }),
    ).toThrow(RangeError);
    expect(() =>
      generateCity({ seed: SEED, options: { riverWidth: 0.001 } }),
    ).toThrow(RangeError);
    for (const key of ["width", "depth"] as const) {
      expect(() =>
        generateCity({ seed: SEED, options: { [key]: MAX_EXTENT + 1 } }),
      ).toThrow(RangeError);
      expect(() =>
        generateCity({ seed: SEED, options: { [key]: 1e39 } }),
      ).toThrow(RangeError);
    }
    expect(() => generateCity({ seed: -1 })).toThrow(RangeError);
    expect(() => generateCity({ seed: 1.5 })).toThrow(RangeError);
  });

  it("accepts the extent limit and builds a river at every small grid", () => {
    for (const extent of [MAX_EXTENT, 1e-3]) {
      const { positions } = generateCity({
        seed: SEED,
        options: { width: extent, depth: extent },
      });
      expect(positions.every(Number.isFinite)).toBe(true);
    }
    for (let cells = MIN_CELLS; cells <= 20; cells++) {
      const terrain = generateTerrain(SEED, { cells });
      expect(terrain.river.some((flag) => flag === 1)).toBe(true);
    }
  });

  it("colors low land sand and higher land grass", () => {
    const { materialIds, positions } = generateCity({ seed: SEED });
    const landMaterials = new Set<number>();
    materialIds.forEach((material, triangle) => {
      if (material === WATER_ID) return;
      const start = triangle * 9;
      const lowest = Math.min(
        positions[start + 1] ?? Infinity,
        positions[start + 4] ?? Infinity,
        positions[start + 7] ?? Infinity,
      );
      expect(material).toBe(lowest < 0.04 ? SAND_ID : GRASS_ID);
      landMaterials.add(material);
    });
    expect(landMaterials).toEqual(new Set([SAND_ID, GRASS_ID]));
  });
});

describe("water boundary", () => {
  it.each([
    [SEED, DEFAULT_OPTIONS.cells, DEFAULT_OPTIONS.riverWidth],
    [1, MIN_CELLS, DEFAULT_OPTIONS.width / MIN_CELLS],
    [0xffffffff, MAX_CELLS, DEFAULT_OPTIONS.width / MAX_CELLS],
  ])(
    "follows the shore and both banks at seed %i with %i cells",
    (seed, cells, riverWidth) => {
      const { materialIds, positions } = generateCity({
        seed,
        options: { cells, riverWidth },
      });
      const offset = (row: number, column: number) =>
        (row * cells + column) * 2;
      const shoreRow = Array.from({ length: cells }, (_, row) => row).find(
        (row) => materialIds[offset(row, 0)] !== WATER_ID,
      );
      if (shoreRow === undefined || shoreRow === 0)
        throw new Error("Missing coastline");
      const lastRow = cells - 1;
      const wet = Array.from({ length: cells }, (_, column) => column).filter(
        (column) => materialIds[offset(lastRow, column)] === WATER_ID,
      );
      const leftBank = wet[0];
      const rightmost = wet.at(-1);
      if (leftBank === undefined || rightmost === undefined)
        throw new Error("Missing river");
      const rightBank = rightmost + 1;
      expect(leftBank).toBeGreaterThan(0);
      expect(rightBank).toBeLessThan(cells);

      for (let row = 0; row < cells; row++) {
        for (let column = 0; column < cells; column++) {
          const first = offset(row, column);
          const water =
            row < shoreRow || (column >= leftBank && column < rightBank);
          expect(materialIds[first] === WATER_ID).toBe(water);
          expect(materialIds[first + 1] === WATER_ID).toBe(water);
        }
        const left = positions[offset(row, leftBank) * 9] ?? 0;
        const right = positions[offset(row, rightBank) * 9] ?? 0;
        expect(right - left).toBeCloseTo(riverWidth, 5);
      }

      for (const [from, to] of [
        [0, leftBank],
        [rightBank, cells],
      ] as const) {
        const coastDepths = new Set<number>();
        for (let column = from; column < to; column++) {
          const start = offset(shoreRow, column) * 9;
          expect(positions[start + 1]).toBe(SEA_LEVEL);
          expect(positions[start + 7]).toBe(SEA_LEVEL);
          coastDepths.add(positions[start + 2] ?? 0);
          coastDepths.add(positions[start + 8] ?? 0);
        }
        expect(coastDepths.size).toBeGreaterThan(1);
      }

      if (seed === SEED) {
        const gridStep = DEFAULT_OPTIONS.width / cells;
        const bankPositions = Array.from(
          { length: cells - shoreRow },
          (_, row) => positions[offset(shoreRow + row, leftBank) * 9] ?? 0,
        );
        expect(
          Math.max(...bankPositions) - Math.min(...bankPositions),
        ).toBeGreaterThan(gridStep);
        for (let row = 1; row < bankPositions.length; row++) {
          const previous = bankPositions[row - 1] ?? 0;
          const current = bankPositions[row] ?? 0;
          expect(Math.abs(current - previous)).toBeLessThan(gridStep);
        }
      }
    },
  );
});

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
        for (let row = cells; row > coastRow; row--) {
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
});
