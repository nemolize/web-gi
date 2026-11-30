import type { Vec3 } from "@/gi/math";
import { dot, normalize, vec3 } from "@/gi/math";

export type Location = {
  readonly latitudeDeg: number;
  readonly longitudeDeg: number;
};

export const TOKYO: Location = { latitudeDeg: 35.6852, longitudeDeg: 139.7528 };

export const DEFAULT_TURBIDITY = 2.5;

/** Linear radiance per kcd/m2 of Preetham luminance, chosen by eye. */
export const SKY_RADIANCE_PER_KCD = 0.05;

const RAD = Math.PI / 180;

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

/**
 * Sun azimuth (about +Y from +Z, west negative, the room's +Z side being south)
 * and elevation for a day of the year and a clock hour of the time zone whose
 * meridian (a multiple of 15 degrees) is nearest the longitude. The hour is
 * corrected for the longitude's offset from it and for the equation of time.
 */
export const solarAngles = (
  dayOfYear: number,
  clockHour: number,
  location: Location = TOKYO,
): { readonly azimuthDeg: number; readonly elevationDeg: number } => {
  const standardMeridian = Math.round(location.longitudeDeg / 15) * 15;
  const yearAngle = ((2 * Math.PI) / 365) * (dayOfYear - 81);
  const equationOfTimeMinutes =
    9.87 * Math.sin(2 * yearAngle) -
    7.53 * Math.cos(yearAngle) -
    1.5 * Math.sin(yearAngle);
  const solarHour =
    clockHour +
    (location.longitudeDeg - standardMeridian) / 15 +
    equationOfTimeMinutes / 60;
  const latitude = location.latitudeDeg * RAD;
  const declination =
    23.44 * RAD * Math.sin(((360 * (284 + dayOfYear)) / 365) * RAD);
  const hourAngle = 15 * (solarHour - 12) * RAD;
  const sinElevation =
    Math.sin(latitude) * Math.sin(declination) +
    Math.cos(latitude) * Math.cos(declination) * Math.cos(hourAngle);
  const westOfSouth = Math.atan2(
    Math.sin(hourAngle),
    Math.cos(hourAngle) * Math.sin(latitude) -
      Math.tan(declination) * Math.cos(latitude),
  );
  return {
    azimuthDeg: -westOfSouth / RAD,
    elevationDeg: Math.asin(Math.max(-1, Math.min(1, sinElevation))) / RAD,
  };
};

type Perez = readonly [number, number, number, number, number];

const perezLuminance = (t: number): Perez => [
  0.1787 * t - 1.463,
  -0.3554 * t + 0.4275,
  -0.0227 * t + 5.3251,
  0.1206 * t - 2.5771,
  -0.067 * t + 0.3703,
];
const perezX = (t: number): Perez => [
  -0.0193 * t - 0.2592,
  -0.0665 * t + 0.0008,
  -0.0004 * t + 0.2125,
  -0.0641 * t - 0.8989,
  -0.0033 * t + 0.0452,
];
const perezY = (t: number): Perez => [
  -0.0167 * t - 0.2608,
  -0.095 * t + 0.0092,
  -0.0079 * t + 0.2102,
  -0.0441 * t - 1.6537,
  -0.0109 * t + 0.0529,
];

const perez = (c: Perez, cosTheta: number, gamma: number): number =>
  (1 + c[0] * Math.exp(c[1] / cosTheta)) *
  (1 + c[2] * Math.exp(c[3] * gamma) + c[4] * Math.cos(gamma) ** 2);

export const skyFade = (elevationDeg: number): number =>
  clamp01((elevationDeg + 10) / 10) ** 2;

export const sunFade = (elevationDeg: number): number =>
  clamp01((elevationDeg + 0.8) / 1.6);

/**
 * Preetham et al. (1999) sky for a turbidity and a sun elevation: five Perez
 * coefficients each for luminance and the two chromaticities, the zenith
 * values and the three normalisers (the distribution at the zenith).
 */
