/** A square grid of roof heights above ground, built from classified points. */
export type HeightGrid = {
  readonly side: number;
  readonly cell: number;
  readonly min: number;
  /** Highest building-evidence height per cell, row 0 south; -Infinity if none. */
  readonly roof: Float32Array;
  readonly vegetation: Float32Array;
  /** Highest medium or high vegetation per cell, for trees. */
  readonly canopy: Float32Array;
  /** Highest bridge deck seen per cell, the elevated railway's included. */
  readonly deck: Float32Array;
};

// ASPRS classes. The 2017 Cook County survey leaves most towers unclassified.
export const UNCLASSIFIED = 1;
export const GROUND = 2;
export const MEDIUM_VEGETATION = 4;
export const HIGH_VEGETATION = 5;
export const BUILDING = 6;
export const BRIDGE_DECK = 17;
// Trains, stations and railings stand this close above a deck and are not
// classed as deck; a station is wider than the deck seen around it.
const DECK_CLEARANCE = 8;
const DECK_REACH_CELLS = 4;

export const heightGrid = (halfWidth: number, cell: number): HeightGrid => {
  const side = Math.ceil((halfWidth * 2) / cell);
  return {
    side,
    cell,
    min: -(side * cell) / 2,
    roof: new Float32Array(side * side).fill(-Infinity),
    vegetation: new Float32Array(side * side).fill(-Infinity),
    canopy: new Float32Array(side * side).fill(-Infinity),
    deck: new Float32Array(side * side).fill(-Infinity),
  };
};

export const addPoint = (
  { side, cell, min, roof, vegetation, canopy, deck }: HeightGrid,
  x: number,
  y: number,
  height: number,
  classification: number,
): void => {
  const layers =
    classification === UNCLASSIFIED || classification === BUILDING
      ? [roof]
      : classification === HIGH_VEGETATION
        ? [vegetation, canopy]
        : classification === MEDIUM_VEGETATION
          ? [canopy]
          : classification === BRIDGE_DECK
            ? [deck]
            : [];
  const i = Math.floor((x - min) / cell);
  const j = Math.floor((y - min) / cell);
  if (i < 0 || j < 0 || i >= side || j >= side) return;
  const at = j * side + i;
  for (const layer of layers) {
    if (height > (layer[at] ?? -Infinity)) layer[at] = height;
  }
};

export const cellCentre = (
  { side, cell, min }: Pick<HeightGrid, "side" | "cell" | "min">,
  at: number,
): [number, number] => [
  min + ((at % side) + 0.5) * cell,
  min + (Math.floor(at / side) + 0.5) * cell,
];

