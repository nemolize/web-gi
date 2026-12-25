// Ward Larson, Rushmeier and Piatko 1997 (ADR 0024): the curve, and the CPU mirror of how
// `shaders/tone-map.wgsl` applies it. Luminances are in cd/m2; `tone.test.ts` pins the shared constants.

/** Extraterrestrial solar illuminance in lux (Darula, Kittler and Gueymard 2005). */
export const SOLAR_ILLUMINANCE_LUX = 133334;
/** The render irradiance that stands for it (`docs/adr/0015-solar-irradiance-scale.md`). */
export const SOLAR_IRRADIANCE_UNITS = 7;

export const DISPLAY_WHITE = 125;
export const DISPLAY_BLACK = 4;
// The sRGB reference black (IEC 61966-2-1). Output is encoded from it, not from DISPLAY_BLACK (ADR 0024).
export const SCREEN_BLACK = 0.2;
export const HISTOGRAM_BINS = 100;
const HISTOGRAM_TOLERANCE = 0.025;
export const WORLD_LUMINANCE_FLOOR = 1e-4;
/** The mesopic range in cd/m2 (Larson et al., section 5.2). */
const MESOPIC_TOP = 5.6;
const MESOPIC_BOTTOM = 0.0056;
/** A perceptual choice, not physics: extra exposure stops that make night read as night (ADR 0024). */
const NIGHT_STOPS = 3;

export type Rgb = readonly [number, number, number];

export const luminanceOf = (r: number, g: number, b: number): number =>
  0.2126 * r + 0.7152 * g + 0.0722 * b;

/** Just noticeable difference at adaptation `la`: Ferwerda's fit, Larson et al. table 1. */
export const thresholdAt = (la: number): number => {
  const l = Math.log10(la);
  if (l < -3.94) return 10 ** -2.86;
  if (l < -1.44) return 10 ** ((0.405 * l + 1.6) ** 2.18 - 2.86);
  if (l < -0.0184) return 10 ** (l - 0.395);
  if (l < 1.9) return 10 ** ((0.249 * l + 0.65) ** 2.7 - 0.72);
  return 10 ** (l - 1.255);
};

/** `table[i]` is the natural log of the display luminance at world log luminance edge i. */
export type ToneCurve = {
  readonly lnMin: number;
  readonly lnMax: number;
  readonly table: readonly number[];
};

export type ToneSample = {
  readonly luminance: number;
  readonly weight: number;
};

const LN_BLACK = Math.log(DISPLAY_BLACK);
const LN_DISPLAY_RANGE = Math.log(DISPLAY_WHITE / DISPLAY_BLACK);

const cumulative = (counts: readonly number[], total: number): number[] => {
  let sum = 0;
  const result = [0];
  for (const count of counts) {
    sum += count;
    result.push(sum / total);
  }
  return result;
};

/** Trims each bin to the contrast a viewer could see in the scene (eq. 7c); null when the display range is ample. */
const trimmed = (
  histogram: readonly number[],
  lnMin: number,
  binWidth: number,
): number[] | null => {
  const counts = [...histogram];
  const tolerance =
    HISTOGRAM_TOLERANCE * counts.reduce((sum, count) => sum + count, 0);
  for (let iteration = 0; iteration < 100; iteration++) {
    const total = counts.reduce((sum, count) => sum + count, 0);
    if (total < tolerance) return null;
    const p = cumulative(counts, total);
    let trimmings = 0;
    for (const [bin, count] of counts.entries()) {
      const world = Math.exp(lnMin + (bin + 0.5) * binWidth);
      const display = Math.exp(
        LN_BLACK + LN_DISPLAY_RANGE * (((p[bin] ?? 0) + (p[bin + 1] ?? 0)) / 2),
      );
      const ceiling =
        ((thresholdAt(display) / thresholdAt(world)) *
          total *
          binWidth *
          world) /
        (LN_DISPLAY_RANGE * display);
      if (count > ceiling) {
        trimmings += count - ceiling;
        counts[bin] = ceiling;
      }
    }
    if (trimmings <= tolerance) break;
  }
  return counts;
};

const dimmingScale = (lwa: number): number => {
  const key = 1.03 - 2 / (2 + Math.log10(lwa + 1));
  const night = Math.min(
    Math.max(
      Math.log(MESOPIC_TOP / lwa) / Math.log(MESOPIC_TOP / MESOPIC_BOTTOM),
      0,
    ),
    1,
  );
  return (
    Math.min(
      thresholdAt(DISPLAY_WHITE / 2) / thresholdAt(lwa),
      (key * (DISPLAY_WHITE - DISPLAY_BLACK)) / lwa,
    ) *
    2 ** (-NIGHT_STOPS * night)
  );
};

