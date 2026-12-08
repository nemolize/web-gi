import { type CityMesh, DEFAULT_OPTIONS, generateCity } from "@web-gi/city-gen";

import { DEFAULT_CAMERA } from "@/gi/camera";
import type { TriangleMesh } from "@/gi/mesh";
import { TOKYO } from "@/gi/sky-model";

export const GENERATED_TERRAIN_TIME = {
  ...TOKYO,
  sunDayOfYear: 172,
  sunHour: 16.5,
} as const;

export const GENERATED_TERRAIN_SEED = 541;

const PLACEMENT = {
  x: DEFAULT_CAMERA.target.x,
  z: -DEFAULT_OPTIONS.depth / 2,
} as const;

export const cityMeshToTriangleMesh = (city: CityMesh): TriangleMesh => {
  const positions = new Float32Array(city.positions.length);
  for (let i = 0; i < positions.length; i += 3) {
    positions[i] = (city.positions[i] ?? 0) + PLACEMENT.x;
    positions[i + 1] = city.positions[i + 1] ?? 0;
    positions[i + 2] = (city.positions[i + 2] ?? 0) + PLACEMENT.z;
  }
  return { ...city, positions };
};

export const makeGeneratedTerrainMesh = (
  seed = GENERATED_TERRAIN_SEED,
): TriangleMesh => cityMeshToTriangleMesh(generateCity({ seed }));
