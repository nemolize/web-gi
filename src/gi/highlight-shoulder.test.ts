import { describe, expect, it } from "vitest";

import { highlightShoulder } from "@/gi/highlight-shoulder";

describe("the highlight shoulder", () => {
  it.each([
    [1140, 0.005],
    [1e5, 0.2],
    [3, 0.5],
  ])("rises from black to reach 1 by a white of %d", (white, adapted) => {
    expect(highlightShoulder(0, white, adapted)).toBe(0);
    expect(highlightShoulder(white, white, adapted)).toBeCloseTo(1, 9);
    expect(highlightShoulder(1e-9, white, adapted) / 1e-9).toBeCloseTo(1, 6);
    let previous = 0;
    for (let i = 1; i <= 200; i++) {
      const shown = highlightShoulder(white ** (i / 200), white, adapted);
      expect(shown).toBeGreaterThanOrEqual(previous);
      previous = shown;
    }
  });

  it("stays linear when the scene fits", () => {
    expect(highlightShoulder(0.4, 0.8, 0.1)).toBe(0.4);
  });

  it.each([
    [1140, 0.005],
    [1e6, 0.2],
  ])(
    "keeps the adaptation level within 1%% under a white of %d",
    (white, adapted) => {
      const kept = highlightShoulder(adapted, white, adapted) / adapted;
      expect(kept).toBeGreaterThan(0.989);
      expect(kept).toBeLessThanOrEqual(1);
    },
  );

  it("leaves the midtones of a day with the sun in view", () => {
    expect(highlightShoulder(0.5, 1e6, 0.2) / 0.5).toBeGreaterThan(0.9);
  });
});
