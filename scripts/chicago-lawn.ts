import type { MultiPolygon, Pair } from "polygon-clipping";
import polygonClipping from "polygon-clipping";

import type { HeightGrid } from "./lidar-grid";
import { simplifyRing, traceRings } from "./lidar-outline";
import type { Imagery } from "./naip-imagery";
import { readImagery, vegetationIndex } from "./naip-imagery";
import type { Point, Polygon } from "./nyc-geojson";
import { signedArea } from "./nyc-geojson";
import type { Rect } from "./plateau-city";
import { mapRect } from "./plateau-city";

// Chosen empirically on the 2019 imagery, no fixed source.
const LAWN_NDVI = 0;
const OUTLINE_TOLERANCE_CELLS = 1;
const MIN_PATCH_CELLS = 12;
const MIN_HOLE_CELLS = 4;
// Clipping leaves slivers without area, which cannot be triangulated.
const MIN_SURFACE_AREA = 1e-4;

export type CellWindow = {
  readonly west: number;
  readonly south: number;
  readonly east: number;
  readonly north: number;
};

/** `imagery` holds one pixel per cell of `window`, its first row northmost. */
export const lawnCells = (
  { side }: HeightGrid,
  { west, south, east, north }: CellWindow,
  imagery: Imagery,
  isOpenGround: (cell: number) => boolean,
): number[] => {
  if (imagery.width !== east - west || imagery.height !== north - south) {
    throw new Error("The imagery does not match the cell window");
  }
  const cells: number[] = [];
  for (let j = south; j < north; j++) {
    for (let i = west; i < east; i++) {
      const at = j * side + i;
      if (!isOpenGround(at)) continue;
      const index = vegetationIndex(imagery, i - west, north - 1 - j);
      if (index !== undefined && index >= LAWN_NDVI) cells.push(at);
    }
  }
  return cells;
};

export type LawnDetail = {
  readonly toleranceCells: number;
  readonly minPatchCells: number;
};
const FINE_DETAIL: LawnDetail = {
  toleranceCells: OUTLINE_TOLERANCE_CELLS,
  minPatchCells: MIN_PATCH_CELLS,
};

export const lawnOutlines = (
  cells: readonly number[],
  side: number,
  { toleranceCells, minPatchCells }: LawnDetail = FINE_DETAIL,
): Point[][] =>
  traceRings(cells, side).flatMap((ring) => {
    const area = signedArea(ring);
    if (Math.abs(area) < (area > 0 ? minPatchCells : MIN_HOLE_CELLS)) {
      return [];
    }
    const simple = simplifyRing(ring, toleranceCells);
    return simple.length < 3 ? [] : [simple];
  });

export type LawnSurvey = {
  readonly cacheDir: string;
  readonly grid: HeightGrid;
  readonly park: Rect;
  readonly toMercator: (point: Point) => Point;
  readonly isOpenGround: (cell: number) => boolean;
  readonly year: number;
  readonly state: string;
  readonly detail?: LawnDetail;
};

export const surveyLawns = async ({
  cacheDir,
  grid,
  park,
  toMercator,
  isOpenGround,
  year,
  state,
  detail,
}: LawnSurvey): Promise<Point[][]> => {
  const { min, cell, side } = grid;
  const toCell = (metres: number) => Math.round((metres - min) / cell);
  const window = {
    west: toCell(park.minX),
    south: toCell(park.minY),
    east: toCell(park.maxX),
    north: toCell(park.maxY),
  };
  const toMetres = ([i, j]: Point): Point => [min + i * cell, min + j * cell];
  const [minX, minY] = toMetres([window.west, window.south]);
  const [maxX, maxY] = toMetres([window.east, window.north]);
  const imagery = await readImagery(
    cacheDir,
    mapRect({ minX, minY, maxX, maxY }, toMercator),
    window.east - window.west,
    window.north - window.south,
    year,
    state,
  );
  const cells = lawnCells(grid, window, imagery, isOpenGround);
  console.info(`${String(cells.length)} lawn cells`);
  return lawnOutlines(cells, side, detail).map((ring) => ring.map(toMetres));
};

const toClipping = (polygon: Polygon): Pair[][] =>
  polygon.map((ring) => ring.map(([x, y]): Pair => [x, y]));

const fromClipping = (polygons: MultiPolygon): Polygon[] =>
  polygons
    .map((polygon) => polygon.map((ring) => ring.slice(0, -1)))
    .filter(([shell]) => Math.abs(signedArea(shell ?? [])) >= MIN_SURFACE_AREA);

// `outlines` fill even-odd. `cutOuts` are never lawn; `removed` are neither surface.
export const partitionLawn = (
  land: readonly Polygon[],
  outlines: readonly (readonly Point[])[],
  cutOuts: readonly Polygon[],
  removed: readonly Polygon[],
): { lawn: Polygon[]; rest: Polygon[] } => {
  const [first, ...others] = outlines.map((ring) => [toClipping([ring])]);
  if (first === undefined) throw new Error("No lawn found in the parks");
  const filled = polygonClipping.xor(first, ...others);
  const ground = polygonClipping.difference(
    land.map(toClipping),
    ...removed.map(toClipping),
  );
  const lawn = fromClipping(
    polygonClipping.difference(
      polygonClipping.intersection(ground, filled),
      ...cutOuts.map(toClipping),
    ),
  );
  // Taken from the lawn that is kept, so that a dropped sliver stays paved.
  return {
    lawn,
    rest: fromClipping(
      polygonClipping.difference(ground, ...lawn.map(toClipping)),
    ),
  };
};
