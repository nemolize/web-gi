import { BVH_RAY_TYPES } from "@/gi/bvh-visit-types";
import type { BaselineRecord } from "@/gi/instancing-baseline";
import {
  BASELINE_FIXTURES,
  isUnavailable,
  type Metric,
  SPIKE_RATIO,
} from "@/gi/instancing-baseline";

const MIB = 1024 ** 2;

const text = <T>(metric: Metric<T>, show: (value: T) => string): string =>
  isUnavailable(metric)
    ? `unavailable: ${metric.unavailable.split("\n")[0] ?? ""}`
    : show(metric);

const number = (value: number, digits = 2): string => value.toFixed(digits);

export const baselineCells = (
  record: BaselineRecord,
): readonly (readonly [string, string])[] => [
  ["Adapter", record.adapter],
  ["Render size", record.renderSize],
  ["Stored triangles", String(record.storedTriangles)],
  ["Logical triangles", String(record.logicalTriangles)],
  ["Resident bytes", `${number(record.residentBytes / MIB)} MiB`],
  ["Peak bytes", `${number(record.peakBytes / MIB)} MiB`],
  [
    "GPU time per pass (ms)",
    text(record.gpuPassMs, (passes) =>
      Object.entries(passes)
        .map(([pass, ms]) => `${pass} ${number(ms)}`)
        .join(", "),
    ),
  ],
  [
    "BVH node visits per ray",
    text(record.bvhVisits, (visits) =>
      BVH_RAY_TYPES.map(
        (type) =>
          `${type} ${number(visits[type].visitsPerRay)} (${String(visits[type].rays)} rays)`,
      ).join(", "),
    ),
  ],
  [
    "Frame time median / p95 / p99 (ms)",
    text(
      record.frameTime,
      ({ medianMs, p95Ms, p99Ms }) =>
        `${number(medianMs)} / ${number(p95Ms)} / ${number(p99Ms)}`,
    ),
  ],
  [
    `Frame intervals over ${String(SPIKE_RATIO)}x the median`,
    text(
      record.frameTime,
      ({ spikes, intervals }) => `${String(spikes)} of ${String(intervals)}`,
    ),
  ],
  [
    "Relative L2 against the reference",
    text(
      record.referenceDifference,
      ({ relativeL2, actualDurationMs, frames, referenceFrames }) =>
        `${number(relativeL2, 4)} (${number(actualDurationMs / 1000, 1)} s, ${String(frames)} frames, reference ${String(referenceFrames)})`,
    ),
  ],
];

const escapeCell = (value: string): string => value.replaceAll("|", "\\|");

export const formatBaselineTables = (
  recordsByDevice: ReadonlyMap<string, readonly BaselineRecord[]>,
): string => {
  const devices = [...recordsByDevice.keys()];
  const sections: string[] = [];
  for (const fixture of BASELINE_FIXTURES) {
    const columns = devices.map((device) =>
      recordsByDevice.get(device)?.find((record) => record.fixture === fixture),
    );
    const first = columns.find((record) => record !== undefined);
    if (first === undefined) continue;
    const labels = baselineCells(first).map(([label]) => label);
    const rows = labels.map((label, index) =>
      [
        label,
        ...columns.map((record) =>
          record === undefined
            ? "not measured"
            : escapeCell(baselineCells(record)[index]?.[1] ?? ""),
        ),
      ].join(" | "),
    );
    sections.push(
      [
        `### ${fixture}`,
        "",
        `| Metric | ${devices.join(" | ")} |`,
        `| --- | ${devices.map(() => "---").join(" | ")} |`,
        ...rows.map((row) => `| ${row} |`),
      ].join("\n"),
    );
  }
  return sections.join("\n\n");
};
