import { type CityMesh, generateCity } from "@web-gi/city-gen";

import { vec3 } from "@/gi/math";
import type { TriangleMesh } from "@/gi/mesh";
import { TOKYO } from "@/gi/sky-model";

export const CITY_TERRAIN_TIME = {
  ...TOKYO,
  sunDayOfYear: 172,
  sunHour: 16.5,
} as const;

export const CITY_TERRAIN_SEED = 541;

/** Puts the terrain, centred on the origin by the generator, in front of the default camera. */
const PLACEMENT = { x: 0.5, z: -12 } as const;

export const cityMeshToTriangleMesh = (
  city: CityMesh,
  placement: { readonly x: number; readonly z: number } = PLACEMENT,
): TriangleMesh => {
  const positions = new Float32Array(city.positions.length);
  for (let i = 0; i < positions.length; i += 3) {
    positions[i] = (city.positions[i] ?? 0) + placement.x;
    positions[i + 1] = city.positions[i + 1] ?? 0;
    positions[i + 2] = (city.positions[i + 2] ?? 0) + placement.z;
  }
  return {
    positions,
    ...(city.normals === undefined ? {} : { normals: city.normals }),
    materialIds: city.materialIds,
    materials: city.materials.map(({ albedo, emission }) => ({
      albedo: vec3(albedo.x, albedo.y, albedo.z),
      emission: vec3(emission.x, emission.y, emission.z),
    })),
  };
};

export const makeCityTerrainMesh = (seed = CITY_TERRAIN_SEED): TriangleMesh =>
  cityMeshToTriangleMesh(generateCity({ seed }));
