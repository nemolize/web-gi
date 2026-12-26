import type { MoonDisc } from "@/gi/moon-disc";
import { moonDisc } from "@/gi/moon-disc";
import type { Scene } from "@/gi/scene";
import { scenePrototypes, sunDirection } from "@/gi/scene";
import {
  clampSunAzimuth,
  clampSunElevation,
  FLAG_HAS_GLASS,
  FLAG_HAS_MESH,
  FLAG_HAS_MIRROR,
  FLAG_HAS_WATER,
} from "@/gi/settings";
import type { BodyLight, SkyLightSettings } from "@/gi/sky-light";
import { skyLight } from "@/gi/sky-light";
import { SKY_LUT_TEXELS } from "@/gi/sky-table";
import { HISTOGRAM_BINS, type ToneCurve } from "@/gi/tone-map";

export const RESERVOIR_STRIDE_OFFSET = 288;
export const WATER_PHASE_OFFSET = 292;
export const SKY_LUT_OFFSET = 304;

/** Left 0 unless metered; the display shader then shows the exposed radiance linearly. */
export const TONE_CURVE_OFFSET = SKY_LUT_OFFSET + 16 * SKY_LUT_TEXELS;
const TONE_RANGE_FLOATS = 4;
const TONE_TABLE_FLOATS = 4 * 26;
const TONE_SHOULDER_FLOATS = 4;
export const TONE_CURVE_BYTES =
  4 * (TONE_RANGE_FLOATS + TONE_TABLE_FLOATS + TONE_SHOULDER_FLOATS);
export const MOON_LANES_OFFSET = TONE_CURVE_OFFSET + TONE_CURVE_BYTES;

export const MOON_SKY_LUT_OFFSET = MOON_LANES_OFFSET + 16 * 4;

export const UNIFORM_BYTES = MOON_SKY_LUT_OFFSET + 16 * SKY_LUT_TEXELS;

export const SKY_LANES_OFFSET = 224;

export const createUniformData = (): ArrayBuffer =>
  new ArrayBuffer(UNIFORM_BYTES);

export const sceneFlags = (
  scene: Pick<Scene, "glassShapes" | "mesh" | "world">,
): number =>
  (scene.glassShapes.length > 0 ? FLAG_HAS_GLASS : 0) |
  (scene.mesh === undefined ? 0 : FLAG_HAS_MESH) |
  (scenePrototypes(scene).some(({ mesh }) =>
    mesh.materials.some(({ surface }) => surface === "water"),
  )
    ? FLAG_HAS_WATER
    : 0) |
  (scenePrototypes(scene).some(({ mesh }) =>
    mesh.materials.some(({ surface }) => surface === "mirror"),
  )
    ? FLAG_HAS_MIRROR
    : 0);

type LaneWriter = (
  offset: number,
  index: number,
  x: number,
  y: number,
  z: number,
  w?: number,
) => void;

const writeMoon = (
  view: DataView,
  lane: LaneWriter,
  disc: MoonDisc | undefined,
  light: BodyLight | undefined,
): void => {
  const zero = { x: 0, y: 0, z: 0 };
  const direction = disc?.direction ?? zero;
  const radiance = disc?.radianceScale ?? zero;
  const toSun = disc?.toSun ?? zero;
  const irradiance = light?.irradiance ?? zero;
  lane(
    MOON_LANES_OFFSET,
    0,
    direction.x,
    direction.y,
    direction.z,
    light === undefined ? 0 : 1,
  );
  lane(
    MOON_LANES_OFFSET,
    1,
    radiance.x,
    radiance.y,
    radiance.z,
    disc?.earthshine ?? 0,
  );
  lane(MOON_LANES_OFFSET, 2, toSun.x, toSun.y, toSun.z);
  lane(
    MOON_LANES_OFFSET,
    3,
    irradiance.x,
    irradiance.y,
    irradiance.z,
    light?.visible ?? 0,
  );
  if (light !== undefined) {
    writeSkyTable(view, MOON_SKY_LUT_OFFSET, light.table);
  }
};

const writeSkyTable = (
  view: DataView,
  offset: number,
  table: Float32Array,
): void => {
  new Float32Array(view.buffer, view.byteOffset + offset, table.length).set(
    table,
  );
};

export const writeSkyAndBodies = (
  view: DataView,
  scene: Scene,
  settings: SkyLightSettings,
): void => {
  const lane = (
    offset: number,
    index: number,
    x: number,
    y: number,
    z: number,
    w = 0,
  ): void => {
    const base = offset + index * 16;
    view.setFloat32(base, x, true);
    view.setFloat32(base + 4, y, true);
    view.setFloat32(base + 8, z, true);
    view.setFloat32(base + 12, w, true);
  };
  const { horizon, zenith, atmosphere } = scene.sky;
  lane(
    SKY_LANES_OFFSET,
    0,
    horizon.x,
    horizon.y,
    horizon.z,
    atmosphere ? 1 : 0,
  );
  let toSun = sunDirection(
    clampSunAzimuth(settings.sunAzimuthDeg),
    clampSunElevation(settings.sunElevationDeg),
  );
  let { irradiance } = scene.sun;
  let visible = 1;
  let disc: MoonDisc | undefined;
  let moonLight: BodyLight | undefined;
  if (atmosphere !== undefined) {
    const { sun, moon } = skyLight(scene.sun.irradiance, settings);
    toSun = sunDirection(sun.azimuthDeg, sun.elevationDeg);
    irradiance = sun.irradiance;
    writeSkyTable(view, SKY_LUT_OFFSET, sun.table);
    visible = sun.visible;
    disc = moonDisc(scene.sun.irradiance, settings);
    moonLight = moon;
  }
  writeMoon(view, lane, disc, moonLight);
  lane(SKY_LANES_OFFSET, 2, toSun.x, toSun.y, toSun.z);
  lane(SKY_LANES_OFFSET, 1, zenith.x, zenith.y, zenith.z);
  lane(SKY_LANES_OFFSET, 3, irradiance.x, irradiance.y, irradiance.z, visible);
};

const TONE_SHOULDER_FLOAT_OFFSET = TONE_RANGE_FLOATS + TONE_TABLE_FLOATS;

/** `toneRange`, `toneTable` then `toneShoulder` of the uniforms; without a curve only the built flag is cleared. */
export const writeToneCurve = (
  view: DataView,
  offset: number,
  curve: ToneCurve | null,
): void => {
  if (curve === null) {
    view.setFloat32(offset + 8, 0, true);
    return;
  }
  const floats = new Float32Array(
    view.buffer,
    view.byteOffset + offset,
    TONE_SHOULDER_FLOAT_OFFSET + 2,
  );
  floats.set([curve.lnMin, curve.lnMax, 1, 0]);
  floats.set(curve.table.slice(0, HISTOGRAM_BINS + 1), 4);
  floats.set([curve.scale, curve.adapted], TONE_SHOULDER_FLOAT_OFFSET);
};
