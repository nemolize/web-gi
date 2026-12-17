import type { BvhRayType, BvhVisitCount } from "@/gi/bvh-visit-types";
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
  smoothMotion: false,
  lightingDivisor: 2,
  antiAliasing: "off",
  autoExposure: false,
  exposure: 1,
  glare: false,
  lensFlare: false,
  ...sunTimePatch(DEFAULT_SETTINGS, INSTANCING_FIXTURE_TIME),
};

export const BASELINE_RENDER_PIXELS = 640 * 480;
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

export type Unavailable = { readonly unavailable: string };
export type Metric<T> = T | Unavailable;

export const isUnavailable = <T>(metric: Metric<T>): metric is Unavailable =>
  typeof metric === "object" && metric !== null && "unavailable" in metric;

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

export const parseBaselineFixture = (value: string): BaselineFixture => {
  const fixture = BASELINE_FIXTURES.find((name) => name === value);
  if (fixture === undefined) {
    throw new Error(
      `Unknown fixture "${value}"; expected one of ${BASELINE_FIXTURES.join(", ")}`,
    );
  }
  return fixture;
};
