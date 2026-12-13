import { expect, it } from "vitest";

import {
  addPoint,
  heightGrid,
  HIGH_VEGETATION,
  MEDIUM_VEGETATION,
} from "./lidar-grid";
import { findTrees } from "./lidar-trees";

const OPTIONS = { minHeight: 3, maxHeight: 25, spacing: 6, minCover: 0.6 };

const planted = (
  spots: readonly (readonly [number, number, number, number])[],
) => {
  const grid = heightGrid(20, 1);
  for (const [west, south, size, height] of spots) {
    for (let y = south; y < south + size; y++) {
      for (let x = west; x < west + size; x++) {
        addPoint(grid, x + 0.5, y + 0.5, height, MEDIUM_VEGETATION);
      }
    }
  }
  return grid;
};

it("keeps the taller of two crowns closer than the spacing", () => {
  const grid = planted([
    [0, 0, 5, 8],
    [2, 0, 5, 9],
    [-15, 0, 5, 7],
  ]);
  const trees = findTrees(grid, OPTIONS, () => true);
  expect(trees.map(({ height }) => height)).toEqual([9, 7]);
});

it("counts high vegetation as canopy too", () => {
  const grid = heightGrid(20, 1);
  for (let y = 0; y < 5; y++) {
    for (let x = 0; x < 5; x++) {
      addPoint(grid, x + 0.5, y + 0.5, 8, HIGH_VEGETATION);
    }
  }
  expect(findTrees(grid, OPTIONS, () => true)).toHaveLength(1);
});

it("plants nothing on a thin lattice or where it is not allowed", () => {
  const grid = planted([[0, 0, 5, 8]]);
  for (let x = -18; x < -2; x++) {
    addPoint(grid, x + 0.5, 10.5, 12, MEDIUM_VEGETATION);
  }
  expect(findTrees(grid, OPTIONS, () => true)).toHaveLength(1);
  expect(findTrees(grid, OPTIONS, (x) => x < 0)).toHaveLength(0);
});
