import { describe, expect, it } from "vitest";

import { vec3 } from "@/gi/math";

import type { Layer } from "./plateau-mesh";
import { beam, box } from "./sf-solids";

const signedVolume = (layers: readonly Layer[]): number =>
  layers.reduce((sum, { triangle: { corners: k } }) => {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = k;
    const determinant =
      ax * (by * cz - bz * cy) -
      ay * (bx * cz - bz * cx) +
      az * (bx * cy - by * cx);
    return sum + determinant / 6;
  }, 0);

describe("solid shapes", () => {
  it("builds a closed outward box of the asked size", () => {
    const layers = box([5, 6, 7], [2, 3, 4], 1);

    expect(layers).toHaveLength(12);
    expect(signedVolume(layers)).toBeCloseTo(24);
    const xs = layers.flatMap(({ triangle: { corners: k } }) => [k[0], k[3]]);
    expect([Math.min(...xs), Math.max(...xs)]).toEqual([4, 6]);
  });

  it.each([
    ["level", vec3(10, 0, 0)],
    ["sloped", vec3(6, 0, 8)],
    ["upright", vec3(0, 0, -10)],
  ])("faces outward along a %s bar", (_, to) => {
    expect(signedVolume(beam(vec3(0, 0, 0), to, 2, 3, 0))).toBeCloseTo(60);
  });
});
