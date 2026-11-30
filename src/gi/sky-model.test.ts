import { describe, expect, it } from "vitest";

import { vec3 } from "@/gi/math";
import { buildFurnaceScene, buildScene, sunDirection } from "@/gi/scene";
import { DEFAULT_SETTINGS } from "@/gi/settings";
import {
  atmosphere,
  atmosphereRadiance,
  DEFAULT_TURBIDITY,
  skyFade,
  solarAngles,
  sunFade,
  sunTransmittance,
} from "@/gi/sky-model";
import {
  createUniformData,
  SKY_LANES_OFFSET,
  writeSkyAndSun,
} from "@/gi/uniforms";

describe("solar angles in Tokyo", () => {
  it("puts the equinox noon sun due south at the complement of the latitude", () => {
    const { azimuthDeg, elevationDeg } = solarAngles(80, 12);
    expect(Math.abs(azimuthDeg)).toBeLessThan(6);
    expect(elevationDeg).toBeCloseTo(90 - 35.69, 0);
  });

  it("is highest at the summer solstice and lowest at the winter one", () => {
    expect(Math.abs(solarAngles(172, 12).elevationDeg - 77.5)).toBeLessThan(1);
    expect(Math.abs(solarAngles(355, 12).elevationDeg - 31)).toBeLessThan(1);
  });

  it("rises in the east, sets in the west and is down at midnight", () => {
    expect(solarAngles(80, 8).azimuthDeg).toBeGreaterThan(0);
    expect(solarAngles(80, 16).azimuthDeg).toBeLessThan(0);
    expect(solarAngles(80, 0).elevationDeg).toBeLessThan(0);
  });

  it("puts the sun up before six in midsummer and after six in midwinter", () => {
    expect(solarAngles(172, 5).elevationDeg).toBeGreaterThan(0);
    expect(solarAngles(355, 6).elevationDeg).toBeLessThan(0);
  });
});

describe("daylight sky", () => {
  const sunAt = (elevation: number) =>
    sunDirection(-90, Math.max(elevation, 0));
  const skyAt = (elevation: number) =>
    atmosphere(DEFAULT_TURBIDITY, elevation, sunAt(elevation));

  it("is blue overhead at noon", () => {
    const zenith = atmosphereRadiance(skyAt(60), vec3(0, 1, 0));
    expect(zenith.z).toBeGreaterThan(zenith.x);
    expect(zenith.z).toBeGreaterThan(0.1);
  });

  it("is brightest near the sun and redder at sunset than at noon", () => {
    const noon = skyAt(60);
    const towardSun = atmosphereRadiance(noon, sunAt(60));
    const away = atmosphereRadiance(noon, vec3(0, 0.5, 0.86));
    expect(towardSun.y).toBeGreaterThan(away.y);
    const sunset = skyAt(2);
    const glow = atmosphereRadiance(sunset, vec3(-1, 0.03, 0));
    expect(glow.x / glow.z).toBeGreaterThan(
      atmosphereRadiance(noon, vec3(-1, 0.03, 0)).x /
        atmosphereRadiance(noon, vec3(-1, 0.03, 0)).z,
    );
  });

  it("goes dark after sunset", () => {
    const night = atmosphereRadiance(skyAt(-15), vec3(0, 1, 0));
    expect(Math.max(night.x, night.y, night.z)).toBeLessThan(1e-6);
    expect(skyFade(0)).toBe(1);
    expect(skyFade(-10)).toBe(0);
  });

  it("colours the sun orange when it is low and fades it across the horizon", () => {
    const high = sunTransmittance(60, DEFAULT_TURBIDITY);
    const low = sunTransmittance(3, DEFAULT_TURBIDITY);
    expect(low.x / low.z).toBeGreaterThan(5 * (high.x / high.z));
    expect(sunFade(-2)).toBe(0);
    expect(sunFade(2)).toBe(1);
  });
});

describe("sky lanes", () => {
  const lanes = (scene: ReturnType<typeof buildScene>) => {
    const view = new DataView(createUniformData());
    writeSkyAndSun(view, scene, DEFAULT_SETTINGS);
    return (index: number) =>
      [0, 4, 8, 12].map((o) =>
        view.getFloat32(SKY_LANES_OFFSET + index * 16 + o, true),
      );
  };

  it("selects the daylight model for an atmosphere scene and the gradient otherwise", () => {
    expect(lanes(buildScene("windowRoom"))(0)[3]).toBe(1);
    expect(lanes(buildScene("outdoor"))(0)[3]).toBe(1);
    expect(
      lanes(buildFurnaceScene(vec3(1, 1, 1), vec3(0.2, 0.4, 0.8)))(0)[3],
    ).toBe(0);
    expect(lanes(buildScene("classic"))(0)[3]).toBe(0);
  });

  it("writes the zenith and the normalisers the shader divides by", () => {
    const lane = lanes(buildScene("outdoor"));
    expect(lane(8)[2]).toBeGreaterThan(0);
    for (const value of lane(9).slice(0, 3)) expect(value).toBeGreaterThan(0);
  });
});
