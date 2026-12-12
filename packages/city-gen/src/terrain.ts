import { fractalNoise, mix, smoothstep, valueNoise } from "./noise";
import { resolveOptions } from "./options";
import type { CityOptions } from "./types";

export const SEA_LEVEL = 0;
const SEA_FLOOR = -0.12;
const RIVER_DEPTH = 0.05;
const COAST_CENTER = 0.2;
const COAST_WIDTH = 0.18;
const COAST_WOBBLE = 0.07;

/** Row-major vertices. Water meets land along the coast row outside the mouth and the bank columns inland. */
export type Terrain = {
  readonly cells: number;
  readonly side: number;
  readonly coastRow: number;
  readonly leftBank: number;
  readonly rightBank: number;
  readonly x: Float64Array;
  readonly z: Float64Array;
  readonly heights: Float32Array;
  readonly river: Uint8Array;
  readonly sea: Uint8Array;
};

const coastStart = (u: number, seed: number): number =>
  COAST_CENTER + COAST_WOBBLE * valueNoise(u * 6, 0.5, seed + 11);

const baseHeight = (
  u: number,
  v: number,
  start: number,
  seed: number,
): number => {
  const shore = smoothstep(Math.min(1, Math.max(0, (v - start) / COAST_WIDTH)));
  const ground =
    0.06 + 0.24 * (0.5 + 0.5 * fractalNoise(u * 8, v * 8, seed)) + 0.1 * v;
  return mix(SEA_FLOOR, ground, shore);
};

const coastlineAt = (u: number, seed: number): number => {
  let sea = coastStart(u, seed);
  const start = sea;
  let land = start + COAST_WIDTH;
  // The beach ramp brackets sea level.
  for (let i = 0; i < 20; i++) {
    const v = (sea + land) / 2;
    if (baseHeight(u, v, start, seed) <= SEA_LEVEL) sea = v;
    else land = v;
  }
  return (sea + land) / 2;
};

const columnAt = (
  column: number,
  cells: number,
  leftBank: number,
  rightBank: number,
  left: number,
  right: number,
): number => {
  if (column <= leftBank) return left * (column / leftBank);
  if (column >= rightBank)
    return mix(right, 1, (column - rightBank) / (cells - rightBank));
  return mix(left, right, (column - leftBank) / (rightBank - leftBank));
};

export const generateTerrain = (
  seed: number,
  options?: CityOptions,
): Terrain => {
  const { cells, width, depth, riverWidth } = resolveOptions(seed, options);
  const side = cells + 1;
  const coastRow = Math.round(cells * (COAST_CENTER + COAST_WIDTH / 2));
  const riverFraction = riverWidth / width;
  // Reserve at least one interior river vertex even at the minimum river width.
  const riverCells = Math.max(2, Math.round(cells * riverFraction));
  const leftBank = Math.floor((cells - riverCells) / 2);
  const rightBank = leftBank + riverCells;
  const coast = Float64Array.from({ length: side }, (_, i) =>
    coastlineAt(i / cells, seed),
  );
  const x = new Float64Array(side * side);
  const z = new Float64Array(x.length);
  const base = new Float32Array(x.length);
  const river = new Uint8Array(x.length);
  const sea = new Uint8Array(x.length);
  for (let row = 0; row < side; row++) {
    const centre = 0.5 + 0.2 * valueNoise((row / cells) * 3, 0.5, seed + 21);
    for (let column = 0; column < side; column++) {
      const index = row * side + column;
      const u = columnAt(
        column,
        cells,
        leftBank,
        rightBank,
        centre - riverFraction / 2,
        centre + riverFraction / 2,
      );
      const sample = u * cells;
      const lower = Math.floor(sample);
      const shore = mix(
        coast[lower] ?? 0,
        coast[Math.min(lower + 1, cells)] ?? 0,
        sample - lower,
      );
      const v =
        row <= coastRow
          ? shore * (row / coastRow)
          : mix(shore, 1, (row - coastRow) / (cells - coastRow));
      x[index] = (u - 0.5) * width;
      z[index] = (v - 0.5) * depth;
      base[index] =
        row === coastRow
          ? SEA_LEVEL
          : baseHeight(u, v, coastStart(u, seed), seed);
      if (row >= coastRow && column > leftBank && column < rightBank)
        river[index] = 1;
      else if (row <= coastRow) sea[index] = 1;
    }
  }

  const heights = new Float32Array(base);
  // Walk toward the sea so only the river bed is lowered past an upstream dip.
  for (let row = cells; row >= coastRow; row--) {
    const start = row * side;
    const rowBank = Math.min(
      base[start + leftBank] ?? 0,
      base[start + rightBank] ?? 0,
    );
    for (let column = leftBank + 1; column < rightBank; column++) {
      const index = start + column;
      let bank = Math.min(base[index] ?? 0, rowBank);
      forEachNeighbour(side, column, row, (neighbour) => {
        if (river[neighbour] === 0) bank = Math.min(bank, base[neighbour] ?? 0);
      });
      heights[index] = Math.min(
        bank - RIVER_DEPTH,
        heights[index + side] ?? Infinity,
      );
    }
  }
  // Carry the bed out to sea, or the mouth is a pit below the sea floor.
  for (let row = coastRow - 1; row >= 0; row--) {
    for (let column = leftBank + 1; column < rightBank; column++) {
      const index = row * side + column;
      heights[index] = Math.min(base[index] ?? 0, heights[index + side] ?? 0);
    }
  }

  return {
    cells,
    side,
    coastRow,
    leftBank,
    rightBank,
    x,
    z,
    heights,
    river,
    sea,
  };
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
