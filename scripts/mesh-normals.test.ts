import { describe, expect, it } from "vitest";

import { normalsByAngle } from "./mesh-normals";

const hinge = (degrees: number, foldedEdgeLength = 1): Float32Array => {
  const angle = (degrees * Math.PI) / 180;
  return Float32Array.from([
    0,
    0,
    0,
    1,
    0,
    0,
    0,
    1,
    0,
    1,
    0,
    0,
    0,
    0,
    0,
    0,
    -foldedEdgeLength * Math.cos(angle),
    foldedEdgeLength * Math.sin(angle),
  ]);
};

describe("normalsByAngle", () => {
  it("shares corner normals across a shallow hinge", () => {
    const normals = normalsByAngle(hinge(25, 2), [0, 1], 30);
    expect(normals.slice(0, 3)).toEqual(normals.slice(12, 15));
    expect(normals.slice(3, 6)).toEqual(normals.slice(9, 12));
    expect(normals[1]).toBeGreaterThan(0);
    expect(normals.slice(6, 9)).toEqual(Float32Array.of(0, 0, 1));
    const tiltedWeight = Math.atan(2);
    const tilt = (25 * Math.PI) / 180;
    const expectedSlope =
      (tiltedWeight * Math.sin(tilt)) /
      (Math.PI / 4 + tiltedWeight * Math.cos(tilt));
    expect((normals[4] ?? 0) / (normals[5] ?? 1)).toBeCloseTo(expectedSlope, 6);
  });

  it("leaves a sharp hinge and an unselected neighbour flat", () => {
    for (const [degrees, faces] of [
      [45, [0, 1]],
      [25, [0]],
    ] as const) {
      const positions = hinge(degrees);
      expect(normalsByAngle(positions, faces, 30)).toEqual(
        normalsByAngle(positions, [], 30),
      );
    }
  });

  it("keeps the shared default at 30 degrees", () => {
    const positions = hinge(40);
    expect(normalsByAngle(positions, [0, 1])).toEqual(
      normalsByAngle(positions, [], 30),
    );
    expect(normalsByAngle(positions, [0, 1], 45)).not.toEqual(
      normalsByAngle(positions, [0, 1]),
    );
  });

  it("includes an exact 30 degree hinge", () => {
    const positions = Float32Array.of(
      0,
      0,
      0,
      5,
      -1,
      1,
      2,
      5,
      -5,
      0,
      0,
      0,
      -9,
      -36,
      9,
      5,
      -1,
      1,
    );
    const smooth = normalsByAngle(positions, [0, 1], 30);
    const sharp = normalsByAngle(positions, [0, 1], 29.999);
    expect(smooth.slice(0, 3)).toEqual(smooth.slice(9, 12));
    expect(sharp.slice(0, 3)).not.toEqual(sharp.slice(9, 12));
  });

  it("keeps a three-face edge sharp even when its third face is excluded", () => {
    const positions = Float32Array.of(...hinge(25), 0, 0, 0, 1, 0, 0, 0, 0, 1);
    expect(normalsByAngle(positions, [0, 1], 30)).toEqual(
      normalsByAngle(positions, [], 30),
    );
  });
});
