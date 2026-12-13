import { expect, it } from "vitest";

import {
  addPoint,
  BUILDING,
  GROUND,
  heightGrid,
  HIGH_VEGETATION,
  segment,
  UNCLASSIFIED,
} from "./lidar-grid";

const OPTIONS = {
  minHeight: 4,
  tierStep: 4,
  minCells: 4,
  edgeTolerance: 4,
};

const block = (
  grid: ReturnType<typeof heightGrid>,
  [west, south, east, north]: readonly [number, number, number, number],
  height: number,
  classification: number,
) => {
  for (let y = south; y < north; y++) {
    for (let x = west; x < east; x++) {
      addPoint(
        grid,
        grid.min + x + 0.5,
        grid.min + y + 0.5,
        height,
        classification,
      );
    }
  }
};

it("takes unclassified and building returns as roofs and ignores the rest", () => {
  const grid = heightGrid(10, 1);
  block(grid, [0, 0, 4, 4], 300, UNCLASSIFIED);
  block(grid, [8, 0, 12, 4], 20, BUILDING);
  block(grid, [0, 8, 4, 12], 20, GROUND);
  block(grid, [8, 8, 12, 12], 20, HIGH_VEGETATION);
  block(grid, [14, 14, 18, 18], 2, BUILDING);
  const { regions } = segment(grid, OPTIONS);
  expect(regions.map(({ height, cells }) => [height, cells.length])).toEqual([
    [300, 16],
    [20, 16],
  ]);
});

it("completes a roof edge that the survey classed as vegetation", () => {
  const grid = heightGrid(10, 1);
  block(grid, [4, 4, 8, 8], 20, BUILDING);
  block(grid, [8, 4, 9, 8], 21, HIGH_VEGETATION);
  block(grid, [3, 4, 4, 8], 9, HIGH_VEGETATION);
  const { regions } = segment(grid, OPTIONS);
  expect(regions).toHaveLength(1);
  expect(regions[0]?.cells).toHaveLength(20);
});

it("splits tiers, merges roof clutter and drops lone clutter", () => {
  const grid = heightGrid(10, 1);
  block(grid, [2, 2, 8, 8], 20, BUILDING);
  block(grid, [8, 2, 14, 8], 60, BUILDING);
  block(grid, [3, 3, 4, 4], 29, BUILDING);
  block(grid, [17, 17, 18, 18], 30, UNCLASSIFIED);
  const { regions, labels, dropped } = segment(grid, OPTIONS);
  expect(regions.map(({ height }) => height)).toEqual([20, 60]);
  expect(labels[3 * grid.side + 3]).toBe(0);
  expect(labels[17 * grid.side + 17]).toBe(-1);
  expect(dropped).toBe(1);
});
