// CPU mirrors of the display-shader constants and functions; `tone.test.ts`
// pins each constant to its WGSL twin.

export const TONE_KNEE_IN = 0.982353;
export const TONE_KNEE_OUT = 0.8;
export const TONE_KNEE_SLOPE = 0.2148;
export const TONE_PEAK = 0.98;

export const AUTO_EXPOSURE_KEY = 0.18;
export const AUTO_EXPOSURE_MIN = 0.01;
export const AUTO_EXPOSURE_MAX = 1e4;
/** Chosen empirically, no fixed source; 0.2 s equals the old 8%-per-frame blend at 60 fps. */
export const AUTO_EXPOSURE_TAU_BRIGHTEN = 0.2;
export const AUTO_EXPOSURE_TAU_DARKEN = 1;
export const METER_LUMINANCE_MIN = 1e-8;
export const METER_LUMINANCE_MAX = 1e3;
export const METER_WEIGHT_FLOOR = 0.01;
export const METER_WEIGHT_POWER = 4;

export const SUN_DISC_PROFILE_POWER = 6;
export const SUN_COS_RADIUS = 0.9999893;
export const SUN_SOLID_ANGLE = 6.72e-5;
export const SUN_DISC_MAX = 30000;

export const GLARE_NEAR_GAIN = 0.01;
export const GLARE_WIDE_GAIN = 0.01;
export const GLARE_TEXEL_MAX = 60000;

const acesFilmic = (x: number): number => {
  const mapped = (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14);
  return Math.min(1, Math.max(0, mapped));
};

export const toneCurve = (x: number): number => {
  const value = Math.max(x, 0);
  if (value <= TONE_KNEE_IN) return acesFilmic(value);
  const shoulder = TONE_PEAK - TONE_KNEE_OUT;
  const rise = Math.log(value / TONE_KNEE_IN) * (TONE_KNEE_SLOPE / shoulder);
  return TONE_KNEE_OUT + shoulder * (rise / (1 + rise));
};

export type Rgb = readonly [number, number, number];

const smoothstep = (low: number, high: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - low) / (high - low)));
  return t * t * (3 - 2 * t);
};

export const toneCurveRgb = ([r, g, b]: Rgb): Rgb => {
  const v: Rgb = [Math.max(r, 0), Math.max(g, 0), Math.max(b, 0)];
  const original: Rgb = [toneCurve(v[0]), toneCurve(v[1]), toneCurve(v[2])];
  const peak = Math.max(v[0], v[1], v[2]);
  if (!(peak > TONE_KNEE_IN)) return original;
  const mappedPeak = Math.max(original[0], original[1], original[2]);
  const scale = TONE_KNEE_IN / peak;
  const keep = mappedPeak / acesFilmic(TONE_KNEE_IN);
  const white = smoothstep(TONE_KNEE_OUT, TONE_PEAK, mappedPeak);
  const channel = (c: number, curved: number): number =>
    acesFilmic(c * scale) * keep * (1 - white) + curved * white;
  return [
    channel(v[0], original[0]),
    channel(v[1], original[1]),
    channel(v[2], original[2]),
  ];
};

export const linearToSrgb = (c: number): number =>
  c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055;

export const srgbToLinear = (c: number): number =>
  c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;

export const displayCode = (radiance: number, exposure: number): number =>
  Math.round(linearToSrgb(toneCurve(radiance * exposure)) * 255);

export const sunDiscProfile = (radius: number): number =>
  (1 - Math.min(radius, 1) ** 2) ** SUN_DISC_PROFILE_POWER;

export const luminanceOf = (r: number, g: number, b: number): number =>
  0.2126 * r + 0.7152 * g + 0.0722 * b;

const clamp = (value: number, low: number, high: number): number =>
  Math.min(high, Math.max(low, value));

/** Lower rows count more: the ground sets the exposure, the sky does not. `v` runs 0 (top) to 1 (bottom). */
export const meterWeight = (v: number): number =>
  METER_WEIGHT_FLOOR + (1 - METER_WEIGHT_FLOOR) * v ** METER_WEIGHT_POWER;

export type MeterSample = { readonly luminance: number; readonly v: number };

export const targetExposure = (
  samples: readonly MeterSample[],
): number | null => {
  let sum = 0;
  let weight = 0;
  for (const { luminance, v } of samples) {
    const finite =
      Number.isFinite(luminance) && luminance < 1e30 ? luminance : 0;
    if (finite < METER_LUMINANCE_MIN) continue;
    const w = meterWeight(v);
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
