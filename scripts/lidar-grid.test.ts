import { expect, it } from "vitest";

import {
  addPoint,
  BRIDGE_DECK,
  BUILDING,
  GROUND,
  groupBuildings,
  heightGrid,
  HIGH_VEGETATION,
  mostlyOnWater,
  segment,
  UNCLASSIFIED,
  underlapped,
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

it("leaves out what stands low over a deck, wider than the deck seen", () => {
  const grid = heightGrid(20, 1);
  block(grid, [2, 2, 30, 18], 11, UNCLASSIFIED);
  for (const x of [8, 16, 24]) block(grid, [x, 10, x + 1, 11], 6, BRIDGE_DECK);
  block(grid, [2, 24, 12, 34], 24, BUILDING);
  block(grid, [12, 24, 13, 34], 6, BRIDGE_DECK);
  const { regions, elevatedCells } = segment(grid, OPTIONS);
  expect(elevatedCells).toBeGreaterThan(200);
  expect(regions.some(({ height }) => height === 24)).toBe(true);
  expect(regions.find(({ height }) => height === 24)?.cells.length).toBe(100);
});

it("joins touching tiers into one building and notes a clipped one", () => {
  const grid = heightGrid(10, 1);
  block(grid, [2, 2, 8, 8], 20, BUILDING);
  block(grid, [8, 2, 14, 8], 60, BUILDING);
  block(grid, [16, 2, 20, 8], 20, BUILDING);
  const segmentation = segment(grid, OPTIONS);
  const buildings = groupBuildings(segmentation, grid.side, () => true);
  expect(buildings.map(({ regions, clipped }) => [regions, clipped])).toEqual([
    [[0, 1], false],
    [[2], true],
  ]);
  expect(buildings[0]?.bounds).toEqual({
    west: 2,
    east: 14,
    south: 2,
    north: 8,
  });
  expect(
    groupBuildings(segmentation, grid.side, (i) => i !== 1)[0]?.regions,
  ).toEqual([0]);
});

it("runs a lower roof under the taller tier beside it", () => {
  const grid = heightGrid(10, 1);
  block(grid, [2, 2, 8, 8], 20, BUILDING);
  block(grid, [8, 2, 14, 8], 60, BUILDING);
  const segmentation = segment(grid, OPTIONS);
  const [building] = groupBuildings(segmentation, grid.side, () => true);
  if (building === undefined) throw new Error("No building");
  expect(underlapped(segmentation, grid.side, 0, building)).toHaveLength(48);
  expect(underlapped(segmentation, grid.side, 1, building)).toHaveLength(36);
});

it("keeps a building with one tier over water and drops one mostly afloat", () => {
  const grid = heightGrid(10, 1);
  block(grid, [2, 2, 12, 8], 60, BUILDING);
  block(grid, [12, 2, 14, 8], 20, BUILDING);
  const segmentation = segment(grid, OPTIONS);
  const [building] = groupBuildings(segmentation, grid.side, () => true);
  if (building === undefined) throw new Error("No building");
  expect(mostlyOnWater(segmentation, building, (i) => i === 1)).toBe(false);
  expect(mostlyOnWater(segmentation, building, (i) => i === 0)).toBe(true);
});