// How far above the adaptation luminance the shoulder starts: asinh stays within 1% of
// linear there. A perceptual choice (ADR 0025).
const SHOULDER_SOFTNESS = 4;

/** [0, white] onto [0, 1], unit slope at black, in display ranges: asinh (Lupton et al. 2004)
 * plus the linear share that lands `white` on 1. */
export const highlightShoulder = (
  x: number,
  white: number,
  adapted: number,
): number => {
  if (white <= 1) return Math.min(x, 1);
  const curve = (softness: number, v: number) =>
    softness * Math.asinh(v / softness);
  let softness = SHOULDER_SOFTNESS * adapted;
  if (curve(softness, white) > 1) {
    let low = 0;
    let high = softness;
    for (let i = 0; i < 60; i++) {
      const middle = (low + high) / 2;
      if (curve(middle, white) > 1) high = middle;
      else low = middle;
    }
    softness = low;
  }
  const top = curve(softness, white);
  const linear = (1 - top) / (white - top);
  return Math.min((1 - linear) * curve(softness, x) + linear * x, 1);
};

// ADR 0024 records why the scene's adaptation is not the paper's.
const dimmed = (
  curve: ToneCurve,
  samples: readonly ToneSample[],
  logs: readonly number[],
  peak?: number,
): ToneCurve => {
  let sum = 0;
  let weight = 0;
  for (const [index, sample] of samples.entries()) {
    sum += sample.weight * (logs[index] ?? 0);
    weight += sample.weight;
  }
  const lwa = Math.exp(sum / weight);
  const scale = dimmingScale(lwa);
  const range = DISPLAY_WHITE - SCREEN_BLACK;
  const cap = (world: number): number =>
    SCREEN_BLACK +
    (peak === undefined
      ? scale * world
      : range *
        highlightShoulder(
          (scale * world) / range,
          (scale * peak) / range,
          (scale * lwa) / range,
        ));
  // The axis runs on until the cap reaches white, so light the meter missed is not flattened.
  const lnMax = Math.max(
    curve.lnMax,
    Math.log(range / scale),
    Math.log(peak ?? WORLD_LUMINANCE_FLOOR),
  );
  const step = (lnMax - curve.lnMin) / HISTOGRAM_BINS;
  return {
    lnMin: curve.lnMin,
    lnMax,
    table: curve.table.map((_, edge) => {
      const world = Math.exp(curve.lnMin + edge * step);
      return Math.min(
        Math.log(displayLuminanceOf(curve, world)),
        Math.log(cap(world)),
      );
    }),
  };
};

export const toneCurveOf = (
  samples: readonly ToneSample[],
  // Brightest luminance of any pixel; the samples are cell means and lose small sources.
  scenePeak = 0,
): ToneCurve | null => {
  if (samples.length === 0) return null;
  const logs = samples.map(({ luminance }) =>
    Math.log(Math.max(luminance, WORLD_LUMINANCE_FLOOR)),
  );
  const lnMin = Math.min(...logs);
  const lnMax = Math.max(Math.max(...logs), lnMin + 1e-3);
  const binWidth = (lnMax - lnMin) / HISTOGRAM_BINS;
  const histogram: number[] = new Array<number>(HISTOGRAM_BINS).fill(0);
  for (const [index, { weight }] of samples.entries()) {
    const bin = Math.min(
      Math.floor(((logs[index] ?? lnMin) - lnMin) / binWidth),
      HISTOGRAM_BINS - 1,
    );
    histogram[bin] = (histogram[bin] ?? 0) + weight;
  }
  const fits = lnMax - lnMin <= LN_DISPLAY_RANGE;
  const counts = fits ? null : trimmed(histogram, lnMin, binWidth);
  if (fits) {
    // The scene fits: a linear scale, centred in the display range. The axis spans
    // the whole display, so light the meter missed still reaches white.
    const low = (lnMin + lnMax - LN_DISPLAY_RANGE) / 2;
    return dimmed(
      {
        lnMin: low,
        lnMax: low + LN_DISPLAY_RANGE,
        table: Array.from(
          { length: HISTOGRAM_BINS + 1 },
          (_, edge) => LN_BLACK + (LN_DISPLAY_RANGE * edge) / HISTOGRAM_BINS,
        ),
      },
      samples,
      logs,
    );
  }
  // The trim can collapse on a peaked histogram with a wide range (a dark scene around the moon).
  // Centring the range would then black the scene out, so only the threshold-matched cap applies.
  const shape =
    counts === null
      ? new Array<number>(HISTOGRAM_BINS + 1).fill(Math.log(DISPLAY_WHITE))
      : cumulative(
          counts,
          counts.reduce((sum, count) => sum + count, 0),
        ).map((p) => LN_BLACK + LN_DISPLAY_RANGE * p);
  return dimmed(
    {
      lnMin,
      lnMax,
      table: shape,
    },
    samples,
    logs,
    counts === null
      ? Math.max(Math.exp(lnMax), Number.isFinite(scenePeak) ? scenePeak : 0)
      : undefined,
  );
};

