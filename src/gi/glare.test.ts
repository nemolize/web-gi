import { describe, expect, it } from "vitest";

import { GLARE_FIRST_SIGMA_DEG, glarePlan } from "@/gi/glare";

describe("the glare plan", () => {
  it.each([
    [720, 35],
    [540, 10],
    [2160, 35],
  ])(
    "widens to Gaussians an octave apart on %d rows at %d degrees",
    (height, fovDeg) => {
      const tanHalfFov = Math.tan((fovDeg * Math.PI) / 360);
      const { level, sigmas } = glarePlan(height, tanHalfFov);
      const first =
        ((height / (2 * tanHalfFov)) *
          Math.tan((GLARE_FIRST_SIGMA_DEG * Math.PI) / 180)) /
        2 ** level;
      let variance = 0.25;
      for (const [i, sigma] of sigmas.entries()) {
        variance += sigma * sigma;
        expect(Math.sqrt(variance)).toBeCloseTo(first * 2 ** i, 9);
      }
    },
  );

  it("blurs at the half size at least", () => {
    expect(glarePlan(100, 1).level).toBe(1);
  });
});
