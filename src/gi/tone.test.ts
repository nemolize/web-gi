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
import { solarAngles } from "@/gi/sky-model";
import { skyRadianceFromTable, skyTable } from "@/gi/sky-table";
import {
  AUTO_EXPOSURE_KEY,
  AUTO_EXPOSURE_MAX,
  AUTO_EXPOSURE_MIN,
  AUTO_EXPOSURE_TAU_BRIGHTEN,
  AUTO_EXPOSURE_TAU_DARKEN,
  displayCode,
  FLARE_FULL_LUMINANCE,
  flareBrightness,
  GLARE_NEAR_GAIN,
  GLARE_TEXEL_MAX,
  GLARE_THRESHOLD,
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
  TONE_RESPONSE_EXPONENT,
  toneCurve,
  toneCurveRgb,
} from "@/gi/tone";
import {
  createUniformData,
  SKY_LANES_OFFSET,
  writeSkyAndSun,
} from "@/gi/uniforms";
import { wgslConstant } from "@/gi/wgsl-constant.test-helper";

describe("the WGSL constants the CPU mirror pins", () => {
  it.each([
    [commonWgsl, "AUTO_EXPOSURE_KEY", AUTO_EXPOSURE_KEY],
    [commonWgsl, "TONE_RESPONSE_EXPONENT", TONE_RESPONSE_EXPONENT],
    [meterWgsl, "AUTO_EXPOSURE_MIN", AUTO_EXPOSURE_MIN],
    [meterWgsl, "AUTO_EXPOSURE_MAX", AUTO_EXPOSURE_MAX],
    [meterWgsl, "AUTO_EXPOSURE_TAU_BRIGHTEN", AUTO_EXPOSURE_TAU_BRIGHTEN],
    [meterWgsl, "AUTO_EXPOSURE_TAU_DARKEN", AUTO_EXPOSURE_TAU_DARKEN],
    [meterWgsl, "METER_LUMINANCE_MIN", METER_LUMINANCE_MIN],
    [meterWgsl, "METER_LUMINANCE_MAX", METER_LUMINANCE_MAX],
    [commonWgsl, "GLARE_THRESHOLD", GLARE_THRESHOLD],
    [commonWgsl, "FLARE_FULL_LUMINANCE", FLARE_FULL_LUMINANCE],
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

describe("the display curve", () => {
  it("responds by half at the adaptation key and never saturates", () => {
    expect(toneCurve(AUTO_EXPOSURE_KEY)).toBeCloseTo(0.5, 12);
    expect(toneCurve(0)).toBe(0);
    expect(toneCurve(-1)).toBe(0);
    for (const exponent of [2, 4, 6]) {
      expect(toneCurve(10 ** exponent)).toBeLessThan(1);
    }
  });

  it("rises strictly", () => {
    let previous = -1;
    for (let exponent = -4; exponent <= 6; exponent += 0.05) {
      const value = toneCurve(10 ** exponent);
      expect(value).toBeGreaterThan(previous);
      previous = value;
    }
  });

  it("is symmetric about the key in log luminance", () => {
    for (const ratio of [0.01, 0.2, 3, 50]) {
      const up = toneCurve(AUTO_EXPOSURE_KEY * ratio);
      const down = toneCurve(AUTO_EXPOSURE_KEY / ratio);
      expect(up + down).toBeCloseTo(1, 12);
    }
  });

  it("shows the luminance the response gives and keeps the channel ratios", () => {
    for (const rgb of [
      [0.05, 0.12, 0.02],
      [0.3, 0.2, 0.1],
      [0.01, 0.02, 0.08],
    ] as const) {
      const out = toneCurveRgb(rgb);
      const y = lumaOf(rgb);
      expect(lumaOf(out)).toBeCloseTo(toneCurve(y), 12);
      expect(out[0] / out[1]).toBeCloseTo(rgb[0] / rgb[1], 9);
      expect(out[2] / out[1]).toBeCloseTo(rgb[2] / rgb[1], 9);
    }
  });

  it("maps greys exactly as the scalar response and zero to zero", () => {
    for (const v of [0.001, 0.18, 2, 500]) {
      for (const c of toneCurveRgb([v, v, v])) {
        expect(c).toBeCloseTo(toneCurve(v), 12);
      }
    }
    expect(toneCurveRgb([0, 0, 0])).toEqual([0, 0, 0]);
  });

  it("pulls an out-of-range channel toward grey of equal luminance, never past white", () => {
    const rgb = [0.01, 0.02, 3] as const;
    const out = toneCurveRgb(rgb);
    expect(Math.max(...out)).toBeLessThanOrEqual(1 + 1e-12);
    expect(Math.min(...out)).toBeGreaterThanOrEqual(0);
    expect(lumaOf(out)).toBeCloseTo(toneCurve(lumaOf(rgb)), 12);
  });

  it("keeps a coloured sky coloured", () => {
    const sky = [3.619, 2.718, 1.167].map((c) => c * AUTO_EXPOSURE_KEY);
    const shown = codes(toneCurveRgb([sky[0] ?? 0, sky[1] ?? 0, sky[2] ?? 0]));
    expect(redOverBlue(shown)).toBeGreaterThan(40);
  });
});

const lumaOf = (c: readonly number[]): number =>
  luminanceOf(c[0] ?? 0, c[1] ?? 0, c[2] ?? 0);

const codes = (rgb: readonly number[]) =>
  rgb.map((c) => Math.round(linearToSrgb(c) * 255));

const redOverBlue = ([r, , b]: readonly number[]): number =>
  (r ?? 0) - (b ?? 0);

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
    const exposure = targetExposure(samples) ?? Number.NaN;
    const ground = displayCode(GROUND_LUMINANCE, exposure);
    expect(ground).toBeGreaterThan(130);
    expect(ground).toBeLessThan(190);
    const washed = upperSky.filter((radiance) => {
      const out = codes(
        toneCurveRgb([
          radiance.x * exposure,
          radiance.y * exposure,
          radiance.z * exposure,
        ]),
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

const displayedLuminance = (radiance: number, exposure: number): number => {
  const code = displayCode(radiance, exposure) / 255;
  return srgbToLinear(code);
};

describe("lens flare strength", () => {
  it("is full for the noon sun at its metered exposure and a fraction for the full moon at the gain ceiling", () => {
    const noon = skyAt(12);
    const noonStrength = flareBrightness(
      luminanceOf(
        noon.irradiance[0] ?? 0,
        noon.irradiance[1] ?? 0,
        noon.irradiance[2] ?? 0,
      ),
      targetExposure(frameAt(12).all) ?? Number.NaN,
    );
    expect(noonStrength).toBe(1);
    const moonIrradiance = 7 * 10 ** -5.6;
    const moon = flareBrightness(moonIrradiance, AUTO_EXPOSURE_MAX);
    expect(moon).toBeGreaterThan(0);
    expect(moon).toBeLessThan(0.5);
  });
});

describe("automatic exposure on the outdoor scene", () => {
  const noon = frameAt(12);
  const dusk = frameAt(hourAtElevation(5));

  const meanGround = (frame: Frame, exposure: number): number =>
    frame.ground.reduce(
      (total, luminance) => total + displayedLuminance(luminance, exposure),
      0,
    ) / frame.ground.length;
  const metered = (frame: Frame): number =>
    targetExposure(frame.all) ?? Number.NaN;

  it("premise: one exposure cannot serve both times of day", () => {
    const ratio = meanGround(noon, 1) / meanGround(dusk, 1);
    expect(Math.max(ratio, 1 / ratio)).toBeGreaterThan(2);
  });

  it("keeps the ground within a factor of two between noon and dusk", () => {
    const ratio =
      meanGround(noon, metered(noon)) / meanGround(dusk, metered(dusk));
    expect(ratio).toBeLessThan(2);
    expect(ratio).toBeGreaterThan(0.5);
  });

  it("shows a sun disc whose profile falls towards its edge", () => {
    for (const hour of [12, hourAtElevation(5)]) {
      const { irradiance, sky, toSun } = skyAt(hour);
      const frame = frameAt(hour);
      const exposure = metered(frame);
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
            exposure,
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
