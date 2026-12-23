import { describe, expect, it } from "vitest";

import { atmosphereModel } from "@/gi/atmosphere";
import { cameraBasis, DEFAULT_CAMERA, primaryRayDirection } from "@/gi/camera";
import type { Vec3 } from "@/gi/math";
import { dot, vec3 } from "@/gi/math";
import { buildScene, sunDirection } from "@/gi/scene";
import { DEFAULT_SETTINGS } from "@/gi/settings";
import commonWgsl from "@/gi/shaders/common.wgsl?raw";
import meterWgsl from "@/gi/shaders/meter.wgsl?raw";
import sceneWgsl from "@/gi/shaders/scene.wgsl?raw";
import toneCommonWgsl from "@/gi/shaders/tone-common.wgsl?raw";
import { solarAngles } from "@/gi/sky-model";
import { skyRadianceFromTable, skyTable } from "@/gi/sky-table";
import {
  AUTO_EXPOSURE_KEY,
  AUTO_EXPOSURE_MAX,
  AUTO_EXPOSURE_MIN,
  AUTO_EXPOSURE_TAU_BRIGHTEN,
  AUTO_EXPOSURE_TAU_DARKEN,
  GLARE_NEAR_GAIN,
  GLARE_TEXEL_MAX,
  GLARE_WIDE_GAIN,
  linearToSrgb,
  luminanceOf,
  METER_LUMINANCE_MAX,
  METER_LUMINANCE_MIN,
  type MeterSample,
  smoothExposure,
  srgbToLinear,
  SUN_COS_RADIUS,
  SUN_DISC_MAX,
  SUN_DISC_PROFILE_POWER,
  SUN_SOLID_ANGLE,
  sunDiscProfile,
  targetExposure,
} from "@/gi/tone";
import { TONE_SAMPLE_SLOT } from "@/gi/tone-curve-readback";
import {
  DISPLAY_BLACK,
  DISPLAY_WHITE,
  displayLuminanceOf,
  HISTOGRAM_BINS,
  SCREEN_BLACK,
  SOLAR_ILLUMINANCE_LUX,
  SOLAR_IRRADIANCE_UNITS,
  thresholdAt,
  type ToneCurve,
  toneCurveOf,
  toneMapRgb,
  WORLD_LUMINANCE_FLOOR,
} from "@/gi/tone-map";
import {
  createUniformData,
  SKY_LANES_OFFSET,
  writeSkyAndSun,
} from "@/gi/uniforms";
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
    [sceneWgsl, "SUN_COS_RADIUS", SUN_COS_RADIUS],
    [sceneWgsl, "SUN_SOLID_ANGLE", SUN_SOLID_ANGLE],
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

describe("the true-size sun disc", () => {
  it("spans 0.53 degrees, and its solid angle matches its radius", () => {
    const diameterDeg = (2 * Math.acos(SUN_COS_RADIUS) * 180) / Math.PI;
    expect(diameterDeg).toBeCloseTo(0.53, 2);
    expect(SUN_SOLID_ANGLE).toBeCloseTo(2 * Math.PI * (1 - SUN_COS_RADIUS), 6);
  });
});

const UNIT = SOLAR_ILLUMINANCE_LUX / SOLAR_IRRADIANCE_UNITS;

const curveOf = (radiances: readonly number[]): ToneCurve => {
  const curve = toneCurveOf(
    radiances.map((radiance) => ({ luminance: radiance * UNIT, weight: 1 })),
  );
  if (curve === null) throw new Error("no samples");
  return curve;
};

const displayCode = (radiance: number, curve: ToneCurve): number =>
  Math.round(
    linearToSrgb(
      toneMapRgb([radiance * UNIT, radiance * UNIT, radiance * UNIT], curve)[0],
    ) * 255,
  );

