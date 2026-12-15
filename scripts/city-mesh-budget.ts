import type { SceneMesh } from "@/gi/mesh";
import { buildMeshScene, meshSceneFitsDevice } from "@/gi/scene";

const MiB = 1024 * 1024;

// The renderer requests no WebGPU limit above the 128 MiB default, so every
// device is held to it (docs/adr/0010-city-scene-size-limits.md).
export const CITY_DEVICE_LIMITS = {
  maxStorageBufferBindingSize: 128 * MiB,
  maxBufferSize: 256 * MiB,
};

export const assertCityMeshFitsDevice = (
  sceneMesh: SceneMesh,
  limits = CITY_DEVICE_LIMITS,
): void => {
  const limitError = meshSceneFitsDevice(buildMeshScene(sceneMesh), limits);
  if (limitError !== null) throw new Error(limitError);
};
