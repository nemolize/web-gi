import { describe, expect, it } from "vitest";

import { INSTANCING_FIXTURE_SCALE } from "@/gi/instancing-fixtures";
import { solarAngles } from "@/gi/sky-model";
import {
  makeStreetLowOccludersMesh,
  shadowAndLitPoints,
  STREET_LOW_OCCLUDERS_TIME,
  streetOccluders,
} from "@/gi/street-low-occluders";

const UNIT = 1 / INSTANCING_FIXTURE_SCALE.metresPerUnit;

describe("street low occluders", () => {
  it("holds a 20 cm and a 50 cm box on a ground", () => {
    const mesh = makeStreetLowOccludersMesh();
    const tops: number[] = [];
    for (let at = 1; at < mesh.positions.length; at += 3) {
      tops.push(mesh.positions[at] ?? 0);
    }
    const heights = [...new Set(tops)].sort((a, b) => a - b);
    expect(heights).toHaveLength(3);
    expect(heights[0]).toBe(0);
    expect((heights[1] ?? 0) / UNIT).toBeCloseTo(0.2, 4);
    expect((heights[2] ?? 0) / UNIT).toBeCloseTo(0.5, 4);
    expect(mesh.positions.length / 9).toBe(2 + 2 * 10);
  });

  it("keeps the sun low enough that each shadow is longer than its box is thick", () => {
    const { elevationDeg } = solarAngles(
      STREET_LOW_OCCLUDERS_TIME.sunDayOfYear,
      STREET_LOW_OCCLUDERS_TIME.sunHour,
      STREET_LOW_OCCLUDERS_TIME,
    );
    expect(elevationDeg).toBeGreaterThan(20);
    expect(elevationDeg).toBeLessThan(35);
  });

  it("compares a shadow patch with a lit patch the same distance from its box", () => {
    for (const occluder of streetOccluders()) {
      const { shadow, lit } = shadowAndLitPoints(occluder);
      expect(shadow.x).not.toBe(occluder.centre.x);
      expect(lit.x).toBe(shadow.x);
      expect(Math.abs(lit.z - occluder.centre.z) / UNIT).toBeGreaterThan(1.5);
    }
  });
});