describe("the tone reproduction operator", () => {
  const spread = (lowExponent: number, highExponent: number) =>
    Array.from(
      { length: 2000 },
      (_, i) => 10 ** (lowExponent + ((highExponent - lowExponent) * i) / 1999),
    );

  it("joins the pieces of the threshold fit", () => {
    for (const boundary of [-3.94, -1.44, -0.0184, 1.9]) {
      const below = thresholdAt(10 ** (boundary - 1e-9));
      const above = thresholdAt(10 ** (boundary + 1e-9));
      expect(above / below).toBeCloseTo(1, 1);
    }
  });

  it.each([
    // The third figure is the top of the curve: a night stops short of the white.
    [-3, 0, 29.77],
    [0, 4, DISPLAY_WHITE],
    [2, 8, DISPLAY_WHITE],
  ])(
    "rises monotonically from a dark floor over 1e%d to 1e%d cd/m2",
    (low, high, top) => {
      const curve = curveOf(spread(low, high).map((y) => y / UNIT));
      let previous = 0;
      for (const y of spread(low, high)) {
        const shown = displayLuminanceOf(curve, y);
        expect(shown).toBeGreaterThanOrEqual(previous - 1e-9);
        previous = shown;
      }
      const darkest = displayLuminanceOf(curve, 10 ** low);
      expect(darkest).toBeGreaterThan(SCREEN_BLACK);
      expect(darkest).toBeLessThanOrEqual(DISPLAY_BLACK + 1e-9);
      expect(previous).toBeCloseTo(top, 2);
    },
  );

  it("never shows more contrast than the scene has where the viewer sees it", () => {
    const luminances = [...spread(2, 3), ...spread(2.4, 2.5), ...spread(5, 6)];
    const curve = curveOf(luminances.map((y) => y / UNIT));
    for (const y of [200, 280, 500]) {
      const slope =
        Math.log(
          displayLuminanceOf(curve, y * 1.2) / displayLuminanceOf(curve, y),
        ) / Math.log(1.2);
      const shown = displayLuminanceOf(curve, y);
      const visible = thresholdAt(shown) / shown / (thresholdAt(y) / y);
      expect(slope).toBeLessThan(visible * 1.05);
    }
  });

  it("scales a scene that fits the display without clipping it", () => {
    const curve = curveOf([100 / UNIT, 1000 / UNIT]);
    const ratio =
      displayLuminanceOf(curve, 1000) / displayLuminanceOf(curve, 100);
    expect(ratio).toBeCloseTo(10, 6);
  });

  it.each([
    // Lwa, display cd/m2 of Lwa: 0.2 + scale * Lwa, worked by hand from table 1 and eq. 11 of Krawczyk et al.
    [0.001, 0.449],
    [0.02, 0.961],
  ])("darkens a night of %d cd/m2", (level, shown) => {
    const curve = toneCurveOf([{ luminance: level, weight: 1 }]);
    if (curve === null) throw new Error("no curve");
    expect(displayLuminanceOf(curve, level)).toBeCloseTo(shown, 2);
    const [out] = toneMapRgb([level, level, level], curve);
    expect(out).toBeCloseTo((shown - 0.2) / 124.8, 4);
  });

  it("keeps the ground when the moon's disc comes into view", () => {
    const ground = spread(-2.4, -1.8).map((luminance) => ({
      luminance,
      weight: 1,
    }));
    const without = toneCurveOf(ground);
    const withMoon = toneCurveOf([...ground, { luminance: 120, weight: 1 }]);
    if (without === null || withMoon === null) throw new Error("no curve");
    for (const y of [0.005, 0.01, 0.015]) {
      expect(
        displayLuminanceOf(withMoon, y) / displayLuminanceOf(without, y),
      ).toBeCloseTo(1, 1);
    }
    expect(displayLuminanceOf(withMoon, 120)).toBeCloseTo(DISPLAY_WHITE, 6);
  });

  it("keeps a moonlit surface's colour", () => {
    const curve = toneCurveOf([
      { luminance: 0.001, weight: 1 },
      { luminance: 0.03, weight: 1 },
    ]);
    if (curve === null) throw new Error("no curve");
    const [r, g, b] = toneMapRgb([0.004, 0.012, 0.002], curve);
    expect(g / r).toBeCloseTo(3, 10);
    expect(r / b).toBeCloseTo(2, 10);
  });

  it("shows a moonlit scene darker than the same scene by day", () => {
    const sceneAt = (level: number) =>
      toneCurveOf([
        { luminance: level, weight: 1 },
        { luminance: 4 * level, weight: 1 },
      ]);
    const night = sceneAt(0.01);
    const day = sceneAt(3000);
    if (night === null || day === null) throw new Error("no curve");
    expect(displayLuminanceOf(night, 0.04)).toBeLessThan(
      displayLuminanceOf(day, 12000) / 2,
    );
    expect(displayLuminanceOf(day, 12000)).toBeCloseTo(
      Math.sqrt(DISPLAY_WHITE * DISPLAY_BLACK) * 2,
      6,
    );
  });
});

const codes = (rgb: readonly number[]) =>
  rgb.map((c) => Math.round(linearToSrgb(c) * 255));

const curveOfMeter = (samples: readonly MeterSample[]): ToneCurve => {
  const curve = toneCurveOf(
    samples.map(({ luminance, cosine }) => ({
      luminance: luminance * UNIT,
      weight: cosine ** 3,
    })),
  );
  if (curve === null) throw new Error("no samples");
  return curve;
};

