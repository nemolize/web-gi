import { describe, expect, it } from "vitest";

import { easeToneCurve, writeToneCurve } from "@/gi/tone-curve-readback";
import { displayLuminanceOf } from "@/gi/tone-map";

const curve = (lnMin: number, value: number) => ({
  lnMin,
  lnMax: lnMin + 2,
  table: new Array<number>(101).fill(value),
});

describe("the tone curve handed to the display shader", () => {
  it("starts at the first curve, then moves part of the way to the next", () => {
    expect(easeToneCurve(null, curve(0, 1), 0.25)).toEqual(curve(0, 1));
    const eased = easeToneCurve(curve(0, 1), curve(4, 5), 0.25);
    expect([eased.lnMin, eased.lnMax]).toEqual([4, 6]);
    for (const value of eased.table) expect(value).toBeCloseTo(2, 10);
  });

  it("keeps a luminance both curves agree on while the range widens", () => {
    // One mapping, L -> 4 + 60 L cd/m2 up to the display's 125, over a night's range and over one with the moon in it.
    const over = (lnMin: number, lnMax: number) => ({
      lnMin,
      lnMax,
      table: Array.from({ length: 101 }, (_, edge) =>
        Math.log(
          Math.min(
            4 + 60 * Math.exp(lnMin + ((lnMax - lnMin) * edge) / 100),
            125,
          ),
        ),
      ),
    });
    const night = over(-6, -4);
    const moon = over(-6, 5);
    for (const [from, to] of [
      [night, moon],
      [moon, night],
    ] as const) {
      const eased = easeToneCurve(from, to, 0.1);
      expect(displayLuminanceOf(eased, Math.exp(-5))).toBeCloseTo(4.404, 2);
    }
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
