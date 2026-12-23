import { describe, expect, it } from "vitest";

import { atmosphereModel, sunIrradianceAtGround } from "@/gi/atmosphere";
import { dot, vec3 } from "@/gi/math";
import {
  FULL_MOON_AGE_DAYS,
  FULL_MOON_TO_SUN_RATIO,
  moonPhaseFactor,
  SYNODIC_MONTH_DAYS,
} from "@/gi/moon";
import { lommelSeeligerPhase, moonDisc } from "@/gi/moon-disc";
import { DEFAULT_SETTINGS } from "@/gi/settings";
import { SUN_SOLID_ANGLE } from "@/gi/tone";

const RAD = Math.PI / 180;
const INCIDENT = vec3(1, 1, 1);

/** The law summed over the unit disc as `moonDiscRadiance` evaluates it. */
const discSum = (phaseAngleDeg: number) => {
  const sun = [
    Math.sin(phaseAngleDeg * RAD),
    Math.cos(phaseAngleDeg * RAD),
  ] as const;
  const steps = 600;
  let law = 0;
  let lit = 0;
  let inside = 0;
  for (let i = 0; i < steps; i++) {
    for (let j = 0; j < steps; j++) {
      const x = (2 * (i + 0.5)) / steps - 1;
      const y = (2 * (j + 0.5)) / steps - 1;
      if (x * x + y * y > 1) continue;
      inside++;
      const mu = Math.sqrt(1 - x * x - y * y);
      const mu0 = x * sun[0] + mu * sun[1];
      if (mu0 <= 0) continue;
      lit++;
      law += mu0 / (mu0 + mu);
    }
  }
  return { mean: law / inside, litShare: lit / inside };
};

const ageAtPhase = (phaseAngleDeg: number): number =>
  (SYNODIC_MONTH_DAYS * (180 - phaseAngleDeg)) / 360;

describe("moon disc", () => {
  it.each([0, 45, 90, 135])(
    "carries Allen's irradiance at a phase angle of %i degrees",
    (phase) => {
      const settings = {
        ...DEFAULT_SETTINGS,
        // Near the moon's transit, so that it is up at every phase.
        sunHour: (12 + (180 - phase) / 15) % 24,
        moonAgeDays: ageAtPhase(phase),
      };
      const { radiance, direction } = moonDisc(INCIDENT, settings);
      const elevationDeg = Math.asin(direction.y) / RAD;
      const transmitted = sunIrradianceAtGround(
        atmosphereModel(),
        elevationDeg,
        INCIDENT,
      );
      expect(elevationDeg).toBeGreaterThan(1);
      const irradiance = radiance.x * discSum(phase).mean * SUN_SOLID_ANGLE;
      const expected =
        transmitted.x * FULL_MOON_TO_SUN_RATIO * moonPhaseFactor(phase);
      expect(irradiance / expected).toBeCloseTo(1, 2);
    },
  );

  it.each([0, 60, 90, 150])(
    "lights the share (1 + cos a) / 2 of the disc at %i degrees",
    (phase) => {
      expect(discSum(phase).litShare).toBeCloseTo(
        (1 + Math.cos(phase * RAD)) / 2,
        2,
      );
      expect(discSum(phase).mean).toBeCloseTo(
        lommelSeeligerPhase(phase) / 2,
        2,
      );
    },
  );

  it("puts the sun at the phase angle from the line of sight", () => {
    for (const moonAgeDays of [3, FULL_MOON_AGE_DAYS / 2, 20]) {
      const { direction, toSun } = moonDisc(INCIDENT, {
        ...DEFAULT_SETTINGS,
        moonAgeDays,
      });
      const separation = Math.acos(dot(direction, toSun)) / RAD;
      const elongation = (360 * moonAgeDays) / SYNODIC_MONTH_DAYS;
      expect(separation).toBeCloseTo(Math.min(elongation, 360 - elongation), 0);
    }
  });

  it("keeps a finite radiance at new moon", () => {
    const { radiance } = moonDisc(INCIDENT, {
      ...DEFAULT_SETTINGS,
      sunHour: 12,
      moonAgeDays: 0,
    });
    expect(Number.isFinite(radiance.x)).toBe(true);
    expect(radiance.x).toBeGreaterThan(0);
  });

  it("is dark below the horizon", () => {
    const { radiance } = moonDisc(INCIDENT, {
      ...DEFAULT_SETTINGS,
      sunHour: 12,
      moonAgeDays: FULL_MOON_AGE_DAYS,
    });
    expect(radiance).toEqual(vec3(0, 0, 0));
  });
});
