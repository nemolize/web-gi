import { FESTIVAL_SHRINE_TIME } from "@/gi/festival-shrine";
import { GENERATED_TERRAIN_TIME } from "@/gi/generated-terrain";
import { INSTANCING_FIXTURE_TIME } from "@/gi/instancing-fixtures";
import { FULL_MOON_AGE_DAYS } from "@/gi/moon";
import { ROOFTOP_CITY_TIME } from "@/gi/rooftop-city";
import type { SelectableScene } from "@/gi/scene";
import {
  CONTROLLED_SCENES,
  DEFAULT_SCENE_CONTROLS,
  sceneControlOverrides,
  type SceneControlSettings,
} from "@/gi/scene-controls";
import { solarAngles, TOKYO } from "@/gi/sky-model";
import { STREET_LOW_OCCLUDERS_TIME } from "@/gi/street-low-occluders";
import { SUNSET_DUNES_TIME } from "@/gi/sunset-dunes";
import { AUTO_EXPOSURE_MAX, AUTO_EXPOSURE_MIN } from "@/gi/tone";

export const RENDER_MODES = ["restir", "path-traced", "reference"] as const;
export type RenderMode = (typeof RENDER_MODES)[number];
export const RESTIR_METHODS = ["gi", "pt-fallback", "bdpt"] as const;
export type RestirMethod = (typeof RESTIR_METHODS)[number];
export const COMPARISON_MODES = ["restir", "path-traced"] as const;
export type ComparisonMode = (typeof COMPARISON_MODES)[number];
export const MATRIX_PRESETS = ["matrix", "probe"] as const;
export type MatrixPreset = (typeof MATRIX_PRESETS)[number];
export type AutoComparisonMode = ComparisonMode | MatrixPreset;

export const ANTI_ALIASING_MODES = ["off", "fxaa", "smaa", "taa"] as const;
export type AntiAliasing = (typeof ANTI_ALIASING_MODES)[number];

export const LENS_FLARE_BLADES = [0, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] as const;
export type LensFlareBlades = (typeof LENS_FLARE_BLADES)[number];
export const DEFAULT_LENS_FLARE_BLADES: LensFlareBlades = 0;

export const activeLensFlareBlades = (blades: number): LensFlareBlades =>
  LENS_FLARE_BLADES.find((allowed) => allowed === blades) ??
  DEFAULT_LENS_FLARE_BLADES;

export type RenderSettings = SceneControlSettings & {
  readonly scene: SelectableScene;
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
  readonly motionResolutionScale: number;
  readonly motionRestoreDelayMs: number;
  /** Render pixels per lighting pixel along each axis; 1 lights every pixel. */
  readonly lightingDivisor: LightingDivisor;
  /** Meter the exposure from the frame; `exposure` applies only when off. */
  readonly autoExposure: boolean;
  readonly exposure: number;
  readonly glare: boolean;
  readonly lensFlare: boolean;
  readonly lensFlareBlades: LensFlareBlades;
  readonly lensFlareImperfections: boolean;
  readonly antiAliasing: AntiAliasing;
  readonly sunAzimuthDeg: number;
  readonly sunElevationDeg: number;
  readonly sunDayOfYear: number;
  readonly sunHour: number;
  readonly moonAgeDays: number;
  readonly latitudeDeg: number;
  readonly longitudeDeg: number;
};

export const SUN_AZIMUTH_RANGE = { min: -180, max: 180 } as const;
export const SUN_ELEVATION_RANGE = { min: -20, max: 90 } as const;

const clampTo = (range: { min: number; max: number }, value: number): number =>
  Math.min(range.max, Math.max(range.min, value));

export const clampSunAzimuth = (degrees: number): number =>
  clampTo(SUN_AZIMUTH_RANGE, degrees);

export const clampSunElevation = (degrees: number): number =>
  clampTo(SUN_ELEVATION_RANGE, degrees);

