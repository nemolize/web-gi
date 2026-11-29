import type { SceneVariant } from "@/gi/scene";
import { NO_SUN } from "@/gi/scene";

export const RENDER_MODES = ["restir", "path-traced", "reference"] as const;
export type RenderMode = (typeof RENDER_MODES)[number];
export const RESTIR_METHODS = ["gi", "pt-fallback", "bdpt"] as const;
export type RestirMethod = (typeof RESTIR_METHODS)[number];
export const COMPARISON_MODES = ["restir", "path-traced"] as const;
export type ComparisonMode = (typeof COMPARISON_MODES)[number];
export const MATRIX_PRESETS = ["matrix", "probe"] as const;
export type MatrixPreset = (typeof MATRIX_PRESETS)[number];
export type AutoComparisonMode = ComparisonMode | MatrixPreset;

export type RenderSettings = {
  readonly scene: SceneVariant;
  readonly mode: RenderMode;
  readonly restirMethod: RestirMethod;
  readonly diEnabled: boolean;
  readonly diTemporal: boolean;
  readonly diSpatial: boolean;
  readonly giEnabled: boolean;
  readonly giTemporal: boolean;
  readonly giSpatial: boolean;
  readonly denoise: boolean;
  /** RIS candidates drawn per pixel per frame for direct lighting. */
  readonly diCandidates: number;
  /** Neighbours visited per spatial reuse pass. */
  readonly spatialSamples: number;
  /** Spatial reuse radius in world units (#90): both the disc the shaders
   * sample and the in-plane distance at which a neighbour is rejected. */
  readonly spatialRadius: number;
  /** World-distance falloff on how far along a surface an a-trous tap counts. */
  readonly atrousTangentSigma: number;
  /** Bounces traced when evaluating the radiance of a GI sample point. */
  readonly maxBounces: number;
  /** Upper bound on the temporal accumulation window, in frames. */
  readonly maxHistory: number;
  readonly resolutionScale: number;
  readonly smoothMotion: boolean;
  readonly exposure: number;
  readonly sunAzimuthDeg: number;
  /** Sun elevation above the horizon, in degrees. */
  readonly sunElevationDeg: number;
};

export const DEFAULT_SETTINGS: RenderSettings = {
  scene: "classic",
  mode: "restir",
  restirMethod: "pt-fallback",
  diEnabled: true,
  diTemporal: true,
  diSpatial: true,
  giEnabled: true,
  giTemporal: true,
  giSpatial: true,
  denoise: true,
  diCandidates: 8,
  spatialSamples: 4,
  spatialRadius: 0.04,
  atrousTangentSigma: 0.08,
  maxBounces: 3,
  maxHistory: 512,
  resolutionScale: 0.75,
  smoothMotion: true,
  exposure: 1,
  sunAzimuthDeg: NO_SUN.azimuthDeg,
  sunElevationDeg: NO_SUN.elevationDeg,
};

const HEAVY_SETTINGS: Partial<RenderSettings> = {
  scene: "manyLights",
  diCandidates: 32,
  spatialSamples: 8,
  maxBounces: 6,
  resolutionScale: 0.75,
};

/**
 * Allowlisted, not parsed: an unrecognised value must drop out of the recorded
 * `url` rather than round to one nobody chose (#80).
 */
export const MATRIX_RESOLUTION_SCALES = [
  "0.25",
  "0.3",
  "0.35",
  "0.4",
  "0.5",
  "0.6",
  "0.75",
  "1",
] as const;

/** World units since #90, bracketing the 0.04 the guard was derived at back
 * when it was a separate constant — this sweep now moves the guard with it. */
export const MATRIX_SPATIAL_RADII = [
  "0.005",
  "0.01",
  "0.02",
  "0.03",
  "0.04",
  "0.06",
  "0.08",
  "0.12",
  "0.16",
] as const;

/** `0` degenerates both spatial passes to 1/Z pass-through; #90's discriminator. */
export const MATRIX_SPATIAL_SAMPLES = [
  "0",
  "1",
  "2",
  "4",
  "8",
  "16",
  "32",
] as const;

export const MATRIX_DI_CANDIDATES = ["8", "16", "32", "64", "128"] as const;

