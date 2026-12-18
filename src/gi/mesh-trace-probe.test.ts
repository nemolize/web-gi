import { describe, expect, it } from "vitest";

import { decodeMeshProbe } from "@/gi/mesh-trace-probe";

const NONE = 0xffffffff;

describe("decoding the probe's answers", () => {
  it("reads a ray's hit and miss", () => {
    const words = new Uint32Array(16);
    const floats = new Float32Array(words.buffer);
    words.set([2, 5, 0, 1], 0);
    floats[2] = 2.5;
    floats[5] = 0.5;
    words.set([NONE, NONE, 0, 0], 8);
    floats[10] = -1;
    const { rays } = decodeMeshProbe(words, new Uint32Array(0), 2, [], 0);
    expect(rays[0]).toMatchObject({
      instance: 2,
      triangle: 5,
      t: 2.5,
      occluded: true,
      normal: [0, 0.5, 0],
    });
    expect(rays[1]).toMatchObject({
      instance: null,
      triangle: null,
      t: null,
      occluded: false,
    });
  });

  it("reads a pixel's traced hit and its raster ids", () => {
    const words = new Uint32Array(16 * 2);
    const floats = new Float32Array(words.buffer);
    words.set([1, 3, 0, 77, 4, 2, 0, 77], 16);
    floats.set([1.5], 18);
    floats.set([2.5], 22);
    floats.set([0, 0, 1], 24);
    floats.set([0, 0, 1], 28);
    const { pixels } = decodeMeshProbe(
      new Uint32Array(0),
      words,
      0,
      [[1, 0]],
      2,
    );
    expect(pixels[0]?.traced).toMatchObject({
      instance: 1,
      triangle: 3,
      t: 1.5,
      surfaceId: 77,
    });
    expect(pixels[0]?.raster).toMatchObject({
      instance: 1,
      triangle: 3,
      t: 2.5,
      surfaceId: 77,
    });
  });
});