/** What automatic exposure can reach, so the slider can show and take over any metered value. */
export const EXPOSURE_RANGE = {
  min: AUTO_EXPOSURE_MIN,
  max: AUTO_EXPOSURE_MAX,
} as const;
export const RESOLUTION_SCALE_RANGE = { min: 0.25, max: 1 } as const;
export const MOTION_RESOLUTION_SCALE_RANGE = { min: 0.25, max: 0.95 } as const;
export const MOTION_RESTORE_DELAY_RANGE = { min: 50, max: 1000 } as const;
export const DI_CANDIDATES_RANGE = { min: 1, max: 128 } as const;
export const MAX_BOUNCES_RANGE = { min: 1, max: 12 } as const;
export const SPATIAL_SAMPLES_RANGE = { min: 0, max: 32 } as const;
export const SPATIAL_RADIUS_RANGE = { min: 0.005, max: 0.16 } as const;
export const ATROUS_TANGENT_SIGMA_RANGE = { min: 0.02, max: 0.32 } as const;
export const MAX_HISTORY_RANGE = { min: 1, max: 1024 } as const;
export const SUN_DAY_RANGE = { min: 1, max: 365 } as const;
export const SUN_HOUR_RANGE = { min: 0, max: 24 } as const;

export const LATITUDE_RANGE = { min: -90, max: 90 } as const;
export const LONGITUDE_RANGE = { min: -180, max: 180 } as const;

type SunTime = Pick<
  RenderSettings,
  "sunDayOfYear" | "sunHour" | "latitudeDeg" | "longitudeDeg"
>;

export const sunTimePatch = (
  current: SunTime,
  change: Partial<SunTime>,
): Partial<RenderSettings> => {
  const next = { ...current, ...change };
  const { azimuthDeg, elevationDeg } = solarAngles(
    next.sunDayOfYear,
    next.sunHour,
    next,
  );
  return {
    ...change,
    sunAzimuthDeg: clampSunAzimuth(azimuthDeg),
    sunElevationDeg: clampSunElevation(elevationDeg),
  };
};

const SAN_FRANCISCO_TIME = {
  sunDayOfYear: 172,
  sunHour: 17.75,
  latitudeDeg: 37.8,
  longitudeDeg: -122.4,
};

const BERLIN_TIME = {
  sunDayOfYear: 172,
  sunHour: 18.25,
  latitudeDeg: 52.5,
  longitudeDeg: 13.4,
};

const SCENE_SUN_TIMES: Partial<Record<SelectableScene, Partial<SunTime>>> = {
  sunsetDunes: SUNSET_DUNES_TIME,
  rooftopCity: ROOFTOP_CITY_TIME,
  instancingTrees: INSTANCING_FIXTURE_TIME,
  instancingVending: INSTANCING_FIXTURE_TIME,
  streetLowOccluders: STREET_LOW_OCCLUDERS_TIME,
  generatedTerrain: GENERATED_TERRAIN_TIME,
  festivalShrine: FESTIVAL_SHRINE_TIME,
  sanFrancisco: SAN_FRANCISCO_TIME,
  berlin: BERLIN_TIME,
};

// Automatic brightness washes these scenes' skies out to white.
const SCENE_EXPOSURES: Partial<Record<SelectableScene, number>> = {
  sanFrancisco: 1.4,
  berlin: 0.85,
};

type Exposure = Pick<RenderSettings, "autoExposure" | "exposure">;

const fixedExposure = (scene: SelectableScene): Exposure | undefined => {
  const exposure = SCENE_EXPOSURES[scene];
  return exposure === undefined ? undefined : { autoExposure: false, exposure };
};

// What the viewer had before a scene above replaced it.
let viewerExposure: Exposure | undefined;
let viewerSun: SunTime | undefined;

const exposurePatch = (
  scene: SelectableScene,
  current: SunTime & Exposure & Pick<RenderSettings, "scene">,
): Partial<RenderSettings> => {
  const fixed = fixedExposure(scene);
  const wasFixed = SCENE_EXPOSURES[current.scene] !== undefined;
  if (fixed !== undefined) {
    if (!wasFixed) {
      const { autoExposure, exposure } = current;
      viewerExposure = { autoExposure, exposure };
      const { sunDayOfYear, sunHour, latitudeDeg, longitudeDeg } = current;
      viewerSun = { sunDayOfYear, sunHour, latitudeDeg, longitudeDeg };
    }
    return fixed;
  }
  if (!wasFixed) return {};
  return (
    viewerExposure ?? {
      autoExposure: DEFAULT_SETTINGS.autoExposure,
      exposure: DEFAULT_SETTINGS.exposure,
    }
  );
};