export const displayLuminanceOf = (
  { lnMin, lnMax, table }: ToneCurve,
  world: number,
): number => {
  const position =
    ((Math.log(Math.max(world, WORLD_LUMINANCE_FLOOR)) - lnMin) /
      (lnMax - lnMin)) *
    HISTOGRAM_BINS;
  const clamped = Math.min(Math.max(position, 0), HISTOGRAM_BINS);
  const edge = Math.min(Math.floor(clamped), HISTOGRAM_BINS - 1);
  const from = table[edge] ?? LN_BLACK;
  const to = table[edge + 1] ?? from;
  const shown = Math.exp(from + (to - from) * (clamped - edge));
  // Darker than every sample: falls to the screen's black in proportion, not onto a flat floor.
  const below = world / Math.exp(lnMin);
  return below < 1 ? SCREEN_BLACK + (shown - SCREEN_BLACK) * below : shown;
};

export const intoGamut = (rgb: Rgb): Rgb => {
  const peak = Math.max(rgb[0], rgb[1], rgb[2]);
  if (peak <= 1) return rgb;
  const grey = luminanceOf(rgb[0], rgb[1], rgb[2]);
  if (grey >= 1) return [1, 1, 1];
  const pull = (1 - grey) / (peak - grey);
  return [
    grey + (rgb[0] - grey) * pull,
    grey + (rgb[1] - grey) * pull,
    grey + (rgb[2] - grey) * pull,
  ];
};

/** `rgb` in cd/m2 to linear display values. */
export const toneMapRgb = (rgb: Rgb, curve: ToneCurve): Rgb => {
  const seen: Rgb = [
    Math.max(rgb[0], 0),
    Math.max(rgb[1], 0),
    Math.max(rgb[2], 0),
  ];
  const y = luminanceOf(seen[0], seen[1], seen[2]);
  if (!(y > 0)) return [0, 0, 0];
  const linear = Math.max(
    (displayLuminanceOf(curve, y) - SCREEN_BLACK) /
      (DISPLAY_WHITE - SCREEN_BLACK),
    0,
  );
  const gain = linear / y;
  return intoGamut([seen[0] * gain, seen[1] * gain, seen[2] * gain]);
};

// A difference in ln display luminance small enough to drop without a visible step.
const EASE_SETTLED = 0.01;

const lnShown = (curve: ToneCurve, lnWorld: number): number =>
  Math.log(displayLuminanceOf(curve, Math.exp(lnWorld)));

const differs = (
  a: ToneCurve,
  b: ToneCurve,
  lnFrom: number,
  lnTo: number,
): boolean => {
  for (let i = 0; i <= HISTOGRAM_BINS; i++) {
    const lnWorld = lnFrom + ((lnTo - lnFrom) * i) / HISTOGRAM_BINS;
    if (Math.abs(lnShown(a, lnWorld) - lnShown(b, lnWorld)) > EASE_SETTLED)
      return true;
  }
  return false;
};

// Blends what both curves show at the same luminance. Blending the tables entry by entry mixes
// different luminances once the ranges differ, which flashed the frame as the moon came into view.
export const easeToneCurve = (
  from: ToneCurve | null,
  to: ToneCurve,
  blend: number,
): ToneCurve => {
  if (from === null) return to;
  // The axis keeps an end of the old range for as long as dropping it would show.
  const lnMin =
    from.lnMin < to.lnMin && differs(from, to, from.lnMin, to.lnMin)
      ? from.lnMin
      : to.lnMin;
  const lnMax =
    from.lnMax > to.lnMax && differs(from, to, to.lnMax, from.lnMax)
      ? from.lnMax
      : to.lnMax;
  const step = (lnMax - lnMin) / HISTOGRAM_BINS;
  return {
    lnMin,
    lnMax,
    table: to.table.map((_, edge) => {
      const before = lnShown(from, lnMin + edge * step);
      return before + (lnShown(to, lnMin + edge * step) - before) * blend;
    }),
  };
};