export type Atmosphere = {
  readonly luminance: Perez;
  readonly x: Perez;
  readonly y: Perez;
  readonly zenith: readonly [number, number, number];
  readonly norms: readonly [number, number, number];
  readonly toSun: Vec3;
};

export const atmosphere = (
  turbidity: number,
  elevationDeg: number,
  toSun: Vec3,
): Atmosphere => {
  const t = turbidity;
  const thetaSun = (90 - Math.max(elevationDeg, 0.05)) * RAD;
  const chi = (4 / 9 - t / 120) * (Math.PI - 2 * thetaSun);
  const zenithLuminance =
    ((4.0453 * t - 4.971) * Math.tan(chi) - 0.2155 * t + 2.4192) *
    SKY_RADIANCE_PER_KCD *
    skyFade(elevationDeg);
  const th = thetaSun;
  const zenithX =
    t * t * (0.00166 * th ** 3 - 0.00375 * th ** 2 + 0.00209 * th) +
    t * (-0.02903 * th ** 3 + 0.06377 * th ** 2 - 0.03202 * th + 0.00394) +
    (0.11693 * th ** 3 - 0.21196 * th ** 2 + 0.06052 * th + 0.25886);
  const zenithY =
    t * t * (0.00275 * th ** 3 - 0.0061 * th ** 2 + 0.00317 * th) +
    t * (-0.04214 * th ** 3 + 0.0897 * th ** 2 - 0.04153 * th + 0.00516) +
    (0.15346 * th ** 3 - 0.26756 * th ** 2 + 0.06669 * th + 0.26688);
  const luminance = perezLuminance(t);
  const x = perezX(t);
  const y = perezY(t);
  return {
    luminance,
    x,
    y,
    zenith: [zenithX, zenithY, zenithLuminance],
    norms: [
      perez(luminance, 1, thetaSun),
      perez(x, 1, thetaSun),
      perez(y, 1, thetaSun),
    ],
    toSun,
  };
};

/** Mirrors `atmosphereRadiance` in `scene.wgsl`: linear sRGB of an escaped ray. */
export const atmosphereRadiance = (sky: Atmosphere, dir: Vec3): Vec3 => {
  const cosTheta = Math.max(dir.y, 0.01);
  const gamma = Math.acos(
    Math.min(1, Math.max(-1, dot(normalize(dir), sky.toSun))),
  );
  const luminance =
    (sky.zenith[2] * perez(sky.luminance, cosTheta, gamma)) / sky.norms[0];
  const x = (sky.zenith[0] * perez(sky.x, cosTheta, gamma)) / sky.norms[1];
  const y = Math.max(
    (sky.zenith[1] * perez(sky.y, cosTheta, gamma)) / sky.norms[2],
    1e-4,
  );
  const bigX = (x / y) * luminance;
  const bigZ = ((1 - x - y) / y) * luminance;
  return vec3(
    Math.max(3.2406 * bigX - 1.5372 * luminance - 0.4986 * bigZ, 0),
    Math.max(-0.9689 * bigX + 1.8758 * luminance + 0.0415 * bigZ, 0),
    Math.max(0.0557 * bigX - 0.204 * luminance + 1.057 * bigZ, 0),
  );
};

/** Per-channel survival of direct sunlight through the atmosphere (Kasten-Young airmass). */
export const sunTransmittance = (
  elevationDeg: number,
  turbidity: number,
): Vec3 => {
  const h = Math.max(elevationDeg, 0);
  const airmass = 1 / (Math.sin(h * RAD) + 0.50572 * (h + 6.07995) ** -1.6364);
  const beta = 0.04608 * turbidity - 0.04586;
  const channel = (micrometres: number): number =>
    Math.exp(
      -airmass * (0.008735 * micrometres ** -4.08 + beta * micrometres ** -1.3),
    );
  return vec3(channel(0.68), channel(0.55), channel(0.44));
};

export const perezLane = (
  c: readonly number[],
): readonly [number, number, number, number] => [
  c[0] ?? 0,
  c[1] ?? 0,
  c[2] ?? 0,
  c[3] ?? 0,
];
