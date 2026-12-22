// CPU mirrors of the display-shader constants and functions; `tone.test.ts`
// pins each constant to its WGSL twin.

export const TONE_RESPONSE_EXPONENT = 0.73;

export const AUTO_EXPOSURE_KEY = 0.18;
export const AUTO_EXPOSURE_MIN = 0.01;
export const AUTO_EXPOSURE_MAX = 1e4;
/** Chosen empirically, no fixed source; 0.2 s equals the old 8%-per-frame blend at 60 fps. */
export const AUTO_EXPOSURE_TAU_BRIGHTEN = 0.2;
export const AUTO_EXPOSURE_TAU_DARKEN = 1;
export const METER_LUMINANCE_MIN = 1e-8;
export const METER_LUMINANCE_MAX = 1e3;

export const SUN_DISC_PROFILE_POWER = 6;
export const SUN_COS_RADIUS = 0.9999893;
export const SUN_SOLID_ANGLE = 6.72e-5;
export const SUN_DISC_MAX = 30000;

export const GLARE_NEAR_GAIN = 0.01;
export const GLARE_WIDE_GAIN = 0.01;
export const GLARE_TEXEL_MAX = 60000;

export const toneCurve = (x: number): number => {
  const relative =
    (Math.max(x, 0) / AUTO_EXPOSURE_KEY) ** TONE_RESPONSE_EXPONENT;
  return relative / (1 + relative);
};

export type Rgb = readonly [number, number, number];

export const toneCurveRgb = ([r, g, b]: Rgb): Rgb => {
  const v: Rgb = [Math.max(r, 0), Math.max(g, 0), Math.max(b, 0)];
  const y = luminanceOf(v[0], v[1], v[2]);
  if (!(y > 0)) return [0, 0, 0];
  const shown = toneCurve(y);
  const mapped: Rgb = [
    (v[0] * shown) / y,
    (v[1] * shown) / y,
    (v[2] * shown) / y,
  ];
  const peak = Math.max(mapped[0], mapped[1], mapped[2]);
  if (peak <= 1) return mapped;
  const pull = (1 - shown) / (peak - shown);
  return [
    shown + (mapped[0] - shown) * pull,
    shown + (mapped[1] - shown) * pull,
    shown + (mapped[2] - shown) * pull,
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
