import { describe, expect, it } from "vitest";

import { applyMask } from "./obj-textures";

describe("applyMask", () => {
  it("keeps the alpha of a PNG that has one", () => {
    const rgba = Uint8Array.of(10, 200, 30, 77);
    applyMask(rgba, true);
    expect(rgba[3]).toBe(77);
  });

  it("reads a grey image as its mask", () => {
    const rgba = Uint8Array.of(90, 90, 90, 255, 200, 200, 200, 255);
    applyMask(rgba, false);
    expect([rgba[3], rgba[7]]).toEqual([90, 200]);
  });

  it("leaves a coloured image with no alpha opaque instead of cutting its dark texels", () => {
    const rgba = Uint8Array.of(20, 200, 30, 255, 255, 0, 0, 255);
    applyMask(rgba, false);
    expect([rgba[3], rgba[7]]).toEqual([255, 255]);
  });
});
