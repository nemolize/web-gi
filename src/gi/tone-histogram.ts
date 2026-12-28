// The histogram adjustment of Larson, Rushmeier and Piatko 1997, made continuous in the metered
// samples (ADR 0024). Luminances are in cd/m2.

import {
  DISPLAY_BLACK,
  LN_DISPLAY_RANGE,
  thresholdAt,
} from "@/gi/tone-display";

export const HISTOGRAM_BINS = 100;
const HISTOGRAM_TOLERANCE = 0.025;
// The lowest tolerance averaged, as a share of the paper's: a numerical choice (ADR 0024).
const LOWEST_AVERAGED_TOLERANCE_SHARE = 0.5;
const MAX_TRIM_PASSES = 100;

const sumOf = (values: readonly number[]): number =>
  values.reduce((sum, value) => sum + value, 0);

const cumulative = (counts: readonly number[], total: number): number[] => {
  let sum = 0;
  const result = [0];
  for (const count of counts) {
    sum += count;
    result.push(sum / total);
  }
  return result;
};

// Each sample is split between the two nearest bin centres, so none changes bins in a step.
const histogramOf = (
  logs: readonly number[],
  weights: readonly number[],
  lnMin: number,
  binWidth: number,
): number[] => {
  const histogram: number[] = new Array<number>(HISTOGRAM_BINS).fill(0);
  for (const [index, log] of logs.entries()) {
    const weight = weights[index] ?? 0;
    const position = Math.min(
      Math.max((log - lnMin) / binWidth - 0.5, 0),
      HISTOGRAM_BINS - 1,
    );
    const bin = Math.floor(position);
    const share = position - bin;
    histogram[bin] = (histogram[bin] ?? 0) + weight * (1 - share);
    if (share > 0)
      histogram[bin + 1] = (histogram[bin + 1] ?? 0) + weight * share;
  }
  return histogram;
};

const trimPass = (
  counts: readonly number[],
  lnMin: number,
  binWidth: number,
): { readonly counts: number[]; readonly trimmings: number } => {
  const total = sumOf(counts);
  const p = cumulative(counts, total);
  let trimmings = 0;
  const trimmed = counts.map((count, bin) => {
    const world = Math.exp(lnMin + (bin + 0.5) * binWidth);
    const display =
      DISPLAY_BLACK *
      Math.exp(LN_DISPLAY_RANGE * (((p[bin] ?? 0) + (p[bin + 1] ?? 0)) / 2));
    const ceiling =
      ((thresholdAt(display) / thresholdAt(world)) * total * binWidth * world) /
      (LN_DISPLAY_RANGE * display);
    if (count <= ceiling) return count;
    trimmings += count - ceiling;
    return ceiling;
  });
  return { counts: trimmed, trimmings };
};

/**
 * The trimmed cumulative distribution, averaged over the stopping tolerance. A tolerance whose trim
 * collapses counts as 1 at every edge, which leaves the dimming cap alone.
 */
const trimmedDistribution = (
  histogram: readonly number[],
  lnMin: number,
  binWidth: number,
): number[] => {
  let counts: readonly number[] = histogram;
  const tolerance = HISTOGRAM_TOLERANCE * sumOf(counts);
  const shareOfTolerancesBelow = (value: number): number =>
    Math.min(
      Math.max(
        (value / tolerance - LOWEST_AVERAGED_TOLERANCE_SHARE) /
          (1 - LOWEST_AVERAGED_TOLERANCE_SHARE),
        0,
      ),
      1,
    );
  const result: number[] = new Array<number>(HISTOGRAM_BINS + 1).fill(0);
  // The share of the tolerances still trimming, always the lowest ones.
  let undecided = 1;
  for (let pass = 1; undecided > 0; pass++) {
    const trimmed = trimPass(counts, lnMin, binWidth);
    counts = trimmed.counts;
    const kept = sumOf(counts);
    // The paper tests the mass before a pass; testing what it leaves keeps the average continuous.
    const notCollapsed = Math.min(undecided, shareOfTolerancesBelow(kept));
    const stillTrimming =
      pass < MAX_TRIM_PASSES
        ? Math.min(notCollapsed, shareOfTolerancesBelow(trimmed.trimmings))
        : 0;
    const collapsed = undecided - notCollapsed;
    const converged = notCollapsed - stillTrimming;
    const distribution = converged > 0 ? cumulative(counts, kept) : null;
    for (const edge of result.keys()) {
      result[edge] =
        (result[edge] ?? 0) +
        collapsed +
        converged * (distribution?.[edge] ?? 0);
    }
    undecided = stillTrimming;
  }
  return result;
};

/** The share of the display's log range below each bin edge, for a scene wider than that range. */
export const histogramShapeOf = (
  logs: readonly number[],
  weights: readonly number[],
  lnMin: number,
  lnMax: number,
): number[] => {
  const binWidth = (lnMax - lnMin) / HISTOGRAM_BINS;
  const allowedDeparture = Math.min(
    (lnMax - lnMin - LN_DISPLAY_RANGE) / LN_DISPLAY_RANGE,
    1,
  );
  return trimmedDistribution(
    histogramOf(logs, weights, lnMin, binWidth),
    lnMin,
    binWidth,
  ).map((trimmed, edge) => {
    // The whole range squeezed into the display, which meets the fitting scene's scale.
    const linear = edge / HISTOGRAM_BINS;
    return Math.min(
      Math.max(trimmed, linear - allowedDeparture),
      linear + allowedDeparture,
    );
  });
};
