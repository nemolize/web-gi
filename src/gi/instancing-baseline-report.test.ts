import { describe, expect, it } from "vitest";

import type { BaselineRecord } from "@/gi/instancing-baseline";
import {
  BASELINE_FIXTURES,
  MIN_FRAME_INTERVALS,
  summarizeFrameIntervals,
} from "@/gi/instancing-baseline";
import { formatBaselineTables } from "@/gi/instancing-baseline-report";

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

  it("skips a fixture no device recorded", () => {
    const table = formatBaselineTables(
      new Map([["Desktop", [record("city"), record("trees")]]]),
    );
    expect(table.match(/^### /gm)).toHaveLength(2);
    expect(table).not.toContain("### vending");
  });
});
