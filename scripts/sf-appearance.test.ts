import { describe, expect, it } from "vitest";

import { hasHippedRoof, paintOf } from "./sf-appearance";
import { MATERIALS } from "./sf-paint";

const square: [number, number][] = [
  [0, 0],
  [10, 0],
  [10, 10],
  [0, 10],
  [0, 0],
];

describe("building appearance", () => {
  it("hips only roofs a pyramid from the middle can cover", () => {
    const notched: [number, number][] = [
      [0, 0],
      [20, 0],
      [20, 8],
      [8, 8],
      [8, 20],
      [0, 20],
    ];
    expect(hasHippedRoof("1.0000001", 20, [square])).toBe(true);
    expect(hasHippedRoof("1.0000001", 20, [notched])).toBe(false);
    expect(hasHippedRoof("1.0000001", 20, [square, square])).toBe(false);
    expect(hasHippedRoof("1.0000001", 60, [square])).toBe(false);
  });

  it("colours towers as glass and low blocks by neighbourhood", () => {
    expect(paintOf("1.0000000", [700, -300], 100).wall).toBe(MATERIALS.glass);
    expect(paintOf("1.0000000", [700, -300], 20).wall).toBe(MATERIALS.coral);
    expect(paintOf("1.0000000", [-550, 120], 20).wall).toBe(MATERIALS.sage);
  });
});
