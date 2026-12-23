import { describe, expect, it } from "vitest";

import { MOON_DISC, SUN_DISC } from "@/gi/celestial";
import { TONE_SAMPLE_SLOT } from "@/gi/exposure-readback";
import commonWgsl from "@/gi/shaders/common.wgsl?raw";
import meterWgsl from "@/gi/shaders/meter.wgsl?raw";
import sceneWgsl from "@/gi/shaders/scene.wgsl?raw";
import sceneMoonWgsl from "@/gi/shaders/scene-moon.wgsl?raw";
import toneCommonWgsl from "@/gi/shaders/tone-common.wgsl?raw";
import {
  AUTO_EXPOSURE_KEY,
  AUTO_EXPOSURE_MAX,
  AUTO_EXPOSURE_MIN,
  AUTO_EXPOSURE_TAU_BRIGHTEN,
  AUTO_EXPOSURE_TAU_DARKEN,
  GLARE_NEAR_GAIN,
  GLARE_TEXEL_MAX,
  GLARE_WIDE_GAIN,
  METER_LUMINANCE_MAX,
  METER_LUMINANCE_MIN,
  smoothExposure,
  SUN_DISC_MAX,
  SUN_DISC_PROFILE_POWER,
  sunDiscProfile,
  targetExposure,
} from "@/gi/tone";
import {
  DISPLAY_BLACK,
  DISPLAY_WHITE,
  HISTOGRAM_BINS,
  SCREEN_BLACK,
  SOLAR_ILLUMINANCE_LUX,
  SOLAR_IRRADIANCE_UNITS,
  WORLD_LUMINANCE_FLOOR,
} from "@/gi/tone-map";
import { wgslConstant } from "@/gi/wgsl-constant.test-helper";

describe("the WGSL constants the CPU mirror pins", () => {
  it.each([
    [commonWgsl, "AUTO_EXPOSURE_KEY", AUTO_EXPOSURE_KEY],
    [toneCommonWgsl, "SOLAR_ILLUMINANCE_LUX", SOLAR_ILLUMINANCE_LUX],
    [toneCommonWgsl, "SOLAR_IRRADIANCE_UNITS", SOLAR_IRRADIANCE_UNITS],
    [toneCommonWgsl, "DISPLAY_WHITE", DISPLAY_WHITE],
    [toneCommonWgsl, "DISPLAY_BLACK", DISPLAY_BLACK],
    [toneCommonWgsl, "SCREEN_BLACK", SCREEN_BLACK],
    [toneCommonWgsl, "HISTOGRAM_BINS", HISTOGRAM_BINS],
    [toneCommonWgsl, "WORLD_LUMINANCE_FLOOR", WORLD_LUMINANCE_FLOOR],
    [meterWgsl, "TONE_SAMPLE_SLOT", TONE_SAMPLE_SLOT],
    [meterWgsl, "AUTO_EXPOSURE_MIN", AUTO_EXPOSURE_MIN],
    [meterWgsl, "AUTO_EXPOSURE_MAX", AUTO_EXPOSURE_MAX],
    [meterWgsl, "AUTO_EXPOSURE_TAU_BRIGHTEN", AUTO_EXPOSURE_TAU_BRIGHTEN],
    [meterWgsl, "AUTO_EXPOSURE_TAU_DARKEN", AUTO_EXPOSURE_TAU_DARKEN],
    [meterWgsl, "METER_LUMINANCE_MIN", METER_LUMINANCE_MIN],
    [meterWgsl, "METER_LUMINANCE_MAX", METER_LUMINANCE_MAX],
    [commonWgsl, "GLARE_NEAR_GAIN", GLARE_NEAR_GAIN],
    [commonWgsl, "GLARE_WIDE_GAIN", GLARE_WIDE_GAIN],
    [commonWgsl, "GLARE_TEXEL_MAX", GLARE_TEXEL_MAX],
    [sceneWgsl, "SUN_DISC_MAX", SUN_DISC_MAX],
    [sceneWgsl, "SUN_DISC_PROFILE_POWER", SUN_DISC_PROFILE_POWER],
  ])("%#: %s", (source, name, value) => {
    expect(wgslConstant(source, name)).toBe(value);
  });
});

