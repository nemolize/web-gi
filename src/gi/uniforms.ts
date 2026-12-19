import {
  atmosphereModel,
  sunIrradianceAtGround,
  sunVisibleFraction,
} from "@/gi/atmosphere";
import type { Scene } from "@/gi/scene";
import { scenePrototypes, sunDirection } from "@/gi/scene";
import type { RenderSettings } from "@/gi/settings";
import {
  clampSunAzimuth,
  clampSunElevation,
  FLAG_HAS_GLASS,
  FLAG_HAS_MESH,
  FLAG_HAS_MIRROR,
  FLAG_HAS_WATER,
} from "@/gi/settings";
import { SKY_LUT_TEXELS, skyTable } from "@/gi/sky-table";

export const RESERVOIR_STRIDE_OFFSET = 288;
export const WATER_PHASE_OFFSET = 292;
export const SKY_LUT_OFFSET = 304;

export const UNIFORM_BYTES = SKY_LUT_OFFSET + 16 * SKY_LUT_TEXELS;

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

export const writeSkyAndSun = (
  view: DataView,
  scene: Scene,
  settings: Pick<RenderSettings, "sunAzimuthDeg" | "sunElevationDeg">,
): void => {
  const lane = (
    index: number,
    x: number,
    y: number,
    z: number,
    w = 0,
  ): void => {
    const base = SKY_LANES_OFFSET + index * 16;
    view.setFloat32(base, x, true);
    view.setFloat32(base + 4, y, true);
    view.setFloat32(base + 8, z, true);
    view.setFloat32(base + 12, w, true);
  };
  const { horizon, zenith, atmosphere } = scene.sky;
  lane(0, horizon.x, horizon.y, horizon.z, atmosphere ? 1 : 0);
  const elevation = clampSunElevation(settings.sunElevationDeg);
  const toSun = sunDirection(
    clampSunAzimuth(settings.sunAzimuthDeg),
    elevation,
  );
  lane(2, toSun.x, toSun.y, toSun.z);
  let { irradiance } = scene.sun;
  let visible = 1;
  if (atmosphere !== undefined) {
    irradiance = sunIrradianceAtGround(
      atmosphereModel(),
      elevation,
      scene.sun.irradiance,
    );
    const table = skyTable(atmosphereModel(), elevation, scene.sun.irradiance);
    new Float32Array(
      view.buffer,
      view.byteOffset + SKY_LUT_OFFSET,
      table.length,
    ).set(table);
    visible = sunVisibleFraction(elevation);
  }
  lane(1, zenith.x, zenith.y, zenith.z);
  lane(3, irradiance.x, irradiance.y, irradiance.z, visible);
};