/** Empties `layers` of every cell whose centre `inside` accepts. */
export const clearCells = (
  grid: HeightGrid,
  layers: readonly Float32Array[],
  inside: (centre: [number, number]) => boolean,
): void => {
  for (let at = 0; at < grid.side * grid.side; at++) {
    if (!inside(cellCentre(grid, at))) continue;
    for (const layer of layers) layer[at] = -Infinity;
  }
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
  /** Cells left out as part of an elevated structure. */
  readonly elevatedCells: number;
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

export const nearDeck = (
  { side, cell, min, deck }: HeightGrid,
  x: number,
  y: number,
): boolean => {
  const i = Math.round((x - min) / cell);
  const j = Math.round((y - min) / cell);
  for (let b = j - DECK_REACH_CELLS; b <= j + DECK_REACH_CELLS; b++) {
    for (let a = i - DECK_REACH_CELLS; a <= i + DECK_REACH_CELLS; a++) {
      if (a >= 0 && b >= 0 && a < side && b < side) {
        if ((deck[b * side + a] ?? -Infinity) !== -Infinity) return true;
      }
    }
  }
  return false;
};

const removeElevated = (
  heights: Float32Array,
  { side, deck }: HeightGrid,
): number => {
  let removed = 0;
  deck.forEach((level, at) => {
    if (level === -Infinity) return;
    const i = at % side;
    const j = Math.floor(at / side);
    const reach = DECK_REACH_CELLS;
    for (let y = Math.max(0, j - reach); y <= j + reach && y < side; y++) {
      for (let x = Math.max(0, i - reach); x <= i + reach && x < side; x++) {
        const near = y * side + x;
        const height = heights[near] ?? -Infinity;
        if (height !== -Infinity && height - level <= DECK_CLEARANCE) {
          heights[near] = -Infinity;
          removed++;
        }
      }
    }
  });
  return removed;
};

const median = (values: number[]): number => {
  values.sort((a, b) => a - b);
  return values[Math.floor(values.length / 2)] ?? 0;
};

/** Cell-corner bounds: `east` and `north` are one past the last cell. */
export const cellBounds = (cells: readonly number[], side: number) => {
  let west = Infinity;
  let east = -Infinity;
  let south = Infinity;
  let north = -Infinity;
  for (const at of cells) {
    const i = at % side;
    const j = Math.floor(at / side);
    west = Math.min(west, i);
    east = Math.max(east, i + 1);
    south = Math.min(south, j);
    north = Math.max(north, j + 1);
  }
  return { west, east, south, north };
};

export const segment = (
  grid: HeightGrid,
  options: SegmentOptions,
): Segmentation => {
  const { side } = grid;
  const heights = buildingHeights(grid, options);
  const elevatedCells = removeElevated(heights, grid);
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
  return { regions, labels, dropped, elevatedCells };
};

export type Building = {
  readonly regions: readonly number[];
  readonly bounds: ReturnType<typeof cellBounds>;
  /** Reaches the grid's edge, so its whole footprint is unknown. */
  readonly clipped: boolean;
};

export const groupBuildings = (
  { regions, labels }: Segmentation,
  side: number,
  include: (region: number) => boolean,
): Building[] => {
  const seen = new Set<number>();
  const buildings: Building[] = [];
  regions.forEach((_, first) => {
    if (seen.has(first) || !include(first)) return;
    seen.add(first);
    const members = [first];
    const cells: number[] = [];
    for (let next = 0; next < members.length; next++) {
      for (const at of regions[members[next] ?? 0]?.cells ?? []) {
        cells.push(at);
        for (const n of neighbours(at, side)) {
          const other = labels[n] ?? -1;
          if (other === -1 || seen.has(other) || !include(other)) continue;
          seen.add(other);
          members.push(other);
        }
      }
    }
    const bounds = cellBounds(cells, side);
    buildings.push({
      regions: members,
      bounds,
      clipped:
        bounds.west === 0 ||
        bounds.south === 0 ||
        bounds.east === side ||
        bounds.north === side,
    });
  });
  return buildings;
};

// Far enough to cover the gap two independently simplified outlines can leave.
const UNDERLAP_CELLS = 2;

/**
 * A region's cells plus a rim reaching under the taller tiers of its building,
 * so that no slit opens between their outlines.
 */
export const underlapped = (
  { regions, labels }: Segmentation,
  side: number,
  region: number,
  { regions: members }: Building,
): number[] => {
  const height = regions[region]?.height ?? 0;
  const taller = new Set(
    members.filter((other) => {
      const above = regions[other]?.height ?? 0;
      return above > height || (above === height && other > region);
    }),
  );
  const cells = new Set(regions[region]?.cells);
  let rim = [...cells];
  for (let pass = 0; pass < UNDERLAP_CELLS; pass++) {
    const next: number[] = [];
    for (const at of rim) {
      for (const n of neighbours(at, side)) {
        if (cells.has(n) || !taller.has(labels[n] ?? -1)) continue;
        cells.add(n);
        next.push(n);
      }
    }
    rim = next;
  }
  return [...cells];
};

/** Judged over the whole building: one tier of a riverside tower may overhang. */
export const mostlyOnWater = (
  { regions }: Segmentation,
  building: Building,
  onWater: (region: number) => boolean,
): boolean => {
  let wet = 0;
  let total = 0;
  for (const region of building.regions) {
    const size = regions[region]?.cells.length ?? 0;
    total += size;
    if (onWater(region)) wet += size;
  }
  return wet * 2 > total;
};
