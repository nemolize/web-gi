import type { CityOptions } from "./types";

export const MAX_TRIANGLES = 100_000;
export const triangleCountFor = (cells: number): number => 2 * cells * cells;
export const MAX_CELLS = Math.floor(Math.sqrt(MAX_TRIANGLES / 2));
export const MIN_CELLS = 4;
export const MAX_SEED = 0xffffffff;
export const MAX_EXTENT = 1_000_000;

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
  const cells = options.cells ?? DEFAULT_OPTIONS.cells;
  const width = options.width ?? DEFAULT_OPTIONS.width;
  const depth = options.depth ?? DEFAULT_OPTIONS.depth;
  const defaultRiverWidth = Math.min(
    Math.max(DEFAULT_OPTIONS.riverWidth, width / cells),
    width / 4,
  );
  const resolved = {
    cells,
    width,
    depth,
    riverWidth: options.riverWidth ?? defaultRiverWidth,
  };
  if (
    !Number.isInteger(resolved.cells) ||
    resolved.cells < MIN_CELLS ||
    resolved.cells > MAX_CELLS
  ) {
    throw new RangeError(
      `cells must be an integer in [${MIN_CELLS}, ${MAX_CELLS}]`,
    );
  }
  for (const key of ["width", "depth"] as const) {
    if (
      !Number.isFinite(resolved[key]) ||
      resolved[key] <= 0 ||
      resolved[key] > MAX_EXTENT
    ) {
      throw new RangeError(`${key} must be in (0, ${MAX_EXTENT}]`);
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
