import { fractalNoise, smoothstep, valueNoise } from "./noise";
import { resolveOptions } from "./options";
import type { CityOptions } from "./types";

export const SEA_LEVEL = 0;
const SEA_FLOOR = -0.12;
const RIVER_DEPTH = 0.05;
const COAST_CENTER = 0.2;
const COAST_WIDTH = 0.18;
const COAST_WOBBLE = 0.07;

/** Row-major `side * side` vertices, row 0 on the sea edge; sea = non-river at or below `SEA_LEVEL`. */
export type Terrain = {
  readonly cells: number;
  readonly side: number;
  readonly width: number;
  readonly depth: number;
  readonly heights: Float32Array;
  readonly river: Uint8Array;
  readonly sea: Uint8Array;
};

const clamp01 = (t: number): number => Math.min(1, Math.max(0, t));

export const generateTerrain = (
  seed: number,
  options?: CityOptions,
): Terrain => {
  const { cells, width, depth, riverWidth } = resolveOptions(seed, options);
  const side = cells + 1;
  const base = new Float32Array(side * side);
  for (let row = 0; row < side; row++) {
    const v = row / cells;
    for (let column = 0; column < side; column++) {
      const u = column / cells;
      const wobble = valueNoise(u * 6, 0.5, seed + 11);
      const shore = smoothstep(
        clamp01((v - COAST_CENTER - COAST_WOBBLE * wobble) / COAST_WIDTH),
      );
      const ground =
        0.06 + 0.24 * (0.5 + 0.5 * fractalNoise(u * 8, v * 8, seed)) + 0.1 * v;
      base[row * side + column] = SEA_FLOOR + (ground - SEA_FLOOR) * shore;
    }
  }

  const halfWidthCells = riverWidth / 2 / (width / cells);
  const river = new Uint8Array(side * side);
  const centres = new Float64Array(side);
  for (let row = 0; row < side; row++) {
    const centre =
      cells * (0.5 + 0.2 * valueNoise((row / cells) * 3, 0.5, seed + 21));
    centres[row] = centre;
    for (let column = 0; column < side; column++) {
      const index = row * side + column;
      if (
        (base[index] ?? 0) > SEA_LEVEL &&
        Math.abs(column - centre) <= halfWidthCells
      ) {
        river[index] = 1;
      }
    }
  }

  const rowBanks = new Float64Array(side).fill(Infinity);
  for (let row = 0; row < side; row++) {
    for (let column = 0; column < side; column++) {
      const index = row * side + column;
      if (
        river[index] === 0 &&
        Math.abs(column - (centres[row] ?? 0)) <= halfWidthCells + 1.5
      ) {
        rowBanks[row] = Math.min(rowBanks[row] ?? Infinity, base[index] ?? 0);
      }
    }
  }

  const heights = new Float32Array(base);
  const sea = new Uint8Array(side * side);
  for (let row = 0; row < side; row++) {
    for (let column = 0; column < side; column++) {
      const index = row * side + column;
      if (river[index] === 1) {
        let bank = Math.min(base[index] ?? 0, rowBanks[row] ?? Infinity);
        forEachNeighbour(side, column, row, (neighbour) => {
          if (river[neighbour] === 0)
            bank = Math.min(bank, base[neighbour] ?? 0);
        });
        heights[index] = bank - RIVER_DEPTH;
      } else if ((base[index] ?? 0) <= SEA_LEVEL) {
        sea[index] = 1;
      }
    }
  }
  return { cells, side, width, depth, heights, river, sea };
};

const forEachNeighbour = (
  side: number,
  column: number,
  row: number,
  visit: (index: number) => void,
): void => {
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      const r = row + dr;
      const c = column + dc;
      if ((dr !== 0 || dc !== 0) && r >= 0 && r < side && c >= 0 && c < side) {
        visit(r * side + c);
      }
    }
  }
};

export const landNeighbourHeights = (
  terrain: Terrain,
  column: number,
  row: number,
): number[] => {
  const heights: number[] = [];
  forEachNeighbour(terrain.side, column, row, (index) => {
    if (terrain.river[index] === 0 && terrain.sea[index] === 0) {
      heights.push(terrain.heights[index] ?? 0);
    }
  });
  return heights;
};
