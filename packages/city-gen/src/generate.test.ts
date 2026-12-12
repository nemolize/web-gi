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
  terrainToMesh,
  triangleCountFor,
  WATER_ID,
} from "./index";

const SEED = 541;

const corners = (positions: Float32Array, triangle: number) =>
  [0, 1, 2].map((corner) => {
    const [x, y, z] = positions.subarray(triangle * 9 + corner * 3);
    return { x: x ?? 0, y: y ?? 0, z: z ?? 0 };
  });

const surfaces = (mesh: ReturnType<typeof generateCity>) => {
  const water = new Map<string, number>();
  const ground = new Map<string, number>();
  mesh.materialIds.forEach((material, triangle) => {
    for (const { x, y, z } of corners(mesh.positions, triangle)) {
      (material === WATER_ID ? water : ground).set(`${x},${z}`, y);
    }
  });
  return { water, ground };
};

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
      expect(triangles).toBe(
        triangleCountFor({ cells, riverWidth: riverWidth }),
      );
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

  it("stays within the cap at the largest accepted grid and river", () => {
    const mesh = generateCity({
      seed: SEED,
      options: { cells: MAX_CELLS, riverWidth: DEFAULT_OPTIONS.width / 4 },
    });
    expect(mesh.materialIds.length).toBeLessThanOrEqual(MAX_TRIANGLES);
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
    const mesh = generateCity({ seed: SEED });
    const { materialIds, positions } = mesh;
    const { water } = surfaces(mesh);
    const landMaterials = new Set<number>();
    materialIds.forEach((material, triangle) => {
      const submerged = corners(positions, triangle).every(({ x, z }) =>
        water.has(`${x},${z}`),
      );
      if (material === WATER_ID || submerged) return;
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

describe("water surfaces", () => {
  it.each([
    [SEED, DEFAULT_OPTIONS.cells, DEFAULT_OPTIONS.riverWidth],
    [1, MIN_CELLS, DEFAULT_OPTIONS.width / MIN_CELLS],
    [0xffffffff, MAX_CELLS, DEFAULT_OPTIONS.width / MAX_CELLS],
    [7, MAX_CELLS, DEFAULT_OPTIONS.width / 4],
  ])(
    "covers a sand bed within the banks and joins the sea (seed %i, %i cells)",
    (seed, cells, riverWidth) => {
      const options = { cells, riverWidth };
      const terrain = generateTerrain(seed, options);
      const { side, coastRow, leftBank, rightBank, x, z, heights } = terrain;
      const { water, ground } = surfaces(generateCity({ seed, options }));
      const at = (row: number, column: number) => {
        const i = row * side + column;
        const key = `${Math.fround(x[i] ?? 0)},${Math.fround(z[i] ?? 0)}`;
        return { water: water.get(key), ground: ground.get(key), key };
      };

      let downstream = SEA_LEVEL;
      for (let row = coastRow; row <= cells; row++) {
        const level = at(row, leftBank).water;
        if (level === undefined) throw new Error("Missing river surface");
        if (row === coastRow) expect(level).toBe(SEA_LEVEL);
        expect(level).toBeGreaterThanOrEqual(downstream);
        downstream = level;
        for (const bank of [leftBank, rightBank]) {
          expect(level).toBeLessThanOrEqual(
            Math.max(SEA_LEVEL, heights[row * side + bank] ?? 0),
          );
        }
        for (let column = leftBank; column <= rightBank; column++) {
          expect(at(row, column).water).toBe(level);
        }
        for (let column = leftBank + 1; column < rightBank; column++) {
          expect(at(row, column).ground).toBeLessThan(level);
        }
      }

      for (let column = 0; column < side; column++) {
        expect(at(coastRow, column).water).toBe(SEA_LEVEL);
      }
      for (const [key, level] of water) {
        const zOf = Number(key.split(",")[1]);
        if (zOf === Math.fround(z[0] ?? 0)) expect(level).toBe(SEA_LEVEL);
      }
    },
  );

  it("tilts the water normals with the river and keeps the sea level", () => {
    const terrain = generateTerrain(70, { riverWidth: 6 });
    const { side, coastRow, x, z } = terrain;
    const { positions, normals, materialIds } = terrainToMesh(terrain);
    const coast = new Set(
      Array.from({ length: side }, (_, column) => {
        const i = coastRow * side + column;
        return `${Math.fround(x[i] ?? 0)},${Math.fround(z[i] ?? 0)}`;
      }),
    );
    let tilted = 0;
    materialIds.forEach((material, triangle) => {
      if (material !== WATER_ID) return;
      corners(positions, triangle).forEach((corner, at) => {
        const start = triangle * 9 + at * 3;
        const [nx, ny, nz] = (normals ?? new Float32Array()).subarray(
          start,
          start + 3,
        );
        if (
          corner.z === Math.fround(z[0] ?? 0) ||
          coast.has(`${corner.x},${corner.z}`)
        ) {
          expect([nx, ny, nz]).toEqual([0, 1, 0]);
        }
        // The level never falls upstream (+z), so no normal leans that way.
        expect(nz).toBeLessThanOrEqual(1e-6);
        if ((nz ?? 0) < -0.01) tilted++;
      });
    });
    expect(tilted).toBeGreaterThan(0);
  });

  it("uses sand for the whole river bed", () => {
    const { side, coastRow, leftBank, rightBank, x, z } = generateTerrain(SEED);
    const { positions, materialIds } = generateCity({ seed: SEED });
    const middle = (leftBank + rightBank) >> 1;
    const inland = (side - 1) * side + middle;
    const materials = new Set<number>();
    materialIds.forEach((material, triangle) => {
      for (const corner of corners(positions, triangle)) {
        if (
          corner.x === Math.fround(x[inland] ?? 0) &&
          corner.z === Math.fround(z[inland] ?? 0)
        )
          materials.add(material);
      }
    });
    expect(coastRow).toBeGreaterThan(0);
    expect(materials).toEqual(new Set([SAND_ID, WATER_ID]));
  });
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