describe("the sun disc profile", () => {
  it("never exceeds the flat disc, so the radiance cap still bounds the half-float target", () => {
    expect(sunDiscProfile(0)).toBe(1);
    expect(sunDiscProfile(1)).toBe(0);
    expect(SUN_DISC_MAX).toBeLessThan(65504);
  });
});

describe("the true-size discs", () => {
  it.each([
    [sceneWgsl, "SUN_COS_RADIUS", SUN_DISC.cosRadius],
    [sceneWgsl, "SUN_SOLID_ANGLE", SUN_DISC.solidAngle],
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

describe("exposure smoothing and guards", () => {
  it("snaps on the first metered frame and then approaches the target in log space", () => {
    expect(smoothExposure(null, 4, 1 / 60)).toBe(4);
    const next = smoothExposure(1, 4, 1 / 60);
    expect(next).toBeGreaterThan(1);
    expect(next).toBeLessThan(4);
    expect(Math.log(next)).toBeCloseTo(
      Math.log(4) * (1 - Math.exp(-1 / 60 / AUTO_EXPOSURE_TAU_DARKEN)),
      9,
    );
  });

  it("reaches the same exposure after the same time at any frame rate", () => {
    const run = (fps: number): number => {
      let exposure = 1;
      for (let i = 0; i < fps * 2; i++) {
        exposure = smoothExposure(exposure, 0.05, 1 / fps);
      }
      return exposure;
    };
    expect(run(30)).toBeCloseTo(run(144), 9);
    expect(run(60)).toBeCloseTo(
      Math.exp(
        Math.log(0.05) * (1 - Math.exp(-2 / AUTO_EXPOSURE_TAU_BRIGHTEN)),
      ),
      9,
    );
  });

  it("adapts to a brighter scene faster than to a darker one", () => {
    const gap = (to: number): number =>
      Math.abs(Math.log(smoothExposure(1, to, 0.5)) / Math.log(to));
    expect(gap(0.1)).toBeGreaterThan(gap(10));
  });

  it("settles to the target and does not flicker on a steady frame", () => {
    let exposure: number | null = null;
    const history: number[] = [];
    for (let frame = 0; frame < 200; frame++) {
      exposure = smoothExposure(
        exposure,
        targetExposure(
          [0.05, 0.1, 0.2].map((luminance, i) => ({
            luminance,
            cosine: 1 - i * 0.1,
          })),
        ),
        1 / 60,
      );
      history.push(exposure ?? Number.NaN);
    }
    expect(Math.max(...history) - Math.min(...history)).toBeLessThan(1e-9);
  });

  it("leaves pixels with no signal out of the meter, so a black patch does not over-expose the lit rest", () => {
    const lit = [0.1, 0.2, 0.15].map((luminance, i) => ({
      luminance,
      cosine: 0.9 - i * 0.1,
    }));
    const withBlackFloor = [
      ...lit,
      ...[0, 0, 0, 0].map((luminance) => ({ luminance, cosine: 0.9 })),
    ];
    expect(targetExposure(withBlackFloor)).toBe(targetExposure(lit));
  });

  it("holds the previous exposure on frames with no signal", () => {
    for (const luminances of [
      [0, 0, 0],
      [Number.NaN, Infinity, 0],
      [METER_LUMINANCE_MIN * 0.99],
      [],
    ]) {
      const target = targetExposure(
        luminances.map((luminance) => ({ luminance, cosine: 0.9 })),
      );
      expect(target).toBeNull();
      expect(smoothExposure(2.5, target, 1 / 60)).toBe(2.5);
      expect(smoothExposure(null, target, 1 / 60)).toBeNull();
    }
  });
});