const GRASS = [0.22, 0.38, 0.14] as const;
const HOUR_DAY = 172;

const skyAt = (hour: number) => {
  const angles = solarAngles(HOUR_DAY, hour);
  const toSun = sunDirection(angles.azimuthDeg, angles.elevationDeg);
  const scene = buildScene("outdoor");
  const data = createUniformData();
  const view = new DataView(data);
  writeSkyAndSun(view, scene, {
    ...DEFAULT_SETTINGS,
    sunAzimuthDeg: angles.azimuthDeg,
    sunElevationDeg: angles.elevationDeg,
    moonAgeDays: 0,
  });
  const lane = SKY_LANES_OFFSET + 3 * 16;
  const irradiance = [
    view.getFloat32(lane, true),
    view.getFloat32(lane + 4, true),
    view.getFloat32(lane + 8, true),
  ];
  const table = skyTable(
    atmosphereModel(),
    angles.elevationDeg,
    scene.sun.irradiance,
  );
  const sky = (dir: Vec3): Vec3 => skyRadianceFromTable(table, dir, toSun);
  return { angles, toSun, irradiance, sky };
};

const hourAtElevation = (elevation: number): number => {
  let low = 12;
  let high = 22;
  for (let i = 0; i < 40; i++) {
    const mid = (low + high) / 2;
    if (solarAngles(HOUR_DAY, mid).elevationDeg > elevation) low = mid;
    else high = mid;
  }
  return low;
};

type Frame = {
  readonly ground: readonly number[];
  readonly all: readonly MeterSample[];
};

/**
 * Luminances seen by the default camera over the outdoor scene's open ground
 * (the objects on it are left out): rays that reach the ground quad see it lit
 * by the sun and the sky, the rest see the sky. `ground` is the bottom third.
 */
const frameAt = (hour: number): Frame => {
  const { angles, irradiance, sky } = skyAt(hour);
  const sin = Math.sin((Math.max(angles.elevationDeg, 0) * Math.PI) / 180);
  let hemisphere = 0;
  let weight = 0;
  for (let i = 0; i < 24; i++) {
    for (let j = 0; j < 24; j++) {
      const elevation = ((i + 0.5) / 24) * (Math.PI / 2);
      const azimuth = ((j + 0.5) / 24) * 2 * Math.PI;
      const dir = vec3(
        Math.cos(elevation) * Math.sin(azimuth),
        Math.sin(elevation),
        Math.cos(elevation) * Math.cos(azimuth),
      );
      const radiance = sky(dir);
      const cosine = Math.sin(elevation);
      hemisphere += luminanceOf(radiance.x, radiance.y, radiance.z) * cosine;
      weight += cosine;
    }
  }
  const skyLight = hemisphere / weight;
  const lit = GRASS.map(
    (albedo, channel) =>
      albedo * ((irradiance[channel] ?? 0) * (sin / Math.PI) + skyLight),
  );
  const groundLuminance = luminanceOf(lit[0] ?? 0, lit[1] ?? 0, lit[2] ?? 0);
  const basis = cameraBasis(DEFAULT_CAMERA, 1);
  const GROUND_REACH = 6;
  const all: MeterSample[] = [];
  const ground: number[] = [];
  const grid = 32;
  for (let row = 0; row < grid; row++) {
    for (let column = 0; column < grid; column++) {
      const ndcX = ((column + 0.5) / grid) * 2 - 1;
      const ndcY = 1 - ((row + 0.5) / grid) * 2;
      const dir = primaryRayDirection(basis, ndcX, ndcY);
      const reach =
        dir.y < 0
          ? (basis.pos.y / -dir.y) * Math.hypot(dir.x, dir.z)
          : Infinity;
      const radiance = sky(dir);
      const luminance =
        reach <= GROUND_REACH
          ? groundLuminance
          : luminanceOf(radiance.x, radiance.y, radiance.z);
      all.push({ luminance, cosine: dot(dir, basis.forward) });
      if (row >= (grid * 2) / 3) ground.push(luminance);
    }
  }
  return { ground, all };
};

