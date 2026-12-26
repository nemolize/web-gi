import { describe, expect, it } from "vitest";

import {
  GLARE_FIRST_SIGMA_DEG,
  GLARE_WEIGHTS,
  glarePlan,
} from "@/gi/glare-plan";

describe("the glare plan", () => {
  it.each([
    [720, 35],
    [540, 10],
    [2160, 35],
  ])(
    "widens to Gaussians an octave apart on %d rows at %d degrees",
    (height, fovDeg) => {
      const tanHalfFov = Math.tan((fovDeg * Math.PI) / 360);
      const { passes } = glarePlan(height, tanHalfFov);
      const firstPixels =
        (height / (2 * tanHalfFov)) *
        Math.tan((GLARE_FIRST_SIGMA_DEG * Math.PI) / 180);
      let variance = 0;
      let level = 0;
      for (const [i, blur] of passes.entries()) {
        if (blur.level !== level) variance = 0.25;
        level = blur.level;
        variance += blur.sigma * blur.sigma;
        expect(Math.sqrt(variance) * 2 ** level).toBeCloseTo(
          firstPixels * 2 ** i,
          9,
        );
      }
    },
  );

  it("scatters 1% of the light in all", () => {
    expect(GLARE_WEIGHTS.reduce((sum, weight) => sum + weight, 0)).toBeCloseTo(
      0.01,
      12,
    );
  });

  it("blurs at the half size at least", () => {
    expect(glarePlan(100, 1).level).toBe(1);
  });
});
