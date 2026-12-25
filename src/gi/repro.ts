import type { OrbitCamera } from "@/gi/camera";
import { MAX_EXTENT, MAX_PITCH } from "@/gi/camera";
import { meshSceneSource } from "@/gi/mesh-models";
import { MOON_AGE_RANGE } from "@/gi/moon";
import {
  isMeshScene,
  MESH_SCENE_VARIANTS,
  SCENE_VARIANTS,
  type SelectableScene,
} from "@/gi/scene";
import {
  CONTROLLED_SCENES,
  sceneControlSection,
  type SceneControlSettings,
  validSceneControlValue,
} from "@/gi/scene-controls";
import {
  ANTI_ALIASING_MODES,
  DEFAULT_SETTINGS,
  EXPOSURE_RANGE,
  LATITUDE_RANGE,
  LENS_FLARE_BLADES,
  LIGHTING_DIVISORS,
  LONGITUDE_RANGE,
  MATRIX_ATROUS_TANGENT_SIGMAS,
  RENDER_MODES,
  type RenderSettings,
  RESTIR_METHODS,
  SETTING_RANGES,
  SUN_AZIMUTH_RANGE,
  SUN_DAY_RANGE,
  SUN_ELEVATION_RANGE,
  SUN_HOUR_RANGE,
} from "@/gi/settings";

export const REPRO_PARAM = "repro";

/** Query parameters the renderer reads itself, outside `RenderSettings`. */
const RENDERER_PARAMS = [
  "atrous",
  "bdptDispatchPixels",
  "bdptPixels",
  "bdptSubmissionBatch",
  "bdptWorkgroupSize",
];

/** Recorded for whoever reproduces the frame; the app cannot resize a window. */
export type ReproView = {
  readonly width: number;
  readonly height: number;
  readonly devicePixelRatio: number;
};

export type Repro = {
  readonly settings: RenderSettings;
  readonly camera: OrbitCamera | null;
};

export const availableScene = (name: unknown): SelectableScene | undefined => {
  const scene = [...SCENE_VARIANTS, ...MESH_SCENE_VARIANTS].find(
    (variant) => variant === name,
  );
  if (scene === undefined) return undefined;
  return isMeshScene(scene) && meshSceneSource(scene) === undefined
    ? undefined
    : scene;
};

type Check<T> = (value: unknown) => value is T;

const oneOf =
  <T>(values: readonly T[]): Check<T> =>
  (value): value is T =>
    values.some((candidate) => candidate === value);

const within =
  ({ min, max }: { min: number; max: number }): Check<number> =>
  (value): value is number =>
    typeof value === "number" && value >= min && value <= max;

const integerWithin = (range: { min: number; max: number }): Check<number> => {
  const inRange = within(range);
  return (value): value is number => inRange(value) && Number.isInteger(value);
};

const boolean: Check<boolean> = (value): value is boolean =>
  typeof value === "boolean";

const sceneControl = (key: keyof SceneControlSettings): Check<number> => {
  const control = CONTROLLED_SCENES.flatMap(
    (scene) => sceneControlSection(scene)?.controls ?? [],
  ).find((candidate) => candidate.key === key);
  return (value): value is number =>
    control !== undefined &&
    typeof value === "number" &&
    validSceneControlValue(control, value);
};

