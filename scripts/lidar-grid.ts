/** A square grid of roof heights above ground, built from classified points. */
export type HeightGrid = {
  readonly side: number;
  readonly cell: number;
  readonly min: number;
  /** Highest building-evidence height per cell, row 0 south; -Infinity if none. */
  readonly roof: Float32Array;
  readonly vegetation: Float32Array;
};

// ASPRS classes. The 2017 Cook County survey leaves most towers unclassified.
export const UNCLASSIFIED = 1;
export const GROUND = 2;
export const HIGH_VEGETATION = 5;
export const BUILDING = 6;

export const heightGrid = (halfWidth: number, cell: number): HeightGrid => {
  const side = Math.ceil((halfWidth * 2) / cell);
  return {
    side,
    cell,
    min: -(side * cell) / 2,
    roof: new Float32Array(side * side).fill(-Infinity),
    vegetation: new Float32Array(side * side).fill(-Infinity),
  };
};

export const addPoint = (
  { side, cell, min, roof, vegetation }: HeightGrid,
  x: number,
  y: number,
  height: number,
  classification: number,
): void => {
  const layer =
    classification === UNCLASSIFIED || classification === BUILDING
      ? roof
      : classification === HIGH_VEGETATION
        ? vegetation
        : undefined;
  if (layer === undefined) return;
  const i = Math.floor((x - min) / cell);
  const j = Math.floor((y - min) / cell);
  if (i < 0 || j < 0 || i >= side || j >= side) return;
  const at = j * side + i;
  if (height > (layer[at] ?? -Infinity)) layer[at] = height;
};

export const neighbours = (at: number, side: number): number[] => {
  const i = at % side;
  const result: number[] = [];
  if (i > 0) result.push(at - 1);
  if (i < side - 1) result.push(at + 1);
  if (at >= side) result.push(at - side);
  if (at < side * (side - 1)) result.push(at + side);
  return result;
};

export type SegmentOptions = {
  readonly minHeight: number;
  readonly tierStep: number;
  readonly minCells: number;
  readonly edgeTolerance: number;
};

export type Region = {
  readonly cells: readonly number[];
  readonly height: number;
};

export type Segmentation = {
  readonly regions: readonly Region[];
  /** Region index per cell, -1 outside every region. */
  readonly labels: Int32Array;
  readonly dropped: number;
};

const EDGE_PASSES = 2;

const buildingHeights = (
  { side, roof, vegetation }: HeightGrid,
  { minHeight, edgeTolerance }: SegmentOptions,
): Float32Array => {
  let heights = roof.map((h) => (h >= minHeight ? h : -Infinity));
  // Survey classification marks many roof edges as vegetation, and sparse
  // returns leave pinholes.
  for (let pass = 0; pass < EDGE_PASSES; pass++) {
    const next = heights.slice();
    for (let at = 0; at < heights.length; at++) {
      if (heights[at] !== -Infinity) continue;
      const around = neighbours(at, side)
        .map((n) => heights[n] ?? -Infinity)
        .filter((h) => h !== -Infinity);
      const leaf = vegetation[at] ?? -Infinity;
      if (around.some((h) => Math.abs(h - leaf) <= edgeTolerance)) {
        next[at] = leaf;
      } else if (around.length >= 3) {
        next[at] = Math.min(...around);
      }
    }
    heights = next;
  }
  return heights;
};

const median = (values: number[]): number => {
  values.sort((a, b) => a - b);
  return values[Math.floor(values.length / 2)] ?? 0;
};

export const segment = (
  grid: HeightGrid,
  options: SegmentOptions,
): Segmentation => {
  const { side } = grid;
  const heights = buildingHeights(grid, options);
  const labels = new Int32Array(heights.length).fill(-1);
  const groups: number[][] = [];
  for (let start = 0; start < heights.length; start++) {
    if (heights[start] === -Infinity || labels[start] !== -1) continue;
    const label = groups.length;
    const cells = [start];
    labels[start] = label;
    for (let next = 0; next < cells.length; next++) {
      const at = cells[next] ?? 0;
      for (const n of neighbours(at, side)) {
        const h = heights[n] ?? -Infinity;
        if (h === -Infinity || labels[n] !== -1) continue;
        if (Math.abs(h - (heights[at] ?? 0)) > options.tierStep) continue;
        labels[n] = label;
        cells.push(n);
      }
    }
    groups.push(cells);
  }

  // Smallest first, so clutter accumulates into regions before they are judged.
  const order = groups
    .map((cells, label) => ({ cells, label }))
    .filter(({ cells }) => cells.length < options.minCells)
    .sort((a, b) => a.cells.length - b.cells.length);
  let dropped = 0;
  for (const { label } of order) {
    const cells = groups[label] ?? [];
    if (cells.length === 0 || cells.length >= options.minCells) continue;
    const contact = new Map<number, number>();
    for (const at of cells) {
      for (const n of neighbours(at, side)) {
        const other = labels[n] ?? -1;
        if (other === -1 || other === label) continue;
        contact.set(other, (contact.get(other) ?? 0) + 1);
      }
    }
    let target = -1;
    let longest = 0;
    for (const [other, length] of contact) {
      if (length > longest) [target, longest] = [other, length];
    }
    const into = groups[target];
    for (const at of cells) labels[at] = target;
    if (into === undefined) dropped++;
    else for (const at of cells) into.push(at);
    groups[label] = [];
  }

  const regions: Region[] = [];
  for (const cells of groups) {
    if (cells.length === 0) continue;
    for (const at of cells) labels[at] = regions.length;
    regions.push({
      cells,
      height: median(cells.map((at) => heights[at] ?? 0)),
    });
  }
  return { regions, labels, dropped };
};
