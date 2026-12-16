import { expect, it } from "vitest";

import { deckPath, millenniumPark } from "./chicago-landmarks";
import { heightGrid } from "./lidar-grid";
import { polygonHas } from "./lidar-outline";

it("brings both ends of the bridge down to the ground", () => {
  const path = deckPath();

  expect(path[0]?.[2]).toBeCloseTo(0.3);
  expect(path.at(-1)?.[2]).toBeCloseTo(0.3);
  expect(Math.max(...path.map(([, , z]) => z))).toBeGreaterThan(5);
});

it("discards the survey under the towers and the bandshell, not the pool", () => {
  const grid = heightGrid(500, 1);
  grid.roof.fill(10);
  const cellAt = (x: number, y: number) =>
    Math.floor(y - grid.min) * grid.side + Math.floor(x - grid.min);

  millenniumPark([0, 0]).discardReplacedReturns(grid);

  expect(grid.roof[cellAt(-271, -365)]).toBe(-Infinity);
  expect(grid.roof[cellAt(-117, -185)]).toBe(-Infinity);
  expect(grid.roof[cellAt(-271, -391)]).toBe(10);
});

it("moves every plan and shape with the frame it was traced in", () => {
  const materials = { steel: 0, walkway: 1, glass: 2 };
  const home = millenniumPark([0, 0]);
  const away = millenniumPark([1000, -500]);
  const [x, y] = [-271, -391] as const;

  expect(away.pools.some((pool) => polygonHas(pool, [x + 1000, y - 500]))).toBe(
    true,
  );
  expect(away.bridgeFootprint[0]?.[0]?.[0]?.[0]).toBeCloseTo(
    (home.bridgeFootprint[0]?.[0]?.[0]?.[0] ?? 0) + 1000,
  );
  expect(away.layers(materials)[0]?.triangle.corners[1]).toBeCloseTo(
    (home.layers(materials)[0]?.triangle.corners[1] ?? 0) - 500,
  );
});
