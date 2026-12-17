import type { OrbitCamera } from "@/gi/camera";
import { INSTANCING_FIXTURE_TIME } from "@/gi/instancing-fixtures";
import { vec3 } from "@/gi/math";
import type { MeshSceneVariant } from "@/gi/scene";
import type { RenderSettings } from "@/gi/settings";
import { DEFAULT_SETTINGS, sunTimePatch } from "@/gi/settings";

export const BASELINE_FIXTURES = ["city", "trees", "vending", "walk"] as const;
export type BaselineFixture = (typeof BASELINE_FIXTURES)[number];

export const BASELINE_FIXTURE_SCENES: Readonly<
  Record<BaselineFixture, MeshSceneVariant>
> = {
  city: "shinjuku",
  trees: "instancingTrees",
  vending: "instancingVending",
  walk: "shinjuku",
};

export const BASELINE_SETTINGS: Partial<RenderSettings> = {
  mode: "restir",
  restirMethod: "gi",
  lightingDivisor: 2,
  antiAliasing: "off",
  autoExposure: false,
  exposure: 1,
  glare: false,
  lensFlare: false,
  ...sunTimePatch(DEFAULT_SETTINGS, INSTANCING_FIXTURE_TIME),
};

export const BASELINE_RENDER_WIDTH = 640;
export const BASELINE_REFERENCE_FRAMES = 1_024;
export const BASELINE_COMPARISON_MS = 5_000;
export const MIN_FRAME_INTERVALS = 300;
export const SPIKE_RATIO = 2;
export const WALK_FRAMES = 600;

const degrees = (value: number): number => (value * Math.PI) / 180;

const CITY_VIEW = {
  radius: 1.2,
  yaw: degrees(30),
  pitch: degrees(26),
  fovY: degrees(40),
} as const;

export const BASELINE_CAMERAS: Readonly<
  Record<Exclude<BaselineFixture, "walk">, OrbitCamera>
> = {
  city: { ...CITY_VIEW, target: vec3(0.5, 0.1, 0.5) },
  trees: {
    target: vec3(0.5, 0.008, 0.5),
    radius: 0.4,
    yaw: degrees(25),
    pitch: degrees(20),
    fovY: degrees(40),
  },
  vending: {
    target: vec3(0.5, 0.002, 0.5),
    radius: 0.25,
    yaw: degrees(20),
    pitch: degrees(14),
    fovY: degrees(40),
  },
};

const WALK_WAYPOINTS: readonly OrbitCamera[] = [
  { ...CITY_VIEW, target: vec3(0.1, 0.1, 0.5) },
  { ...CITY_VIEW, target: vec3(0.9, 0.1, 0.5) },
];

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

export const walkCameraAt = (frame: number): OrbitCamera => {
  const last = WALK_WAYPOINTS.length - 1;
  const progress = Math.min(Math.max(frame / (WALK_FRAMES - 1), 0), 1) * last;
  const index = Math.min(Math.floor(progress), last - 1);
  const from = WALK_WAYPOINTS[index];
  const to = WALK_WAYPOINTS[index + 1];
  if (from === undefined || to === undefined) {
    throw new Error("A walk needs at least two waypoints");
  }
  const t = progress - index;
  return {
    target: vec3(
      mix(from.target.x, to.target.x, t),
      mix(from.target.y, to.target.y, t),
      mix(from.target.z, to.target.z, t),
    ),
    radius: mix(from.radius, to.radius, t),
    yaw: mix(from.yaw, to.yaw, t),
    pitch: mix(from.pitch, to.pitch, t),
    fovY: mix(from.fovY, to.fovY, t),
  };
};

export const BVH_RAY_TYPES = [
  "primaryClosest",
  "secondaryClosest",
  "finiteVisibility",
  "environmentVisibility",
] as const;
export type BvhRayType = (typeof BVH_RAY_TYPES)[number];

export type Unavailable = { readonly unavailable: string };
export type Metric<T> = T | Unavailable;

export const isUnavailable = <T>(metric: Metric<T>): metric is Unavailable =>
  typeof metric === "object" && metric !== null && "unavailable" in metric;

export type BvhVisitCount = {
  readonly rays: number;
  readonly visits: number;
  readonly visitsPerRay: number;
};

export type FrameIntervalSummary = {
  readonly intervals: number;
  readonly medianMs: number;
  readonly p95Ms: number;
  readonly p99Ms: number;
  readonly spikes: number;
};

export type ReferenceDifference = {
  readonly relativeL2: number;
  readonly requestedDurationMs: number;
  readonly actualDurationMs: number;
  readonly frames: number;
  readonly referenceFrames: number;
};

export type BaselineRecord = {
  readonly fixture: BaselineFixture;
  readonly adapter: string;
  readonly renderSize: string;
  readonly storedTriangles: number;
  readonly logicalTriangles: number;
  readonly residentBytes: number;
  readonly peakBytes: number;
  readonly gpuPassMs: Metric<Readonly<Record<string, number>>>;
  readonly bvhVisits: Metric<Readonly<Record<BvhRayType, BvhVisitCount>>>;
  readonly frameTime: Metric<FrameIntervalSummary>;
  readonly referenceDifference: Metric<ReferenceDifference>;
};

export const logicalTriangleCount = (storedTriangles: number): number =>
  storedTriangles;

export const nearestRank = (
  sortedAscending: readonly number[],
  percentile: number,
): number => {
  if (sortedAscending.length === 0) {
    throw new Error("A percentile needs at least one value");
  }
  const rank = Math.ceil((percentile / 100) * sortedAscending.length);
  return (
    sortedAscending[Math.min(Math.max(rank, 1), sortedAscending.length) - 1] ??
    0
  );
};

export const summarizeFrameIntervals = (
  intervalsMs: readonly number[],
): Metric<FrameIntervalSummary> => {
  if (intervalsMs.length < MIN_FRAME_INTERVALS) {
    return {
      unavailable: `${String(intervalsMs.length)} frame intervals, ${String(MIN_FRAME_INTERVALS)} needed`,
    };
  }
  const sorted = [...intervalsMs].sort((a, b) => a - b);
  const medianMs = nearestRank(sorted, 50);
  return {
    intervals: sorted.length,
    medianMs,
    p95Ms: nearestRank(sorted, 95),
    p99Ms: nearestRank(sorted, 99),
    spikes: sorted.filter((interval) => interval > SPIKE_RATIO * medianMs)
      .length,
  };
};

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
    const labels = baselineCells(
      columns.find((record) => record !== undefined) ??
        (() => {
          throw new Error(`No record for fixture ${fixture}`);
        })(),
    ).map(([label]) => label);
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

export const parseBaselineFixture = (value: string): BaselineFixture => {
  const fixture = BASELINE_FIXTURES.find((name) => name === value);
  if (fixture === undefined) {
    throw new Error(
      `Unknown fixture "${value}"; expected one of ${BASELINE_FIXTURES.join(", ")}`,
    );
  }
  return fixture;
};
