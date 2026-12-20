import {
  atmosphereModel,
  sunIrradianceAtGround,
  sunVisibleFraction,
} from "@/gi/atmosphere";
import { fogFromVisibility } from "@/gi/medium";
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
  FOG_SCALE_HEIGHT_RANGE,
  FOG_VISIBILITY_RANGE,
  rendersMedium,
} from "@/gi/settings";
import { SKY_LUT_TEXELS, skyTable } from "@/gi/sky-table";

export const RESERVOIR_STRIDE_OFFSET = 288;
export const WATER_PHASE_OFFSET = 292;
export const MEDIUM_SCALE_OFFSET = 304;
export const MEDIUM_FOG_OFFSET = 320;
export const SKY_LUT_OFFSET = 336;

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

export const writeMedium = (
  view: DataView,
  scene: Pick<Scene, "fog" | "sky">,
  settings: Pick<
    RenderSettings,
    | "mode"
    | "restirMethod"
    | "fogEnabled"
    | "fogVisibilityMetres"
    | "fogScaleHeightMetres"
    | "fogScatterLimit"
  >,
): void => {
  const { atmosphere } = scene.sky;
  const enabled = rendersMedium(settings) && atmosphere !== undefined;
  const lane = (base: number, x: number, y: number, z: number): void => {
    view.setFloat32(base, x, true);
    view.setFloat32(base + 4, y, true);
    view.setFloat32(base + 8, z, true);
    view.setFloat32(base + 12, 0, true);
  };
  lane(
    MEDIUM_SCALE_OFFSET,
    enabled ? atmosphere.metresPerUnit : 0,
    enabled ? atmosphere.referenceHeight : 0,
    enabled ? 1 : 0,
  );
  const chosenFog = settings.fogEnabled
    ? fogFromVisibility(
        Math.max(settings.fogVisibilityMetres, FOG_VISIBILITY_RANGE.min),
        Math.max(settings.fogScaleHeightMetres, FOG_SCALE_HEIGHT_RANGE.min),
      )
    : scene.fog;
  const fog = enabled ? chosenFog : undefined;
  lane(
    MEDIUM_FOG_OFFSET,
    fog?.extinctionPerMetre ?? 0,
    fog?.scaleHeightMetres ?? 1,
    settings.fogEnabled ? settings.fogScatterLimit : 0,
  );
};
