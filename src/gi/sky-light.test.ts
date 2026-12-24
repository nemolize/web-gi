import { describe, expect, it } from "vitest";

import { atmosphereModel, irradianceAtGround } from "@/gi/atmosphere";
import { MOON_DISC, SUN_DISC } from "@/gi/celestial";
import type { Vec3 } from "@/gi/math";
import { scale } from "@/gi/math";
import { FULL_MOON_AGE_DAYS, moonIrradianceScale } from "@/gi/moon";
import { buildScene } from "@/gi/scene";
import { DEFAULT_SETTINGS, sunTimePatch } from "@/gi/settings";
import { skyLight } from "@/gi/sky-light";
import { SKY_LUT_TEXELS, skyTable } from "@/gi/sky-table";
import { luminanceOf } from "@/gi/tone";
import {
  createUniformData,
  MOON_LANES_OFFSET,
  MOON_SKY_LUT_OFFSET,
  SKY_LANES_OFFSET,
  writeSkyAndBodies,
} from "@/gi/uniforms";

const at = (hour: number, moonAgeDays: number) => ({
  ...DEFAULT_SETTINGS,
  ...sunTimePatch(DEFAULT_SETTINGS, {
    sunDayOfYear: 81,
    sunHour: hour,
    latitudeDeg: 0,
    longitudeDeg: 0,
  }),
  moonAgeDays,
});

const uniformsAt = (
  hour: number,
  moonAgeDays: number,
  name: "outdoor" | "classic" = "outdoor",
) => {
  const view = new DataView(createUniformData());
  writeSkyAndBodies(view, buildScene(name), at(hour, moonAgeDays));
  const vector = (offset: number) =>
    [0, 4, 8].map((o) => view.getFloat32(offset + o, true));
  return {
    sunIrradiance: vector(SKY_LANES_OFFSET + 3 * 16),
    moonLights: view.getFloat32(MOON_LANES_OFFSET + 12, true),
    moonIrradiance: vector(MOON_LANES_OFFSET + 3 * 16),
    moonSkyTable: new Float32Array(
      view.buffer,
      MOON_SKY_LUT_OFFSET,
      SKY_LUT_TEXELS * 4,
    ),
  };
};

const peakOf = (values: ArrayLike<number>): number =>
  Math.max(...Array.from(values));

const meanSkyLuminance = (table: Float32Array): number => {
  let sum = 0;
  for (let at = 0; at < table.length; at += 4) {
    sum += luminanceOf(table[at] ?? 0, table[at + 1] ?? 0, table[at + 2] ?? 0);
  }
  return sum / (table.length / 4);
};

describe("the sun and the moon as lights", () => {
  const sunIrradiance = buildScene("outdoor").sun.irradiance;

  it("leaves the moon out while the sun is up", () => {
    expect(
      skyLight(sunIrradiance, at(16, FULL_MOON_AGE_DAYS - 5)).moon,
    ).toBeUndefined();
    const day = uniformsAt(16, FULL_MOON_AGE_DAYS - 5);
    expect(day.moonLights).toBe(0);
    expect(day.moonIrradiance).toEqual([0, 0, 0]);
  });

  it("would add under f16's step to diffuse light and sky even with the sun on the horizon", () => {
    const model = atmosphereModel();
    const moonAtZenith = scale(
      sunIrradiance,
      moonIrradianceScale(FULL_MOON_AGE_DAYS),
    );
    const lum = ({ x, y, z }: Vec3) => luminanceOf(x, y, z);
    const F16_STEP = 2 ** -11;
    expect(
      lum(
        irradianceAtGround(model, 90, MOON_DISC.angularRadius, moonAtZenith),
      ) /
        lum(
          irradianceAtGround(model, 0, SUN_DISC.angularRadius, sunIrradiance),
        ),
    ).toBeLessThan(F16_STEP);
    expect(
      meanSkyLuminance(skyTable(model, 90, moonAtZenith)) /
        meanSkyLuminance(skyTable(model, 0, sunIrradiance)),
    ).toBeLessThan(F16_STEP);
  });

  it("lights with both once the sun has set", () => {
    const light = skyLight(sunIrradiance, at(19.25, FULL_MOON_AGE_DAYS));
    expect(light.sun.elevationDeg).toBeLessThan(0);
    const dusk = uniformsAt(19.25, FULL_MOON_AGE_DAYS);
    expect(dusk.moonLights).toBe(1);
    expect(peakOf(dusk.moonIrradiance)).toBeGreaterThan(0);
    expect(dusk.moonSkyTable).toEqual(light.moon?.table);
  });

  it("writes moonlight far dimmer than noon sunlight", () => {
    const noon = uniformsAt(12, FULL_MOON_AGE_DAYS);
    const night = uniformsAt(0, FULL_MOON_AGE_DAYS);
    expect(night.sunIrradiance).toEqual([0, 0, 0]);
    expect(peakOf(night.moonIrradiance)).toBeGreaterThan(0);
    expect(peakOf(night.moonIrradiance)).toBeLessThan(
      peakOf(noon.sunIrradiance) * 1e-4,
    );
  });

  it("leaves no direct light at midnight when the moon is below the horizon", () => {
    const night = uniformsAt(0, 0);
    expect(night.sunIrradiance).toEqual([0, 0, 0]);
    expect(night.moonIrradiance).toEqual([0, 0, 0]);
  });

  it("dims the night as the moon wanes", () => {
    const full = peakOf(uniformsAt(0, FULL_MOON_AGE_DAYS).moonIrradiance);
    const crescent = peakOf(
      uniformsAt(0, FULL_MOON_AGE_DAYS - 6).moonIrradiance,
    );
    expect(crescent).toBeLessThan(full);
  });

  it("does not touch a scene without an atmosphere", () => {
    const { x, y, z } = buildScene("classic").sun.irradiance;
    const night = uniformsAt(0, FULL_MOON_AGE_DAYS, "classic");
    expect(night.sunIrradiance).toEqual([x, y, z].map(Math.fround));
    expect(night.moonLights).toBe(0);
  });
});
