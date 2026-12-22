import { describe, expect, it } from "vitest";

import { easeToneCurve, writeToneCurve } from "@/gi/tone-curve-readback";

const curve = (lnMin: number, value: number) => ({
  lnMin,
  lnMax: lnMin + 2,
  table: new Array<number>(101).fill(value),
});

describe("the tone curve handed to the display shader", () => {
  it("starts at the first curve, then moves part of the way to the next", () => {
    expect(easeToneCurve(null, curve(0, 1), 0.25)).toEqual(curve(0, 1));
    expect(easeToneCurve(curve(0, 1), curve(4, 5), 0.25)).toEqual(curve(1, 2));
  });

  it("writes the range, the built flag and the table, and nothing without a curve", () => {
    const view = new DataView(new ArrayBuffer(16 + 16 * 27));
    writeToneCurve(view, 16, null);
    expect(view.getFloat32(24, true)).toBe(0);
    writeToneCurve(view, 16, curve(3, 7));
    expect(
      [16, 20, 24, 32, 432].map((at) => view.getFloat32(at, true)),
    ).toEqual([3, 5, 1, 7, 7]);
  });
});
