// CPU mirrors of the display-shader constants and functions; `tone.test.ts`
// pins each constant to its WGSL twin.

export { luminanceOf, type Rgb } from "@/gi/tone-map";

export const AUTO_EXPOSURE_KEY = 0.18;
/** The exposures that bring the meter's brightest and dimmest luminance to the key. */
export const AUTO_EXPOSURE_MIN = 1.8e-4;
export const AUTO_EXPOSURE_MAX = 1.8e7;
/** Chosen empirically, no fixed source; 0.2 s equals the old 8%-per-frame blend at 60 fps. */
export const AUTO_EXPOSURE_TAU_BRIGHTEN = 0.2;
export const AUTO_EXPOSURE_TAU_DARKEN = 1;
export const METER_LUMINANCE_MIN = 1e-8;
export const METER_LUMINANCE_MAX = 1e3;

export const SUN_DISC_PROFILE_POWER = 6;
export const SUN_DISC_MAX = 30000;

export const GLARE_TEXEL_MAX = 60000;

export const linearToSrgb = (c: number): number =>
  c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055;

export const srgbToLinear = (c: number): number =>
  c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;

export const sunDiscProfile = (radius: number): number =>
  (1 - Math.min(radius, 1) ** 2) ** SUN_DISC_PROFILE_POWER;

const clamp = (value: number, low: number, high: number): number =>
  Math.min(high, Math.max(low, value));

export type MeterSample = {
  readonly luminance: number;
  readonly cosine: number;
};

export const targetExposure = (
  samples: readonly MeterSample[],
): number | null => {
  let sum = 0;
  let weight = 0;
  for (const { luminance, cosine } of samples) {
    const finite =
      Number.isFinite(luminance) && luminance < 1e30 ? luminance : 0;
    if (finite < METER_LUMINANCE_MIN) continue;
    const w = cosine ** 3;
    sum += w * Math.log(Math.min(finite, METER_LUMINANCE_MAX));
    weight += w;
  }
  if (weight === 0) return null;
  const average = sum / weight;
  return clamp(
    AUTO_EXPOSURE_KEY / Math.exp(average),
    AUTO_EXPOSURE_MIN,
    AUTO_EXPOSURE_MAX,
  );
};

/** Snaps on the first metered frame, then approaches the target in log space over `dt` seconds. */
export function smoothExposure(
  previous: number | null,
  target: number,
  dt: number,
): number;
export function smoothExposure(
  previous: number | null,
  target: number | null,
  dt: number,
): number | null;
export function smoothExposure(
  previous: number | null,
  target: number | null,
  dt: number,
): number | null {
  if (target === null) return previous;
  if (previous === null || !(previous > 0)) return target;
  const from = Math.log(Math.max(previous, AUTO_EXPOSURE_MIN));
  const to = Math.log(target);
  const tau = to < from ? AUTO_EXPOSURE_TAU_BRIGHTEN : AUTO_EXPOSURE_TAU_DARKEN;
  const blend = 1 - Math.exp(-Math.max(dt, 0) / tau);
  return Math.exp(from + (to - from) * blend);
}

/** The highlight shoulder's white; mirrors `meter.wgsl`. */
export const heldPeak = (held: number, peak: number, dt: number): number => {
  if (held <= peak) return peak;
  const release = 1 - Math.exp(-Math.max(dt, 0) / AUTO_EXPOSURE_TAU_BRIGHTEN);
  return held * (peak / held) ** release;
};
