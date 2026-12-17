import { describe, expect, it } from "vitest";

import { solarAngles } from "@/gi/sky-model";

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
