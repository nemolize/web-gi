import { describe, expect, it } from "vitest";

import { writeToneCurve } from "@/gi/uniforms";

const curve = (lnMin: number, value: number) => ({
  lnMin,
  lnMax: lnMin + 2,
  table: new Array<number>(101).fill(value),
});

describe("the tone curve written to the uniforms", () => {
  it("writes the range, the built flag and the table, and clears the flag without a curve", () => {
    const view = new DataView(new ArrayBuffer(16 + 16 * 27));
    writeToneCurve(view, 16, null);
    expect(view.getFloat32(24, true)).toBe(0);
    writeToneCurve(view, 16, curve(3, 7));
    expect(
      [16, 20, 24, 32, 432].map((at) => view.getFloat32(at, true)),
    ).toEqual([3, 5, 1, 7, 7]);
    writeToneCurve(view, 16, null);
    expect(view.getFloat32(24, true)).toBe(0);
  });
});
