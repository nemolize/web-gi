import { clamp } from "@/gi/math";
import type { Scene } from "@/gi/scene";
import { sunDirection } from "@/gi/scene";
import type { RenderSettings } from "@/gi/settings";

/** Bytes of the `Uniforms` struct in `common.wgsl`. */
export const UNIFORM_BYTES = 288;

/** Byte offset of the first sky/sun lane; everything before it is unchanged. */
export const SKY_LANES_OFFSET = 224;

export const SUN_AZIMUTH_RANGE = { min: -180, max: 180 } as const;
export const SUN_ELEVATION_RANGE = { min: 0, max: 90 } as const;

export const clampSunAzimuth = (degrees: number): number =>
  clamp(degrees, SUN_AZIMUTH_RANGE.min, SUN_AZIMUTH_RANGE.max);

export const clampSunElevation = (degrees: number): number =>
  clamp(degrees, SUN_ELEVATION_RANGE.min, SUN_ELEVATION_RANGE.max);

/** A zeroed buffer of the size every `Uniforms` writer must use. */
export const createUniformData = (): ArrayBuffer =>
  new ArrayBuffer(UNIFORM_BYTES);

/**
 * Writes the lanes after byte 224: sky horizon, sky zenith, sun direction and
 * sun irradiance.
 */
export const writeSkyAndSun = (
  view: DataView,
  scene: Scene,
  settings: Pick<RenderSettings, "sunAzimuthDeg" | "sunElevationDeg">,
): void => {
  const lane = (index: number, x: number, y: number, z: number): void => {
    const base = SKY_LANES_OFFSET + index * 16;
    view.setFloat32(base, x, true);
    view.setFloat32(base + 4, y, true);
    view.setFloat32(base + 8, z, true);
    view.setFloat32(base + 12, 0, true);
  };
  const { horizon, zenith } = scene.sky;
  lane(0, horizon.x, horizon.y, horizon.z);
  lane(1, zenith.x, zenith.y, zenith.z);
  const toSun = sunDirection(
    clampSunAzimuth(settings.sunAzimuthDeg),
    clampSunElevation(settings.sunElevationDeg),
  );
  lane(2, toSun.x, toSun.y, toSun.z);
  const { irradiance } = scene.sun;
  lane(3, irradiance.x, irradiance.y, irradiance.z);
};