export const MATRIX_BOUNCE_COUNTS = [
  "1",
  "2",
  "3",
  "4",
  "6",
  "8",
  "12",
] as const;

export const MATRIX_REPEAT_COUNTS = ["4", "8", "12"] as const;

export const MATRIX_REFERENCE_FRAME_COUNTS = ["1024", "2048", "4096"] as const;

export const MATRIX_DURATION_SECONDS = ["5", "10", "20"] as const;

/** Spans the kernel's own head-on reach at either end; `0.08` is the default. */
export const MATRIX_ATROUS_TANGENT_SIGMAS = [
  "0.02",
  "0.04",
  "0.08",
  "0.16",
  "0.32",
  "1000",
] as const;

type NumericSettingKey = {
  [K in keyof RenderSettings]: RenderSettings[K] extends number ? K : never;
}[keyof RenderSettings];

/** `key` is numeric-only: the value reaches settings through `Number()`. */
const MATRIX_OVERRIDES = [
  { param: "scale", key: "resolutionScale", values: MATRIX_RESOLUTION_SCALES },
  { param: "radius", key: "spatialRadius", values: MATRIX_SPATIAL_RADII },
  {
    param: "tangent",
    key: "atrousTangentSigma",
    values: MATRIX_ATROUS_TANGENT_SIGMAS,
  },
  { param: "samples", key: "spatialSamples", values: MATRIX_SPATIAL_SAMPLES },
  { param: "candidates", key: "diCandidates", values: MATRIX_DI_CANDIDATES },
  { param: "bounces", key: "maxBounces", values: MATRIX_BOUNCE_COUNTS },
] as const satisfies readonly {
  readonly param: string;
  readonly key: NumericSettingKey;
  readonly values: readonly string[];
}[];

const enumValue = <T extends string>(
  params: URLSearchParams,
  key: string,
  values: readonly T[],
): T | undefined => {
  const value = params.get(key);
  return value !== null && values.some((candidate) => candidate === value)
    ? values.find((candidate) => candidate === value)
    : undefined;
};

export const sanitizedRenderQueryParams = (search: string): URLSearchParams => {
  const source = new URLSearchParams(search);
  const sanitized = new URLSearchParams();
  const workgroup = enumValue(source, "bdptWorkgroupSize", ["1", "4", "8"]);
  if (workgroup !== undefined) sanitized.set("bdptWorkgroupSize", workgroup);
  const dispatch = source.get("bdptDispatchPixels");
  if (
    dispatch !== null &&
    /^(0|[1-9][0-9]*)$/.test(dispatch) &&
    Number.isSafeInteger(Number(dispatch))
  )
    sanitized.set(
      "bdptDispatchPixels",
      String(
        Number(dispatch) === 0
          ? 0
          : Math.max(64, Math.min(Number(dispatch), 1_000_000)),
      ),
    );
  const restirMethod = enumValue(source, "restir", RESTIR_METHODS);
  if (restirMethod !== undefined) sanitized.set("restir", restirMethod);
  for (const key of ["temporal", "spatial", "denoise"]) {
    const value = enumValue(source, key, ["on", "off"]);
    if (value !== undefined) sanitized.set(key, value);
  }
  const matrix = enumValue(source, "preset", MATRIX_PRESETS);
  if (matrix !== undefined) {
    sanitized.set("preset", matrix);
    if (matrix === "matrix") {
      const repeats = enumValue(source, "repeats", MATRIX_REPEAT_COUNTS);
      if (repeats !== undefined) sanitized.set("repeats", repeats);
      const reference = enumValue(
        source,
        "reference",
        MATRIX_REFERENCE_FRAME_COUNTS,
      );
      if (reference !== undefined) sanitized.set("reference", reference);
      const duration = enumValue(source, "duration", MATRIX_DURATION_SECONDS);
      if (duration !== undefined) sanitized.set("duration", duration);
    }
    for (const { param, values } of MATRIX_OVERRIDES) {
      const value = enumValue(source, param, values);
      if (value !== undefined) sanitized.set(param, value);
    }
    return sanitized;
  }
  if (source.get("preset") === "heavy") {
    sanitized.set("preset", "heavy");
  }
  const comparison = enumValue(source, "compare", COMPARISON_MODES);
  if (comparison !== undefined) {
    sanitized.set("compare", comparison);
  } else {
    const mode = enumValue(source, "mode", RENDER_MODES);
    if (mode !== undefined) sanitized.set("mode", mode);
    if (source.get("measure") === "auto") {
      sanitized.set("measure", "auto");
    }
  }
  return sanitized;
};

