import { describe, expect, it } from "vitest";

import { INSTANCING_FIXTURE_SCALE } from "@/gi/instancing-fixtures";
import { dot, normalize, sub, vec3 } from "@/gi/math";
import {
  offsetAlongRay,
  originOffset,
  visibleSegmentLength,
} from "@/gi/ray-quad.test-helper";
import commonWgsl from "@/gi/shaders/common.wgsl?raw";
import { wgslConstant } from "@/gi/wgsl-constant.test-helper";

const shaderSources = import.meta.glob<string>(
  ["/src/gi/shaders/*.wgsl", "/e2e-tests/*.wgsl"],
  {
    query: "?raw",
    import: "default",
    eager: true,
  },
);

const CM = 0.01;
const metres = (units: number) =>
  units * INSTANCING_FIXTURE_SCALE.metresPerUnit;

describe("ray origin offset", () => {
  it("is at most 2 cm at 500 m per unit for origins within 2 units", () => {
    for (const extent of [0, 0.01, 0.5, 1, 2]) {
      const offset = originOffset(vec3(extent, -extent, extent / 2));
      expect(metres(offset)).toBeLessThanOrEqual(2 * CM);
      expect(offset).toBeGreaterThan(0);
    }
  });

  it("grows with the coordinate magnitude past the floor", () => {
    const near = originOffset(vec3(2, 0, 0));
    const far = originOffset(vec3(0, 0, -64));
    expect(far).toBeCloseTo(near * 32, 12);
  });

  it("holds the floor near the origin", () => {
    const floor = wgslConstant(commonWgsl, "ORIGIN_MIN_MAGNITUDE");
    expect(originOffset(vec3(0, 0, 0))).toBe(originOffset(vec3(floor, 0, 0)));
  });

  it("is a whole number of f32 spacings", () => {
    const spacing = wgslConstant(commonWgsl, "F32_ULP");
    const ulps = wgslConstant(commonWgsl, "ORIGIN_OFFSET_ULPS");
    expect(originOffset(vec3(1, 0, 0)) / spacing).toBeCloseTo(ulps, 9);
    expect(Number.isInteger(ulps)).toBe(true);
  });

  it("leaves a segment between two surface points shorter by both offsets", () => {
    const a = vec3(0.25, 0, 0.25);
    const b = vec3(0.75, 0, 0.25);
    expect(visibleSegmentLength(a, b)).toBeCloseTo(
      0.5 - originOffset(a) - originOffset(b),
      12,
    );
  });
});

describe("offset along a ray", () => {
  const p = vec3(0.5, 0.2, 0.5);
  const n = vec3(0, 1, 0);

  it("clears the surface by the origin offset for a ray steeper than the cosine floor", () => {
    for (const cosine of [1, 0.5, 0.1]) {
      const dir = normalize(vec3(Math.sqrt(1 - cosine * cosine), cosine, 0));
      const moved = offsetAlongRay(p, n, dir);
      expect(dot(sub(moved, p), n)).toBeCloseTo(originOffset(p), 12);
    }
  });

  it("stops growing for a ray flatter than the cosine floor", () => {
    const floor = wgslConstant(commonWgsl, "ORIGIN_MIN_COSINE");
    const flat = normalize(vec3(1, floor / 100, 0));
    const length = Math.hypot(
      ...Object.values(sub(offsetAlongRay(p, n, flat), p)),
    );
    expect(length).toBeCloseTo(originOffset(p) / floor, 12);
  });

  it("is the same step for a ray into the surface as out of it", () => {
    const out = normalize(vec3(1, 1, 0));
    const into = normalize(vec3(1, -1, 0));
    expect(dot(sub(offsetAlongRay(p, n, out), p), out)).toBeCloseTo(
      dot(sub(offsetAlongRay(p, n, into), p), into),
      12,
    );
  });
});

describe("shaders", () => {
  it("offset no ray origin, and accept no hit, by a model-unit constant", () => {
    const offending = Object.entries(shaderSources).flatMap(([path, source]) =>
      source
        .split("\n")
        .filter(
          (line) =>
            /\bRAY_EPS\b/.test(line) ||
            /[+-] *\w+(\.\w+)* *\* *SURFACE_EPS/.test(line),
        )
        .map((line) => `${path}: ${line.trim()}`),
    );
    expect(offending).toEqual([]);
  });
});
