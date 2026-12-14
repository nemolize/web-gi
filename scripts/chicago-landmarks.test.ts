import { expect, it } from "vitest";

import { deckPath, discardReplacedReturns, pools } from "./chicago-landmarks";
import { heightGrid } from "./lidar-grid";

it("brings both ends of the bridge down to the ground", () => {
  const path = deckPath();

  expect(path[0]?.[2]).toBeCloseTo(0.3);
  expect(path.at(-1)?.[2]).toBeCloseTo(0.3);
  expect(Math.max(...path.map(([, , z]) => z))).toBeGreaterThan(5);
});

it("discards the survey under a fountain tower, and only there", () => {
  const grid = heightGrid(500, 1);
  grid.roof.fill(10);
  const cellAt = (x: number, y: number) =>
    Math.floor(y - grid.min) * grid.side + Math.floor(x - grid.min);

  discardReplacedReturns(grid);

  expect(grid.roof[cellAt(-271, -365)]).toBe(-Infinity);
  expect(grid.roof[cellAt(-271, -391)]).toBe(10);
  expect(pools).toHaveLength(1);
});
