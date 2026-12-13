import { expect, it } from "vitest";

import { canopyLayers } from "./crown-mesh";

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
