import type { SceneMesh } from "@/gi/mesh";
import { buildMeshScene, meshSceneFitsDevice } from "@/gi/scene";

const MiB = 1024 * 1024;

// The renderer requests no WebGPU limit above this default. Up to 110 MiB loaded
// on device, 131 MiB was refused, 111-128 MiB is untested (ADR 0010).
export const WEBGPU_DEFAULT_BUFFER_LIMITS = {
  maxStorageBufferBindingSize: 128 * MiB,
  maxBufferSize: 256 * MiB,
};

export const assertCityMeshFitsDevice = (
  sceneMesh: SceneMesh,
  limits = WEBGPU_DEFAULT_BUFFER_LIMITS,
): void => {
  const limitError = meshSceneFitsDevice(buildMeshScene(sceneMesh), limits);
  if (limitError !== null) throw new Error(limitError);
};
