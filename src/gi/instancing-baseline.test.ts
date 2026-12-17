import { describe, expect, it } from "vitest";

import type { BaselineRecord } from "@/gi/instancing-baseline";
import {
  BASELINE_FIXTURES,
  formatBaselineTables,
  MIN_FRAME_INTERVALS,
  nearestRank,
  parseBaselineFixture,
  summarizeFrameIntervals,
  WALK_FRAMES,
  walkCameraAt,
} from "@/gi/instancing-baseline";

const sample = { rays: 100, visits: 2500, visitsPerRay: 25 };
const visits: BaselineRecord["bvhVisits"] = {
  primaryClosest: sample,
  secondaryClosest: sample,
  finiteVisibility: sample,
  environmentVisibility: sample,
};

const record = (
  fixture: BaselineRecord["fixture"],
  overrides: Partial<BaselineRecord> = {},
): BaselineRecord => ({
  fixture,
  adapter: "test adapter",
  renderSize: "640x360",
  storedTriangles: 1000,
  logicalTriangles: 1000,
  residentBytes: 2 * 1024 ** 2,
  peakBytes: 3 * 1024 ** 2,
  gpuPassMs: { gbuffer: 1.5 },
  bvhVisits: visits,
  frameTime: summarizeFrameIntervals(Array(MIN_FRAME_INTERVALS).fill(16)),
  referenceDifference: {
    relativeL2: 0.1,
    requestedDurationMs: 5000,
    actualDurationMs: 5010,
    frames: 120,
    referenceFrames: 1024,
  },
  ...overrides,
});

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

describe("formatBaselineTables", () => {
  it("prints one table per fixture with a column per device", () => {
    const devices = new Map([
      ["Desktop", BASELINE_FIXTURES.map((fixture) => record(fixture))],
      ["Fold5", BASELINE_FIXTURES.map((fixture) => record(fixture))],
    ]);
    const table = formatBaselineTables(devices);
    expect(table.match(/^### /gm)).toHaveLength(BASELINE_FIXTURES.length);
    expect(table).toContain("| Metric | Desktop | Fold5 |");
    expect(table).toContain("| Stored triangles | 1000 | 1000 |");
    expect(table).toContain("| Resident bytes | 2.00 MiB | 2.00 MiB |");
    expect(table).toContain("primaryClosest 25.00 (100 rays)");
  });

  it("prints unavailable with its reason, never a number", () => {
    const missing = record("city", {
      gpuPassMs: { unavailable: "no timestamp-query" },
      referenceDifference: { unavailable: "no reference" },
    });
    const table = formatBaselineTables(
      new Map([
        [
          "Desktop",
          [missing, ...BASELINE_FIXTURES.slice(1).map((f) => record(f))],
        ],
      ]),
    );
    expect(table).toContain("unavailable: no timestamp-query");
    expect(table).toContain("unavailable: no reference");
  });

  it("keeps only the first line of a multi-line reason", () => {
    const failed = record("city", {
      referenceDifference: { unavailable: "timed out\n    at renderer.ts:1" },
    });
    const table = formatBaselineTables(
      new Map([
        [
          "Desktop",
          [failed, ...BASELINE_FIXTURES.slice(1).map((f) => record(f))],
        ],
      ]),
    );
    expect(table).toContain("unavailable: timed out |");
    expect(table).not.toContain("renderer.ts");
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
