import { vec3 } from "@/gi/math";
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
import {
  atmosphere,
  perezLane,
  sunFade,
  sunTransmittance,
} from "@/gi/sky-model";

/** Bytes of the `Uniforms` struct in `common.wgsl`. */
export const UNIFORM_BYTES = 400;

export const RESERVOIR_STRIDE_OFFSET = 384;
export const WATER_PHASE_OFFSET = 388;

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
  const { horizon, zenith, atmosphere: atmosphereSetting } = scene.sky;
  lane(0, horizon.x, horizon.y, horizon.z, atmosphereSetting ? 1 : 0);
  lane(1, zenith.x, zenith.y, zenith.z);
  const elevation = clampSunElevation(settings.sunElevationDeg);
  const toSun = sunDirection(
    clampSunAzimuth(settings.sunAzimuthDeg),
    elevation,
  );
  lane(2, toSun.x, toSun.y, toSun.z);
  let { irradiance } = scene.sun;
  if (atmosphereSetting !== undefined) {
    const { turbidity } = atmosphereSetting;
    const sky = atmosphere(turbidity, elevation, toSun);
    lane(4, ...perezLane(sky.luminance));
    lane(5, ...perezLane(sky.x));
    lane(6, ...perezLane(sky.y));
    lane(7, sky.luminance[4], sky.x[4], sky.y[4]);
    lane(8, ...sky.zenith);
    lane(9, ...sky.norms);
    const surviving = sunTransmittance(elevation, turbidity);
    const overhead = sunTransmittance(90, turbidity);
    const fade = sunFade(elevation);
    irradiance = vec3(
      (irradiance.x * surviving.x * fade) / overhead.x,
      (irradiance.y * surviving.y * fade) / overhead.y,
      (irradiance.z * surviving.z * fade) / overhead.z,
    );
  }
  lane(3, irradiance.x, irradiance.y, irradiance.z);
};