describe("the low sun seen head on at 18:00", () => {
  const view = () => {
    const { toSun, sky } = skyAt(18);
    const camera = {
      ...DEFAULT_CAMERA,
      yaw: Math.atan2(-toSun.x, -toSun.z),
      pitch: 0,
    };
    const basis = cameraBasis(camera, 4 / 3);
    const GROUND_LUMINANCE = 0.11;
    const grid = 40;
    const samples: MeterSample[] = [];
    const upperSky: Vec3[] = [];
    for (let row = 0; row < grid; row++) {
      for (let column = 0; column < grid; column++) {
        const dir = primaryRayDirection(
          basis,
          ((column + 0.5) / grid) * 2 - 1,
          1 - ((row + 0.5) / grid) * 2,
        );
        const radiance = sky(dir);
        samples.push({
          luminance:
            dir.y < 0
              ? GROUND_LUMINANCE
              : luminanceOf(radiance.x, radiance.y, radiance.z),
          cosine: dot(dir, basis.forward),
        });
        const discCosine = dot(dir, toSun);
        if (row < grid / 2 && dir.y >= 0 && discCosine < SUN_COS_RADIUS)
          upperSky.push(radiance);
      }
    }
    return { samples, upperSky, GROUND_LUMINANCE };
  };

  it("keeps the ground readable and leaves the sky coloured rather than white", () => {
    const { samples, upperSky, GROUND_LUMINANCE } = view();
    const curve = curveOfMeter(samples);
    const ground = displayCode(GROUND_LUMINANCE, curve);
    expect(ground).toBeGreaterThan(0);
    expect(ground).toBeLessThan(190);
    const washed = upperSky.filter((radiance) => {
      const out = codes(
        toneMapRgb(
          [radiance.x * UNIT, radiance.y * UNIT, radiance.z * UNIT],
          curve,
        ),
      );
      return (
        Math.min(...out) >= 230 && Math.max(...out) - Math.min(...out) <= 10
      );
    });
    expect(washed.length / upperSky.length).toBeLessThanOrEqual(0.05);
  });

  it("meters the same exposure when the frame is turned upside down", () => {
    const { samples } = view();
    const grid = 40;
    const flipped = samples.map((sample, index) => {
      const row = Math.floor(index / grid);
      const column = index % grid;
      const mirror = samples[(grid - 1 - row) * grid + column] ?? sample;
      return { luminance: mirror.luminance, cosine: sample.cosine };
    });
    expect(targetExposure(flipped)).toBeCloseTo(
      targetExposure(samples) ?? Number.NaN,
      9,
    );
  });
});

const displayedLuminance = (radiance: number, curve: ToneCurve): number => {
  const code = displayCode(radiance, curve) / 255;
  return srgbToLinear(code);
};

describe("automatic exposure on the outdoor scene", () => {
  const noon = frameAt(12);
  const dusk = frameAt(hourAtElevation(5));

  const meanGround = (frame: Frame, curve: ToneCurve): number =>
    frame.ground.reduce(
      (total, luminance) => total + displayedLuminance(luminance, curve),
      0,
    ) / frame.ground.length;
  const metered = (frame: Frame): ToneCurve => curveOfMeter(frame.all);

  it("premise: one exposure cannot serve both times of day", () => {
    const fixed = curveOf([1e-3, 30]);
    const ratio = meanGround(noon, fixed) / meanGround(dusk, fixed);
    expect(Math.max(ratio, 1 / ratio)).toBeGreaterThan(2);
  });

  it("keeps the ground above the display black at noon and at dusk", () => {
    expect(meanGround(noon, metered(noon))).toBeGreaterThan(0);
    expect(meanGround(dusk, metered(dusk))).toBeGreaterThan(0);
  });

  it("shows a sun disc whose profile falls towards its edge", () => {
    for (const hour of [12, hourAtElevation(5)]) {
      const { irradiance, sky, toSun } = skyAt(hour);
      const frame = frameAt(hour);
      const curve = metered(frame);
      const background = sky(toSun);
      const channels = [background.x, background.y, background.z];
      const code = (radius: number): number[] =>
        channels.map((base, channel) =>
          displayCode(
            base +
              Math.min(
                (irradiance[channel] ?? 0) / SUN_SOLID_ANGLE,
                SUN_DISC_MAX,
              ) *
                sunDiscProfile(radius),
            curve,
          ),
        );
      const lumaCode = (radius: number): number => {
        const [r = 0, g = 0, b = 0] = code(radius);
        return luminanceOf(r, g, b);
      };
      expect(Math.max(...code(0))).toBeLessThanOrEqual(255);
      // At dusk the sky's own glow around the sun is nearly as bright as the
      // disc, so only the noon disc has room for a 5% fall within 0.9 R.
      if (hour === 12) {
        expect(lumaCode(0.9)).toBeLessThanOrEqual(lumaCode(0) * 0.95);
      }
      let previous = Infinity;
      for (let radius = 0; radius <= 1; radius += 0.02) {
        const value = lumaCode(radius);
        expect(value).toBeLessThanOrEqual(previous + 1);
        previous = value;
      }
    }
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
