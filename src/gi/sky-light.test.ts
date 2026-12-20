import { describe, expect, it } from "vitest";

import { buildScene } from "@/gi/scene";
import { DEFAULT_SETTINGS, sunTimePatch } from "@/gi/settings";
import { skyLight } from "@/gi/sky-light";
import {
  createUniformData,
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

const irradianceLane = (
  hour: number,
  moonAgeDays: number,
  name: "outdoor" | "classic" = "outdoor",
) => {
  const view = new DataView(createUniformData());
  writeSkyAndSun(view, buildScene(name), at(hour, moonAgeDays));
  const lane = (index: number) =>
    [0, 4, 8].map((o) =>
      view.getFloat32(SKY_LANES_OFFSET + index * 16 + o, true),
    );
  return { toSun: lane(2), irradiance: lane(3) };
};

describe("which body holds the directional-light slot", () => {
  const sunIrradiance = buildScene("outdoor").sun.irradiance;

  it("is the sun at noon", () => {
    expect(skyLight(sunIrradiance, at(12, 14.77)).body).toBe("sun");
  });

  it("is the moon at midnight under a full moon above the horizon", () => {
    const light = skyLight(sunIrradiance, at(0, 14.77));
    expect(light.body).toBe("moon");
    expect(light.elevationDeg).toBeGreaterThan(60);
    expect(
      Math.max(light.irradiance.x, light.irradiance.y, light.irradiance.z),
    ).toBeGreaterThan(0);
  });

  it("writes moonlight into the sun's lanes, far dimmer than noon sunlight", () => {
    const noon = irradianceLane(12, 14.77);
    const night = irradianceLane(0, 14.77);
    expect(night.toSun[1]).toBeGreaterThan(0.8);
    const nightPeak = Math.max(...night.irradiance);
    expect(nightPeak).toBeGreaterThan(0);
    expect(nightPeak).toBeLessThan(Math.max(...noon.irradiance) * 1e-4);
  });

  it("leaves no direct light at midnight when the moon is below the horizon", () => {
    expect(irradianceLane(0, 0).irradiance).toEqual([0, 0, 0]);
  });

  it("dims the night as the moon wanes", () => {
    const full = Math.max(...irradianceLane(0, 14.77).irradiance);
    const crescent = Math.max(...irradianceLane(0, 14.77 - 6).irradiance);
    expect(crescent).toBeLessThan(full);
  });

  it("does not touch a scene without an atmosphere", () => {
    const scene = buildScene("classic");
    const view = new DataView(createUniformData());
    writeSkyAndSun(view, scene, at(0, 14.77));
    const lane = [0, 4, 8].map((o) =>
      view.getFloat32(SKY_LANES_OFFSET + 3 * 16 + o, true),
    );
    expect(lane).toEqual(
      [
        scene.sun.irradiance.x,
        scene.sun.irradiance.y,
        scene.sun.irradiance.z,
      ].map(Math.fround),
    );
  });
});