export const sceneChangePatch = (
  scene: SelectableScene,
  current: SunTime & Exposure & Pick<RenderSettings, "scene">,
): Partial<RenderSettings> => ({
  scene,
  ...exposurePatch(scene, current),
  ...sunTimePatch(current, SCENE_SUN_TIMES[scene] ?? {}),
});

export const sceneRevertPatch = (
  shown: SelectableScene,
  current: RenderSettings,
): Partial<RenderSettings> => ({
  ...sceneChangePatch(shown, current),
  // A scene with its own exposure also has its own sun, which stays.
  ...(SCENE_EXPOSURES[current.scene] === undefined ||
  SCENE_EXPOSURES[shown] !== undefined
    ? {}
    : sunTimePatch(
        current,
        // A link opens such a scene with no sun of the viewer's to go back to.
        viewerSun ?? {
          sunDayOfYear: DEFAULT_SETTINGS.sunDayOfYear,
          sunHour: DEFAULT_SETTINGS.sunHour,
          latitudeDeg: DEFAULT_SETTINGS.latitudeDeg,
          longitudeDeg: DEFAULT_SETTINGS.longitudeDeg,
        },
      )),
});

const DEFAULT_SUN = solarAngles(172, 15);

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
  motionResolutionScale: 0.5,
  motionRestoreDelayMs: 200,
  lightingDivisor: 2,
  autoExposure: true,
  exposure: 1,
  glare: true,
  lensFlare: true,
  lensFlareBlades: DEFAULT_LENS_FLARE_BLADES,
  lensFlareImperfections: false,
  antiAliasing: "fxaa",
  sunAzimuthDeg: DEFAULT_SUN.azimuthDeg,
  sunElevationDeg: DEFAULT_SUN.elevationDeg,
  sunDayOfYear: 172,
  sunHour: 15,
  moonAgeDays: FULL_MOON_AGE_DAYS,
  latitudeDeg: TOKYO.latitudeDeg,
  longitudeDeg: TOKYO.longitudeDeg,
  ...DEFAULT_SCENE_CONTROLS,
};

export const sceneDefaultSettings = (
  scene: SelectableScene,
): RenderSettings => ({
  ...DEFAULT_SETTINGS,
  scene,
  ...fixedExposure(scene),
  ...sunTimePatch(DEFAULT_SETTINGS, SCENE_SUN_TIMES[scene] ?? {}),
});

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

export const isBenchmarkLink = (params: URLSearchParams): boolean =>
  ["preset", "compare", "measure"].some((key) => params.has(key));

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
  if (!isBenchmarkLink(sanitized)) {
    const scene = enumValue(source, "scene", CONTROLLED_SCENES);
    if (scene !== undefined) {
      sanitized.set("scene", scene);
      for (const [key, value] of Object.entries(
        sceneControlOverrides(scene, source),
      )) {
        sanitized.set(key, String(value));
      }
    }
  }
  return sanitized;
};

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
  const scene = enumValue(params, "scene", CONTROLLED_SCENES);
  return {
    ...base,
    ...(scene === undefined
      ? {}
      : {
          ...sceneChangePatch(scene, base),
          ...sceneControlOverrides(scene, params),
        }),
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
/** Set from the scene, not the settings: it has glass shapes. */
export const FLAG_HAS_GLASS = 1 << 9;
export const FLAG_REFERENCE = 1 << 10;
export const FLAG_GLARE = 1 << 11;
export const FLAG_LENS_FLARE = 1 << 12;
export const FLAG_HAS_MESH = 1 << 13;
export const FLAG_COMPOSITED = 1 << 14;
export const FLAG_PATH_TRACED = 1 << 15;
/** The lighting divisor sits in the three bits from here up; zero reads as 1. */
export const LIGHTING_DIVISOR_SHIFT = 16;
export const FLAG_HAS_WATER = 1 << 19;
export const FLAG_HAS_MIRROR = 1 << 20;
export const LENS_FLARE_BLADES_SHIFT = 21;
export const FLAG_LENS_FLARE_IMPERFECTIONS = 1 << 25;
export const LIGHTING_DIVISORS = [1, 2, 3, 4] as const;
export type LightingDivisor = (typeof LIGHTING_DIVISORS)[number];

export const supportsReducedLighting = (
  settings: Pick<RenderSettings, "mode" | "restirMethod">,
): boolean =>
  settings.mode !== "reference" &&
  !(settings.mode === "restir" && settings.restirMethod === "bdpt");

export const activeLightingDivisor = (
  settings: Pick<RenderSettings, "mode" | "restirMethod"> & {
    /** Wider than the type: `window.__gi.configure` can pass any number. */
    readonly lightingDivisor: number;
  },
): number =>
  supportsReducedLighting(settings) &&
  LIGHTING_DIVISORS.some((divisor) => divisor === settings.lightingDivisor)
    ? settings.lightingDivisor
    : 1;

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
    : 0) |
  (settings.mode === "reference" ? FLAG_REFERENCE : 0) |
  (settings.mode === "path-traced" ? FLAG_PATH_TRACED : 0) |
  (settings.glare ? FLAG_GLARE : 0) |
  (settings.lensFlare ? FLAG_LENS_FLARE : 0) |
  (settings.lensFlareImperfections ? FLAG_LENS_FLARE_IMPERFECTIONS : 0) |
  (activeLightingDivisor(settings) * 2 ** LIGHTING_DIVISOR_SHIFT +
    activeLensFlareBlades(settings.lensFlareBlades) *
      2 ** LENS_FLARE_BLADES_SHIFT);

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
  "lightingDivisor",
] as const satisfies readonly (keyof RenderSettings)[];

