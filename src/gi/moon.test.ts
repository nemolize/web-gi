import { describe, expect, it } from "vitest";

import {
  FULL_MOON_AGE_DAYS,
  FULL_MOON_TO_SUN_RATIO,
  lunarAngles,
  moonIrradianceScale,
  moonPhaseAngleDeg,
  moonPhaseFactor,
  SYNODIC_MONTH_DAYS,
} from "@/gi/moon";
import { solarAngles } from "@/gi/sky-model";

const EQUINOX = 81;
const EQUATOR = { latitudeDeg: 0, longitudeDeg: 0 };

describe("moon position", () => {
  it("sits beside the sun at new moon", () => {
    for (const hour of [6, 12, 18]) {
      const sun = solarAngles(EQUINOX, hour, EQUATOR);
      const moon = lunarAngles(EQUINOX, hour, 0, EQUATOR);
      expect(Math.abs(moon.elevationDeg - sun.elevationDeg)).toBeLessThan(0.5);
    }
  });

  it("sits beside the sun at new moon through the year", () => {
    for (const day of [1, 172, 266, 355]) {
      const sun = solarAngles(day, 10, EQUATOR);
      const moon = lunarAngles(day, 10, 0, EQUATOR);
      expect(Math.abs(moon.elevationDeg - sun.elevationDeg)).toBeLessThan(0.5);
    }
  });

  it("is opposite the sun at full moon", () => {
    for (let hour = 0; hour < 24; hour += 1.5) {
      const sun = solarAngles(EQUINOX, hour, EQUATOR);
      const moon = lunarAngles(EQUINOX, hour, FULL_MOON_AGE_DAYS, EQUATOR);
      expect(Math.abs(moon.elevationDeg + sun.elevationDeg)).toBeLessThan(1);
    }
  });

  it("rises within half an hour of sunset at full moon", () => {
    let hour = 12;
    while (solarAngles(EQUINOX, hour, EQUATOR).elevationDeg > 0) hour += 0.05;
    const moon = lunarAngles(EQUINOX, hour, FULL_MOON_AGE_DAYS, EQUATOR);
    expect(Math.abs(moon.elevationDeg)).toBeLessThan(7.5);
  });
});

describe("moon brightness", () => {
  it("is the magnitude gap between the sun and the full moon, 10^-5.6", () => {
    expect(FULL_MOON_TO_SUN_RATIO).toBeCloseTo(10 ** -5.6, 12);
  });

  it("puts the phase angle at 0 for a full moon and 180 for a new one", () => {
    expect(moonPhaseAngleDeg(FULL_MOON_AGE_DAYS)).toBeCloseTo(0, 6);
    expect(moonPhaseAngleDeg(0)).toBeCloseTo(180, 6);
    expect(moonPhaseAngleDeg(SYNODIC_MONTH_DAYS)).toBeCloseTo(180, 6);
    expect(moonPhaseAngleDeg(FULL_MOON_AGE_DAYS / 2)).toBeCloseTo(90, 6);
  });

  it("falls to about a tenth of the full moon at a quarter", () => {
    expect(moonPhaseFactor(0)).toBe(1);
    expect(moonPhaseFactor(90)).toBeGreaterThan(0.07);
    expect(moonPhaseFactor(90)).toBeLessThan(0.11);
  });

  it("scales the sun's irradiance by ratio times phase", () => {
    expect(moonIrradianceScale(FULL_MOON_AGE_DAYS)).toBeCloseTo(
      FULL_MOON_TO_SUN_RATIO,
      12,
    );
    expect(moonIrradianceScale(0)).toBeLessThan(
      moonIrradianceScale(FULL_MOON_AGE_DAYS) / 1000,
    );
  });
});
