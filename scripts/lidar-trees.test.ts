import { expect, it } from "vitest";

import {
  addPoint,
  heightGrid,
  HIGH_VEGETATION,
  MEDIUM_VEGETATION,
} from "./lidar-grid";
import { canopyLayers, findTrees } from "./lidar-trees";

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

it("closes a crown of outward faces that reaches the tree's height", () => {
  const layers = canopyLayers({ x: 3, y: -4, height: 10, radius: 2 }, 7);
  expect(layers).toHaveLength(20);
  const heights: number[] = [];
  for (const { material, triangle } of layers) {
    expect(material).toBe(7);
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = triangle.corners;
    heights.push(az, bz, cz);
    const u = [bx - ax, by - ay, bz - az] as const;
    const v = [cx - ax, cy - ay, cz - az] as const;
    const normal = [
      u[1] * v[2] - u[2] * v[1],
      u[2] * v[0] - u[0] * v[2],
      u[0] * v[1] - u[1] * v[0],
    ] as const;
    const out = [
      (ax + bx + cx) / 3 - 3,
      (ay + by + cy) / 3 + 4,
      (az + bz + cz) / 3 - 6,
    ] as const;
    expect(
      normal[0] * out[0] + normal[1] * out[1] + normal[2] * out[2],
    ).toBeGreaterThan(0);
  }
  expect(Math.max(...heights)).toBeCloseTo(10);
  expect(Math.min(...heights)).toBeCloseTo(2);
});
