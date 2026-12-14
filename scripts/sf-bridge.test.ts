import { describe, expect, it } from "vitest";

import { bridgeLayers } from "./sf-bridge";

const points = bridgeLayers(
  [
    [0, 0],
    [600, 800],
  ],
  1,
).flatMap(({ triangle: { corners: k } }) =>
  [0, 3, 6].map((i) => [k[i] ?? 0, k[i + 1] ?? 0, k[i + 2] ?? 0] as const),
);

describe("bridge", () => {
  it("spans from one end to the other", () => {
    const along = points.map(([x, y]) => x * 0.6 + y * 0.8);
    const across = points.map(([x, y]) => y * 0.6 - x * 0.8);

    expect(Math.min(...along)).toBeGreaterThan(-60);
    expect(Math.max(...along)).toBeLessThan(1060);
    expect(Math.max(...along) - Math.min(...along)).toBeGreaterThanOrEqual(
      1000,
    );
    expect(Math.max(...across.map(Math.abs))).toBeLessThan(60);
  });

  it("stands on the water with its towers above the deck", () => {
    const heights = points.map(([, , z]) => z);

    expect(Math.min(...heights)).toBe(0);
    expect(Math.max(...heights)).toBeGreaterThanOrEqual(295);
  });

  it("carries the cables over the tower tops", () => {
    // The towers stand 265 of 500 units out from the middle of the span.
    const tower = 500 + 265;
    const atTower = points.filter(
      ([x, y, z]) => Math.abs(x * 0.6 + y * 0.8 - tower) < 6 && z > 289,
    );

    expect(atTower.length).toBeGreaterThan(0);
  });
});
