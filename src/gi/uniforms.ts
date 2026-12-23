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
import type { SkyLightSettings } from "@/gi/sky-light";
import { skyLight } from "@/gi/sky-light";
import { SKY_LUT_TEXELS } from "@/gi/sky-table";
import { HISTOGRAM_BINS, type ToneCurve } from "@/gi/tone-map";

export const RESERVOIR_STRIDE_OFFSET = 288;
export const WATER_PHASE_OFFSET = 292;
export const SKY_LUT_OFFSET = 304;

/** Left 0 unless metered; the display shader then shows the exposed radiance linearly. */
export const TONE_CURVE_OFFSET = SKY_LUT_OFFSET + 16 * SKY_LUT_TEXELS;
const TONE_CURVE_BYTES = 16 * 27;
export const MOON_LANES_OFFSET = TONE_CURVE_OFFSET + TONE_CURVE_BYTES;

export const UNIFORM_BYTES = MOON_LANES_OFFSET + 16 * 3;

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

const writeMoonDisc = (
  lane: LaneWriter,
  moon: (MoonDisc & { holdsLight: boolean }) | undefined,
): void => {
  const zero = { x: 0, y: 0, z: 0 };
  const lanes = [
    moon?.direction ?? zero,
    moon?.radianceScale ?? zero,
    moon?.toSun ?? zero,
  ];
  lanes.forEach(({ x, y, z }, index) => {
    const w = [moon?.holdsLight === true ? 1 : 0, moon?.earthshine ?? 0, 0];
    lane(MOON_LANES_OFFSET, index, x, y, z, w[index]);
  });
};

export const writeSkyAndSun = (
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
  let moon: (MoonDisc & { holdsLight: boolean }) | undefined;
  if (atmosphere !== undefined) {
    const light = skyLight(scene.sun.irradiance, settings);
    toSun = sunDirection(light.azimuthDeg, light.elevationDeg);
    irradiance = light.irradiance;
    new Float32Array(
      view.buffer,
      view.byteOffset + SKY_LUT_OFFSET,
      light.table.length,
    ).set(light.table);
    visible = light.visible;
    moon = {
      ...moonDisc(scene.sun.irradiance, settings),
      holdsLight: light.body === "moon",
    };
  }
  writeMoonDisc(lane, moon);
  lane(SKY_LANES_OFFSET, 2, toSun.x, toSun.y, toSun.z);
  lane(SKY_LANES_OFFSET, 1, zenith.x, zenith.y, zenith.z);
  lane(SKY_LANES_OFFSET, 3, irradiance.x, irradiance.y, irradiance.z, visible);
};

/** `toneRange` then `toneTable` of the uniforms; without a curve only the built flag is cleared. */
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
    4 + HISTOGRAM_BINS + 1,
  );
  floats.set([curve.lnMin, curve.lnMax, 1, 0]);
  floats.set(curve.table, 4);
};
