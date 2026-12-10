import type { SceneMesh } from "@/gi/mesh";
import { buildMeshScene, meshSceneFitsDevice } from "@/gi/scene";

const MiB = 1024 * 1024;
export const MAX_CITY_TRIANGLES = 350_000;
export const MAX_CITY_BYTES = 35 * MiB;

export const assertCityTriangleBudget = (
  name: string,
  triangles: number,
): void => {
  if (triangles > MAX_CITY_TRIANGLES) {
    throw new Error(
      `${name} has ${String(triangles)} triangles, over the ${String(MAX_CITY_TRIANGLES)} budget`,
    );
  }
};

export const assertCityMeshFitsDevice = (sceneMesh: SceneMesh): void => {
  const limitError = meshSceneFitsDevice(buildMeshScene(sceneMesh), {
    maxStorageBufferBindingSize: 128 * MiB,
    maxBufferSize: 256 * MiB,
  });
  if (limitError !== null) throw new Error(limitError);
};
