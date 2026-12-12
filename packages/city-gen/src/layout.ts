import { DEFAULT_OPTIONS } from "./options";

export const COAST_CENTER = 0.2;
export const COAST_WIDTH = 0.18;

export const gridLayout = (cells: number, riverFraction: number) => {
  const coastRow = Math.round(cells * (COAST_CENTER + COAST_WIDTH / 2));
  // Reserve at least one interior river vertex even at the minimum river width.
  const riverCells = Math.max(2, Math.round(cells * riverFraction));
  const leftBank = Math.floor((cells - riverCells) / 2);
  return { coastRow, leftBank, rightBank: leftBank + riverCells };
};

/** Land and river bed, the river surface, then one strip each of sea and sea floor. */
export const meshTriangleCount = ({
  cells,
  coastRow,
  leftBank,
  rightBank,
}: {
  readonly cells: number;
  readonly coastRow: number;
  readonly leftBank: number;
  readonly rightBank: number;
}): number =>
  2 * ((cells + rightBank - leftBank) * (cells - coastRow) + 2 * cells);

export const triangleCountFor = ({
  cells,
  riverWidth,
  width = DEFAULT_OPTIONS.width,
}: {
  readonly cells: number;
  readonly riverWidth: number;
  readonly width?: number;
}): number =>
  meshTriangleCount({ cells, ...gridLayout(cells, riverWidth / width) });
