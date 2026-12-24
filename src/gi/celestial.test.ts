import { describe, expect, it } from "vitest";

import { MOON_DISC, SUN_DISC } from "@/gi/celestial";
import sceneMoonWgsl from "@/gi/shaders/scene-moon.wgsl?raw";
import sceneSkyWgsl from "@/gi/shaders/scene-sky.wgsl?raw";
import { wgslConstant } from "@/gi/wgsl-constant.test-helper";

describe("the true-size discs", () => {
  it.each([
    [sceneSkyWgsl, "SUN_COS_RADIUS", SUN_DISC.cosRadius],
    [sceneSkyWgsl, "SUN_SOLID_ANGLE", SUN_DISC.solidAngle],
    [sceneMoonWgsl, "MOON_COS_RADIUS", MOON_DISC.cosRadius],
  ])(
    "the shader's copy matches the derived value: %#",
    (source, name, value) => {
      expect(Math.fround(wgslConstant(source, name))).toBe(Math.fround(value));
    },
  );

  it("span the sizes the radii and mean distances give", () => {
    const diameterDeg = ({ angularRadius }: typeof SUN_DISC) =>
      (2 * angularRadius * 180) / Math.PI;
    expect(diameterDeg(SUN_DISC)).toBeCloseTo(0.533, 3);
    expect(diameterDeg(MOON_DISC)).toBeCloseTo(0.518, 3);
  });
});
