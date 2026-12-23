import { describe, expect, it } from "vitest";

import { FULL_MOON_AGE_DAYS } from "@/gi/moon";
import { buildScene } from "@/gi/scene";
import { DEFAULT_SETTINGS, sunTimePatch } from "@/gi/settings";
import { skyLight } from "@/gi/sky-light";
import { SKY_LUT_TEXELS } from "@/gi/sky-table";
import {
  createUniformData,
  MOON_LANES_OFFSET,
  MOON_SKY_LUT_OFFSET,
  SKY_LANES_OFFSET,
  writeSkyAndSun,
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
  writeSkyAndSun(view, buildScene(name), at(hour, moonAgeDays));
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

describe("the sun and the moon as lights", () => {
  const sunIrradiance = buildScene("outdoor").sun.irradiance;

  it.each([
    ["by day", 16],
    ["after sunset", 19.25],
  ])("lights with the moon as well as the sun %s", (_, hour) => {
    const age = FULL_MOON_AGE_DAYS - 5;
    const light = skyLight(sunIrradiance, at(hour, age));
    expect(light.moon.elevationDeg).toBeGreaterThan(0);
    const uniforms = uniformsAt(hour, age);
    expect(uniforms.moonLights).toBe(1);
    expect(peakOf(uniforms.moonIrradiance)).toBeGreaterThan(0);
    expect(uniforms.moonSkyTable).toEqual(light.moon.table);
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
