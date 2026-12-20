import type { Location } from "@/gi/sky-model";
import { horizontalAngles, solarHourAngle } from "@/gi/sky-model";

const RAD = Math.PI / 180;

export const SYNODIC_MONTH_DAYS = 29.53;
export const FULL_MOON_AGE_DAYS = SYNODIC_MONTH_DAYS / 2;
export const MOON_AGE_RANGE = { min: 0, max: SYNODIC_MONTH_DAYS } as const;

const OBLIQUITY = 23.44 * RAD;

/** Apparent magnitudes of the sun and the full moon (Allen, Astrophysical Quantities). */
const SUN_MAGNITUDE = -26.74;
const FULL_MOON_MAGNITUDE = -12.74;

export const FULL_MOON_TO_SUN_RATIO =
  10 ** (-0.4 * (FULL_MOON_MAGNITUDE - SUN_MAGNITUDE));

const elongationDeg = (moonAgeDays: number): number =>
  (360 * moonAgeDays) / SYNODIC_MONTH_DAYS;

export const moonPhaseAngleDeg = (moonAgeDays: number): number => {
  const wrapped = ((elongationDeg(moonAgeDays) + 180) % 360) - 180;
  return 180 - Math.abs(wrapped);
};

/** Brightness of the moon relative to the full moon, from the phase angle (Allen's magnitude law). */
export const moonPhaseFactor = (phaseAngleDeg: number): number =>
  10 ** (-0.4 * (0.026 * phaseAngleDeg + 4e-9 * phaseAngleDeg ** 4));

export const moonIrradianceScale = (moonAgeDays: number): number =>
  FULL_MOON_TO_SUN_RATIO * moonPhaseFactor(moonPhaseAngleDeg(moonAgeDays));

const rightAscension = (eclipticLongitude: number): number =>
  Math.atan2(
    Math.cos(OBLIQUITY) * Math.sin(eclipticLongitude),
    Math.cos(eclipticLongitude),
  );

/** Moon on the ecliptic at its elongation; orbital inclination (5 deg) and parallax (1 deg) are left out. */
export const lunarAngles = (
  dayOfYear: number,
  clockHour: number,
  moonAgeDays: number,
  location: Location,
): { readonly azimuthDeg: number; readonly elevationDeg: number } => {
  const sunLongitude = ((360 * (dayOfYear - 81)) / 365) * RAD;
  const moonLongitude = sunLongitude + elongationDeg(moonAgeDays) * RAD;
  const declination = Math.asin(Math.sin(OBLIQUITY) * Math.sin(moonLongitude));
  const hourAngle =
    solarHourAngle(dayOfYear, clockHour, location) +
    rightAscension(sunLongitude) -
    rightAscension(moonLongitude);
  return horizontalAngles(location.latitudeDeg, declination, hourAngle);
};