const SUN_KEYS = [
  "sunAzimuthDeg",
  "sunElevationDeg",
  "sunDayOfYear",
  "sunHour",
  "moonAgeDays",
  "latitudeDeg",
  "longitudeDeg",
] as const satisfies readonly (keyof RenderSettings)[];

export const sunOnlyChange = (
  previous: RenderSettings,
  next: RenderSettings,
): boolean => {
  const sunKeys: readonly string[] = SUN_KEYS;
  return Object.keys(next).every(
    (key) =>
      sunKeys.includes(key) ||
      Reflect.get(previous, key) === Reflect.get(next, key),
  );
};

const DISPLAY_KEYS: readonly string[] = [
  "glare",
  "lensFlare",
  "lensFlareBlades",
  "lensFlareImperfections",
  "antiAliasing",
];

export const antiAliasingApplies = (
  settings: Pick<RenderSettings, "mode" | "restirMethod">,
): boolean =>
  settings.mode !== "reference" &&
  !(settings.mode === "restir" && settings.restirMethod === "bdpt");

export const activeAntiAliasing = (
  settings: Pick<RenderSettings, "mode" | "restirMethod" | "antiAliasing">,
): AntiAliasing =>
  antiAliasingApplies(settings) ? settings.antiAliasing : "off";

const TAA_KEEPING_KEYS: readonly string[] = [
  ...DISPLAY_KEYS,
  "exposure",
  "autoExposure",
];

/** Any change but display and exposure ones alters the composite TAA has accumulated. */
export const taaHistoryInvalidated = (
  previous: RenderSettings,
  next: RenderSettings,
): boolean =>
  Object.keys(next).some(
    (key) =>
      !TAA_KEEPING_KEYS.includes(key) &&
      Reflect.get(previous, key) !== Reflect.get(next, key),
  );

export const displayOnlyChange = (
  previous: RenderSettings,
  next: RenderSettings,
): boolean =>
  Object.keys(next).every(
    (key) =>
      DISPLAY_KEYS.includes(key) ||
      Reflect.get(previous, key) === Reflect.get(next, key),
  );

/** Every changed key is display-only, or a sun key while the sun lights nothing. */
export const harmlessChange = (
  previous: RenderSettings,
  next: RenderSettings,
  sunMatters: boolean,
): boolean => {
  const sunKeys: readonly string[] = sunMatters ? [] : SUN_KEYS;
  return Object.keys(next).every(
    (key) =>
      DISPLAY_KEYS.includes(key) ||
      sunKeys.includes(key) ||
      Reflect.get(previous, key) === Reflect.get(next, key),
  );
};

export const requiresAccumulationReset = (
  previous: RenderSettings,
  next: RenderSettings,
  sunMatters = true,
): boolean =>
  [...ACCUMULATION_KEYS, ...(sunMatters ? SUN_KEYS : [])].some(
    (key) => previous[key] !== next[key],
  );