/** Query settings are initial conditions; panel changes remain session-local. */
export const settingsFromSearch = (search: string): RenderSettings => {
  const params = sanitizedRenderQueryParams(search);
  const preset = params.get("preset");
  const base =
    preset === null
      ? { ...DEFAULT_SETTINGS }
      : { ...DEFAULT_SETTINGS, ...HEAVY_SETTINGS };
  const overrides = Object.fromEntries(
    MATRIX_OVERRIDES.flatMap(({ param, key }) => {
      const value = params.get(param);
      return value === null ? [] : [[key, Number(value)]];
    }),
  );
  const toggle = (key: string, fallback: boolean): boolean =>
    params.has(key) ? params.get(key) === "on" : fallback;
  return {
    ...base,
    ...overrides,
    diTemporal: toggle("temporal", base.diTemporal),
    giTemporal: toggle("temporal", base.giTemporal),
    diSpatial: toggle("spatial", base.diSpatial),
    giSpatial: toggle("spatial", base.giSpatial),
    denoise: toggle("denoise", base.denoise),
    restirMethod:
      enumValue(params, "restir", RESTIR_METHODS) ?? base.restirMethod,
    mode:
      autoComparisonMode(params) === null
        ? (enumValue(params, "mode", RENDER_MODES) ?? base.mode)
        : "reference",
  };
};

export const shouldAutoMeasure = (search: string): boolean =>
  sanitizedRenderQueryParams(search).get("measure") === "auto";

export const autoComparisonMode = (
  search: string | URLSearchParams,
): AutoComparisonMode | null => {
  const params =
    typeof search === "string" ? new URLSearchParams(search) : search;
  return (
    enumValue(params, "preset", MATRIX_PRESETS) ??
    enumValue(params, "compare", COMPARISON_MODES) ??
    null
  );
};

export const FLAG_DI_ENABLED = 1 << 0;
export const FLAG_DI_TEMPORAL = 1 << 1;
export const FLAG_DI_SPATIAL = 1 << 2;
export const FLAG_GI_ENABLED = 1 << 3;
export const FLAG_GI_TEMPORAL = 1 << 4;
export const FLAG_GI_SPATIAL = 1 << 5;
export const FLAG_DENOISE = 1 << 6;
export const FLAG_PT_FALLBACK = 1 << 7;
export const FLAG_BDPT = 1 << 8;

export const packFlags = (settings: RenderSettings): number =>
  (settings.diEnabled ? FLAG_DI_ENABLED : 0) |
  (settings.diTemporal ? FLAG_DI_TEMPORAL : 0) |
  (settings.diSpatial ? FLAG_DI_SPATIAL : 0) |
  (settings.giEnabled ? FLAG_GI_ENABLED : 0) |
  (settings.giTemporal ? FLAG_GI_TEMPORAL : 0) |
  (settings.giSpatial ? FLAG_GI_SPATIAL : 0) |
  (settings.denoise ? FLAG_DENOISE : 0) |
  (settings.restirMethod === "pt-fallback" ? FLAG_PT_FALLBACK : 0) |
  (settings.mode === "restir" && settings.restirMethod === "bdpt"
    ? FLAG_BDPT
    : 0);

const ACCUMULATION_KEYS = [
  "scene",
  "mode",
  "restirMethod",
  "diEnabled",
  "diTemporal",
  "diSpatial",
  "giEnabled",
  "giTemporal",
  "giSpatial",
  "diCandidates",
  "spatialSamples",
  "spatialRadius",
  "maxBounces",
  "resolutionScale",
  "sunAzimuthDeg",
  "sunElevationDeg",
] as const satisfies readonly (keyof RenderSettings)[];

export const requiresAccumulationReset = (
  previous: RenderSettings,
  next: RenderSettings,
): boolean => ACCUMULATION_KEYS.some((key) => previous[key] !== next[key]);
