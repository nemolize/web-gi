import {
  atmosphereModel,
  SKY_LUT_TEXELS,
  skyTable,
  sunIrradianceAtGround,
} from "@/gi/atmosphere";
import type { Vec3 } from "@/gi/math";
import type { Scene } from "@/gi/scene";
import { sunDirection } from "@/gi/scene";
import type { RenderSettings } from "@/gi/settings";
import {
  clampSunAzimuth,
  clampSunElevation,
  FLAG_HAS_GLASS,
  FLAG_HAS_MESH,
  FLAG_HAS_WATER,
} from "@/gi/settings";

export const RESERVOIR_STRIDE_OFFSET = 288;
export const WATER_PHASE_OFFSET = 292;
export const SKY_LUT_OFFSET = 304;

export const UNIFORM_BYTES = SKY_LUT_OFFSET + 16 * SKY_LUT_TEXELS;

export const SKY_LANES_OFFSET = 224;

export const createUniformData = (): ArrayBuffer =>
  new ArrayBuffer(UNIFORM_BYTES);

export const sceneFlags = (
  scene: Pick<Scene, "glassShapes" | "mesh">,
): number =>
  (scene.glassShapes.length > 0 ? FLAG_HAS_GLASS : 0) |
  (scene.mesh === undefined ? 0 : FLAG_HAS_MESH) |
  (scene.mesh?.mesh.materials.some(({ surface }) => surface === "water") ===
  true
    ? FLAG_HAS_WATER
    : 0);

let cachedTable:
  { readonly key: string; readonly table: Float32Array } | undefined;

const skyTableFor = (elevationDeg: number, incident: Vec3): Float32Array => {
  const key = `${String(elevationDeg)} ${String(incident.x)} ${String(incident.y)} ${String(incident.z)}`;
  if (cachedTable?.key !== key) {
    cachedTable = {
      key,
      table: skyTable(atmosphereModel(), elevationDeg, incident),
    };
  }
  return cachedTable.table;
};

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
  let skyLit = 0;
  if (atmosphere !== undefined) {
    irradiance = sunIrradianceAtGround(
      atmosphereModel(),
      elevation,
      scene.sun.irradiance,
    );
    const table = skyTableFor(elevation, scene.sun.irradiance);
    new Float32Array(
      view.buffer,
      view.byteOffset + SKY_LUT_OFFSET,
      table.length,
    ).set(table);
    skyLit = table.some((value) => value > 0) ? 1 : 0;
  }
  lane(1, zenith.x, zenith.y, zenith.z, skyLit);
  lane(3, irradiance.x, irradiance.y, irradiance.z);
};
