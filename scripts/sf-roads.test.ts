import { describe, expect, it } from "vitest";

import { trees } from "./sf-nature";
import { alongPath, cableCar, pathLength, ribbon } from "./sf-roads";

const slope = ([x]: readonly [number, number]) => x * 0.2;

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
        expect(k[i + 2]).toBeCloseTo(slope([k[i] ?? 0, 0]) + 2);
      }
    }
  });

  it("follows ground that bends across the road", () => {
    const crest = ([, y]: readonly [number, number]) => -Math.abs(y);
    const layers = ribbon(
      [
        [0, 0],
        [30, 0],
      ],
      crest,
      { width: 32, lift: 2 },
      0,
    );
    const ys = layers.flatMap(({ triangle: { corners: k } }) => [k[1], k[4]]);

    expect(ys).toContain(0);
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

    expect(lowest(130) - lowest(70)).toBeCloseTo(slope([60, 0]), 0);
  });

  it("plants no tree in the water", () => {
    expect(trees([0, 0], 50, 20, () => 0, [0])).toEqual([]);
    expect(trees([0, 0], 50, 20, () => 30, [0])).not.toEqual([]);
  });
});

describe("path measures", () => {
  const bent: [number, number][] = [
    [0, 0],
    [30, 0],
    [30, 40],
  ];

  it("walks a path by distance", () => {
    expect(pathLength(bent)).toBe(70);
    expect(alongPath(bent, 50)).toEqual({ at: [30, 20], heading: [0, 1] });
    expect(alongPath(bent, 70).at).toEqual([30, 40]);
  });
});
