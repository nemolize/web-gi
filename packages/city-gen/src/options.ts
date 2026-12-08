import type { CityOptions } from "./types";

export const MAX_TRIANGLES = 100_000;
export const MAX_CELLS = Math.floor(Math.sqrt(MAX_TRIANGLES / 2));
export const MAX_SEED = 0xffffffff;

export const DEFAULT_OPTIONS: Required<CityOptions> = {
  cells: 192,
  width: 24,
  depth: 24,
  riverWidth: 1.4,
};

export const resolveOptions = (
  seed: number,
  options: CityOptions = {},
): Required<CityOptions> => {
  if (!Number.isInteger(seed) || seed < 0 || seed > MAX_SEED) {
    throw new RangeError(`seed must be an integer in [0, ${MAX_SEED}]`);
  }
  const resolved = {
    cells: options.cells ?? DEFAULT_OPTIONS.cells,
    width: options.width ?? DEFAULT_OPTIONS.width,
    depth: options.depth ?? DEFAULT_OPTIONS.depth,
    riverWidth: options.riverWidth ?? DEFAULT_OPTIONS.riverWidth,
  };
  if (
    !Number.isInteger(resolved.cells) ||
    resolved.cells < 2 ||
    resolved.cells > MAX_CELLS
  ) {
    throw new RangeError(`cells must be an integer in [2, ${MAX_CELLS}]`);
  }
  for (const key of ["width", "depth"] as const) {
    if (!Number.isFinite(resolved[key]) || resolved[key] <= 0) {
      throw new RangeError(`${key} must be a positive finite number`);
    }
  }
  const minRiver = resolved.width / resolved.cells;
  const maxRiver = resolved.width / 4;
  if (
    !Number.isFinite(resolved.riverWidth) ||
    resolved.riverWidth < minRiver ||
    resolved.riverWidth > maxRiver
  ) {
    throw new RangeError(
      `riverWidth must be in [${minRiver}, ${maxRiver}] for this width and cell count`,
    );
  }
  return resolved;
};
