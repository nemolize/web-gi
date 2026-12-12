export const COAST_CENTER = 0.2;
export const COAST_WIDTH = 0.18;

export const gridLayout = (cells: number, riverFraction: number) => {
  const coastRow = Math.round(cells * (COAST_CENTER + COAST_WIDTH / 2));
  // Reserve at least one interior river vertex even at the minimum river width.
  const riverCells = Math.max(2, Math.round(cells * riverFraction));
  const leftBank = Math.floor((cells - riverCells) / 2);
  return { coastRow, leftBank, rightBank: leftBank + riverCells };
};
