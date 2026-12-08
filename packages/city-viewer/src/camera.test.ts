import { describe, expect, it } from "vitest";

import { viewProjection } from "./camera";

const project = (m: Float32Array, x: number, y: number, z: number): number[] =>
  [0, 1, 2, 3].map(
    (row) =>
      (m[row] ?? 0) * x +
      (m[4 + row] ?? 0) * y +
      (m[8 + row] ?? 0) * z +
      (m[12 + row] ?? 0),
  );

describe("viewProjection", () => {
  it("puts the orbit target at the centre of the screen in front of the eye", () => {
    for (const view of [
      { yaw: 0.35, pitch: 0.55, radius: 30 },
      { yaw: -2, pitch: 1.2, radius: 5 },
    ]) {
      const [x = 0, y = 0, z = 0, w = 0] = project(
        viewProjection(view, 1.5),
        0,
        0,
        0,
      );
      expect(w).toBeCloseTo(view.radius, 4);
      expect(x / w).toBeCloseTo(0, 5);
      expect(y / w).toBeCloseTo(0, 5);
      expect(z / w).toBeGreaterThan(-1);
      expect(z / w).toBeLessThan(1);
    }
  });

  it("maps a point to the right of the target to the right of the screen", () => {
    const view = { yaw: 0, pitch: 0.3, radius: 10 };
    const [x = 0, , , w = 1] = project(viewProjection(view, 1), 1, 0, 0);
    expect(x / w).toBeGreaterThan(0);
  });
});
