import { type OrbitCamera } from "@web-gi/camera";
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

const camera = (overrides: Partial<OrbitCamera>): OrbitCamera => ({
  target: { x: 0, y: 0, z: 0 },
  radius: 10,
  yaw: 0,
  pitch: 0.3,
  fovY: 0.7,
  ...overrides,
});

describe("viewProjection", () => {
  it("puts the orbit target at the centre of the screen in front of the eye", () => {
    for (const view of [
      camera({ yaw: 0.35, pitch: 0.55, radius: 30 }),
      camera({ target: { x: 1, y: 2, z: 3 }, yaw: -2, pitch: 1.2, radius: 5 }),
    ]) {
      const { x, y, z } = view.target;
      const [cx = 0, cy = 0, cz = 0, w = 0] = project(
        viewProjection(view, 1.5),
        x,
        y,
        z,
      );
      expect(w).toBeCloseTo(view.radius, 4);
      expect(cx / w).toBeCloseTo(0, 5);
      expect(cy / w).toBeCloseTo(0, 5);
      expect(cz / w).toBeGreaterThan(-1);
      expect(cz / w).toBeLessThan(1);
    }
  });

  it("maps a point to the right of the target to the right of the screen", () => {
    const [x = 0, , , w = 1] = project(
      viewProjection(camera({ yaw: 0 }), 1),
      1,
      0,
      0,
    );
    expect(x / w).toBeGreaterThan(0);
  });
});
