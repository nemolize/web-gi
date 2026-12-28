import { describe, expect, it } from "vitest";

import { linearToSrgb } from "@/gi/tone";
import { toneCurveOf, toneMapRgb } from "@/gi/tone-map";

const logEven = (low: number, high: number, count: number): number[] =>
  Array.from(
    { length: count },
    (_, i) => low * (high / low) ** (i / (count - 1)),
  );

const COARSE_STEPS = 4000;

describe("the curve while one sample changes", () => {
  const evenDay = logEven(100, 1000, 400);
  const brightening = (base: number[]) =>
    [Math.max(...base), Math.max(...base) * 1e5] as const;

  it.each([
    ["an even day", evenDay, 300, brightening(evenDay)],
    [
      "a peaked day with a dark spot",
      [...logEven(280, 320, 400), 100],
      300,
      brightening([320]),
    ],
    [
      "two clusters",
      [...logEven(100, 300, 400), ...logEven(1000, 1600, 400)],
      300,
      brightening([1600]),
    ],
    ["a moonlit night", logEven(0.004, 0.016, 400), 0.01, brightening([0.016])],
    ["an even day as a dark spot deepens", evenDay, 120, [100, 1e-3] as const],
  ])(
    "changes continuously in %s",
    (_, base, probe, [from, to]) => {
      const samples = base.map((luminance) => ({ luminance, weight: 1 }));
      const codeAt = (swept: number): number => {
        const curve = toneCurveOf([
          ...samples,
          { luminance: swept, weight: 1 },
        ]);
        if (curve === null) throw new Error("no curve");
        const peak = Math.max(swept, ...base);
        const [linear] = toneMapRgb([probe, probe, probe], curve, peak);
        return 255 * linearToSrgb(linear);
      };
      const codes = logEven(from, to, 2 * COARSE_STEPS + 1).map(codeAt);
      const largestStep = (stride: number): number => {
        let largest = 0;
        for (let i = stride; i < codes.length; i += stride)
          largest = Math.max(
            largest,
            Math.abs((codes[i] ?? NaN) - (codes[i - stride] ?? NaN)),
          );
        return largest;
      };
      expect(largestStep(2)).toBeLessThanOrEqual(1);
      expect(largestStep(1)).toBeLessThanOrEqual(0.5);
    },
    60_000,
  );
});
