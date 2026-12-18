import { describe, expect, it } from "vitest";

import { vec3 } from "@/gi/math";
import { traceWorldClosest, traceWorldOccluded } from "@/gi/mesh-trace";
import {
  bruteForce,
  fixtureRays,
  fixtureWorld,
  type Vec,
} from "@/gi/mesh-world-fixture.test-helper";

describe("the two-level CPU mirror against the expanded copy", () => {
  const { world, expanded } = fixtureWorld();
  const rays = () => fixtureRays(1500);
  const asVec3 = ([x, y, z]: Vec) => vec3(x, y, z);

  it("names the same instance, triangle and distance for the closest hit", () => {
    let hits = 0;
    const seen = new Set<number>();
    for (const { ro, rd } of rays()) {
      const expected = bruteForce(expanded, ro, rd, 1e20);
      const actual = traceWorldClosest(world, asVec3(ro), asVec3(rd));
      expect(actual === undefined).toBe(expected === undefined);
      if (expected === undefined || actual === undefined) continue;
      hits++;
      seen.add(actual.instance);
      expect(actual.instance).toBe(expected.instance);
      expect(actual.triangle).toBe(expected.triangle);
      expect(Math.abs(actual.t - expected.t)).toBeLessThanOrEqual(
        1e-4 * expected.t,
      );
    }
    expect(hits).toBeGreaterThan(100);
    expect(seen.size).toBeGreaterThan(5);
  });

  it("answers any-hit just before and just after the closest surface", () => {
    let checked = 0;
    for (const { ro, rd } of rays()) {
      const closest = bruteForce(expanded, ro, rd, 1e20);
      if (closest === undefined) continue;
      checked++;
      for (const tMax of [closest.t * (1 - 1e-3), closest.t * (1 + 1e-3)]) {
        expect(traceWorldOccluded(world, asVec3(ro), asVec3(rd), tMax)).toBe(
          bruteForce(expanded, ro, rd, tMax) !== undefined,
        );
      }
    }
    expect(checked).toBeGreaterThan(100);
  });
});
