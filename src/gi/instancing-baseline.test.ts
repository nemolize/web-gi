import { describe, expect, it } from "vitest";

import {
  BASELINE_FIXTURES,
  nearestRank,
  parseBaselineFixture,
  summarizeFrameIntervals,
  WALK_FRAMES,
  walkCameraAt,
} from "@/gi/instancing-baseline";

describe("nearestRank", () => {
  it("takes the smallest value covering the percentile", () => {
    const sorted = Array.from({ length: 100 }, (_, index) => index + 1);
    expect(nearestRank(sorted, 95)).toBe(95);
    expect(nearestRank(sorted, 99)).toBe(99);
    expect(nearestRank(sorted, 100)).toBe(100);
  });

  it("rejects an empty sample", () => {
    expect(() => nearestRank([], 95)).toThrow();
  });
});

describe("summarizeFrameIntervals", () => {
  it("reports p95, p99 and the intervals over twice the median", () => {
    const intervals = [
      ...Array(290).fill(10),
      ...[25, 26, 27, 28, 29, 30, 31, 32, 33, 90],
    ];
    expect(summarizeFrameIntervals(intervals)).toEqual({
      intervals: 300,
      medianMs: 10,
      p95Ms: 10,
      p99Ms: 31,
      spikes: 10,
    });
  });

  it("says unavailable below the minimum sample", () => {
    expect(summarizeFrameIntervals([16, 16])).toEqual({
      unavailable: "2 frame intervals, 300 needed",
    });
  });
});

describe("walkCameraAt", () => {
  it("starts and ends on the path and moves between", () => {
    const start = walkCameraAt(0);
    const end = walkCameraAt(WALK_FRAMES - 1);
    const middle = walkCameraAt(Math.floor(WALK_FRAMES / 2));
    expect(middle.target.x).toBeGreaterThan(start.target.x);
    expect(middle.target.x).toBeLessThan(end.target.x);
    expect(walkCameraAt(WALK_FRAMES + 50)).toEqual(end);
  });
});

describe("parseBaselineFixture", () => {
  it("accepts the four fixture names and rejects anything else", () => {
    for (const fixture of BASELINE_FIXTURES) {
      expect(parseBaselineFixture(fixture)).toBe(fixture);
    }
    expect(() => parseBaselineFixture("sponza")).toThrow(/Unknown fixture/);
  });
});
