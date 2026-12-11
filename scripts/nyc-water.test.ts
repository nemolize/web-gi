import { expect, it } from "vitest";

import type { Polygon } from "./nyc-footprints";
import { signedArea } from "./nyc-footprints";
import { partitionGround } from "./nyc-water";

it("clips water to the scene and preserves an island as land", () => {
  const river: Polygon = [
    [
      [-2, -2],
      [7, -2],
      [7, 12],
      [-2, 12],
    ],
    [
      [2, 2],
      [2, 4],
      [4, 4],
      [4, 2],
    ],
  ];
  const { land, water } = partitionGround(
    { minX: 0, minY: 0, maxX: 10, maxY: 10 },
    [river],
  );
  const area = (polygons: Polygon[]) =>
    polygons.flat().reduce((sum, ring) => sum + signedArea(ring), 0);
  expect(area(water)).toBe(66);
  expect(area(land)).toBe(34);
  expect(land).toHaveLength(2);
  for (const [x, y] of water.flat(2)) {
    expect(x).toBeGreaterThanOrEqual(0);
    expect(x).toBeLessThanOrEqual(7);
    expect(y).toBeGreaterThanOrEqual(0);
    expect(y).toBeLessThanOrEqual(10);
  }
});
