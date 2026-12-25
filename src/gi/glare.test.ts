import { describe, expect, it } from "vitest";

import { GLARE_FIRST_SIGMA_DEG, glarePlan } from "@/gi/glare";

describe("the glare plan", () => {
  it.each([
    [720, 35],
    [540, 10],
    [2160, 35],
    [720, 90],
  ])(
    "keeps the narrowest Gaussian at its angle on %d rows at %d degrees",
    (height, fovDeg) => {
      const tanHalfFov = Math.tan((fovDeg * Math.PI) / 360);
      const { base, sigma } = glarePlan(height, tanHalfFov);
      const pixelsPerRadian = height / (2 * tanHalfFov);
      expect(Math.atan((sigma * 2 ** base) / pixelsPerRadian)).toBeCloseTo(
        (GLARE_FIRST_SIGMA_DEG * Math.PI) / 180,
        9,
      );
    },
  );

  it("starts at the half-size level at least", () => {
    expect(glarePlan(100, 1).base).toBe(1);
  });
});