/** A link is untrusted input: an unchecked bounce count alone can hang the GPU. */
const SETTING_CHECKS: {
  readonly [K in keyof RenderSettings]: Check<RenderSettings[K]>;
} = {
  scene: (value): value is SelectableScene =>
    availableScene(value) !== undefined,
  mode: oneOf(RENDER_MODES),
  restirMethod: oneOf(RESTIR_METHODS),
  diEnabled: boolean,
  diTemporal: boolean,
  diSpatial: boolean,
  giEnabled: boolean,
  giTemporal: boolean,
  giSpatial: boolean,
  denoise: boolean,
  diCandidates: integerWithin(SETTING_RANGES.diCandidates),
  spatialSamples: integerWithin(SETTING_RANGES.spatialSamples),
  spatialRadius: within(SETTING_RANGES.spatialRadius),
  atrousTangentSigma: within({
    min: SETTING_RANGES.atrousTangentSigma.min,
    // The comparison matrix sweeps past the slider.
    max: Math.max(...MATRIX_ATROUS_TANGENT_SIGMAS.map(Number)),
  }),
  maxBounces: integerWithin(SETTING_RANGES.maxBounces),
  maxHistory: integerWithin(SETTING_RANGES.maxHistory),
  resolutionScale: within(SETTING_RANGES.resolutionScale),
  smoothMotion: boolean,
  motionResolutionScale: within(SETTING_RANGES.motionResolutionScale),
  motionRestoreDelayMs: within(SETTING_RANGES.motionRestoreDelayMs),
  lightingDivisor: oneOf(LIGHTING_DIVISORS),
  autoExposure: boolean,
  exposure: within(EXPOSURE_RANGE),
  glare: boolean,
  lensFlare: boolean,
  lensFlareBlades: oneOf(LENS_FLARE_BLADES),
  antiAliasing: oneOf(ANTI_ALIASING_MODES),
  sunAzimuthDeg: within(SUN_AZIMUTH_RANGE),
  sunElevationDeg: within(SUN_ELEVATION_RANGE),
  sunDayOfYear: within(SUN_DAY_RANGE),
  sunHour: within(SUN_HOUR_RANGE),
  moonAgeDays: within(MOON_AGE_RANGE),
  latitudeDeg: within(LATITUDE_RANGE),
  longitudeDeg: within(LONGITUDE_RANGE),
  terrainSeed: sceneControl("terrainSeed"),
  terrainCells: sceneControl("terrainCells"),
  terrainRiverWidth: sceneControl("terrainRiverWidth"),
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const parseSettings = (raw: Record<string, unknown>): RenderSettings => {
  const rejected: string[] = [];
  const accepted = Object.entries(SETTING_CHECKS).flatMap(([key, check]) => {
    const value = raw[key];
    if (check(value)) return [[key, value]];
    rejected.push(key);
    return [];
  });
  if (rejected.length > 0) {
    console.warn(
      `Reproduction link: defaults used for ${rejected.join(", ")}.`,
    );
  }
  return { ...DEFAULT_SETTINGS, ...Object.fromEntries(accepted) };
};

const parseCamera = (raw: unknown): OrbitCamera | null => {
  if (!isRecord(raw) || !isRecord(raw["target"])) return null;
  const coordinate = within({ min: -MAX_EXTENT, max: MAX_EXTENT });
  const { x, y, z } = raw["target"];
  const { radius, yaw, pitch, fovY } = raw;
  if (
    !coordinate(x) ||
    !coordinate(y) ||
    !coordinate(z) ||
    !within({ min: Number.MIN_VALUE, max: MAX_EXTENT })(radius) ||
    !within({ min: -Number.MAX_VALUE, max: Number.MAX_VALUE })(yaw) ||
    !within({ min: -MAX_PITCH, max: MAX_PITCH })(pitch) ||
    !within({ min: Number.MIN_VALUE, max: Math.PI - 1e-3 })(fovY)
  )
    return null;
  return { target: { x, y, z }, radius, yaw, pitch, fovY };
};

export const reproFromSearch = (search: string): Repro | null => {
  const raw = new URLSearchParams(search).get(REPRO_PARAM);
  if (raw === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    console.warn(`Reproduction link ignored: ${error.message}`);
    return null;
  }
  if (!isRecord(parsed) || !isRecord(parsed["settings"])) {
    console.warn("Reproduction link ignored: it holds no settings.");
    return null;
  }
  const settings = parseSettings(parsed["settings"]);
  const camera =
    settings.scene === parsed["settings"]["scene"]
      ? parseCamera(parsed["camera"])
      : null;
  return { settings, camera };
};

export const reproUrl = (
  location: Pick<Location, "origin" | "pathname" | "search">,
  settings: RenderSettings,
  camera: OrbitCamera | null,
  view: ReproView | null,
): string => {
  const current = new URLSearchParams(location.search);
  const params = new URLSearchParams(
    RENDERER_PARAMS.flatMap((key) => {
      const value = current.get(key);
      return value === null ? [] : [[key, value]];
    }),
  );
  params.set(REPRO_PARAM, JSON.stringify({ settings, camera, view }));
  return `${location.origin}${location.pathname}?${params.toString()}`;
};
