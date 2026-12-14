import { describe, expect, it } from "vitest";

import { trees } from "./sf-nature";
import { cableCar, ribbon } from "./sf-roads";

const slope = (x: number) => x * 0.2;

describe("street furniture on a slope", () => {
  it("drapes a road over the ground, facing up", () => {
    const layers = ribbon(
      [
        [0, 0],
        [60, 0],
      ],
      slope,
      { width: 10, lift: 2 },
      3,
    );

    expect(layers.length).toBeGreaterThan(0);
    for (const { triangle } of layers) {
      const k = triangle.corners;
      expect(triangle.up).toBeGreaterThan(0);
      for (const i of [0, 3, 6]) {
        expect(k[i + 2]).toBeCloseTo(slope(k[i] ?? 0) + 2);
      }
    }
  });

  it("tilts a cable car with the slope", () => {
    const layers = cableCar([100, 0], [1, 0], slope, { body: 0, trim: 1 });
    const lowest = (x: number) =>
      Math.min(
        ...layers.flatMap(({ triangle: { corners: k } }) =>
          [0, 3, 6]
            .filter((i) => Math.abs((k[i] ?? 0) - x) < 5)
            .map((i) => k[i + 2] ?? 0),
        ),
      );

    expect(lowest(130) - lowest(70)).toBeCloseTo(slope(60), 0);
  });

  it("plants no tree in the water", () => {
    expect(trees([0, 0], 50, 20, () => 0, [0])).toEqual([]);
    expect(trees([0, 0], 50, 20, () => 30, [0])).not.toEqual([]);
  });
});
