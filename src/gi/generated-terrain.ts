import {
  type CityMesh,
  DEFAULT_OPTIONS,
  generateCity,
  MAX_CELLS,
  MAX_SEED,
} from "@web-gi/city-gen";

import { DEFAULT_CAMERA } from "@/gi/camera";
import type { SceneScale } from "@/gi/medium";
import type { TriangleMesh } from "@/gi/mesh";
import { TOKYO } from "@/gi/sky-model";

export const GENERATED_TERRAIN_TIME = {
  ...TOKYO,
  sunDayOfYear: 172,
  sunHour: 16.5,
} as const;

export const GENERATED_TERRAIN_SCALE: SceneScale = {
  metresPerUnit: 50,
  referenceHeight: 0,
};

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

export type TerrainParams = {
  readonly seed: number;
  readonly cells: number;
  readonly riverWidth: number;
};

export const DEFAULT_TERRAIN_PARAMS: TerrainParams = {
  seed: GENERATED_TERRAIN_SEED,
  cells: DEFAULT_OPTIONS.cells,
  riverWidth: DEFAULT_OPTIONS.riverWidth,
};

export const terrainParamsOf = (settings: {
  readonly terrainSeed: number;
  readonly terrainCells: number;
  readonly terrainRiverWidth: number;
}): TerrainParams => ({
  seed: settings.terrainSeed,
  cells: settings.terrainCells,
  riverWidth: settings.terrainRiverWidth,
});

export const TERRAIN_CELLS_RANGE = { min: 32, max: MAX_CELLS } as const;
export const TERRAIN_RIVER_WIDTH_RANGE = {
  min: Math.ceil((DEFAULT_OPTIONS.width / TERRAIN_CELLS_RANGE.min) * 10) / 10,
  max: DEFAULT_OPTIONS.width / 4,
} as const;
export const TERRAIN_SEED_RANGE = { min: 0, max: MAX_SEED } as const;

export const makeGeneratedTerrainMesh = ({
  seed,
  cells,
  riverWidth,
}: TerrainParams = DEFAULT_TERRAIN_PARAMS): TriangleMesh =>
  cityMeshToTriangleMesh(
    generateCity({ seed, options: { cells, riverWidth } }),
  );
