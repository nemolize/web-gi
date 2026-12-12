import {
  generateCity,
  MAX_TRIANGLES,
  triangleCountFor,
} from "@web-gi/city-gen";
import { describe, expect, it } from "vitest";

import { cameraPosition, DEFAULT_CAMERA } from "@/gi/camera";
import {
  cityMeshToTriangleMesh,
  DEFAULT_TERRAIN_PARAMS,
  GENERATED_TERRAIN_SEED,
  GENERATED_TERRAIN_TIME,
  makeGeneratedTerrainMesh,
  TERRAIN_CELLS_RANGE,
  TERRAIN_RIVER_WIDTH_RANGE,
} from "@/gi/generated-terrain";
import { makeSceneMesh } from "@/gi/mesh";
import { buildGeneratedTerrainScene, meshSceneFitsDevice } from "@/gi/scene";
import {
  DEFAULT_SETTINGS,
  FLAG_HAS_WATER,
  requiresAccumulationReset,
  sceneChangePatch,
  sunTimePatch,
} from "@/gi/settings";
import { sceneFlags } from "@/gi/uniforms";

describe("Generated terrain", () => {
  it("turns a CityMesh into a TriangleMesh in front of the default camera", () => {
    const city = generateCity({ seed: GENERATED_TERRAIN_SEED });
    const mesh = cityMeshToTriangleMesh(city);

    expect(mesh.positions.length).toBe(city.positions.length);
    expect(mesh.materialIds).toBe(city.materialIds);
    expect(mesh.normals).toBe(city.normals);
    expect(mesh.materials).toBe(city.materials);
    expect(mesh.positions[0]).toBeCloseTo(
      (city.positions[0] ?? 0) + DEFAULT_CAMERA.target.x,
      5,
    );
    expect(mesh.positions[1]).toBe(city.positions[1]);
    const eye = cameraPosition(DEFAULT_CAMERA);
    let nearest = Infinity;
    for (let i = 0; i < mesh.positions.length; i += 3) {
      nearest = Math.min(nearest, eye.z - (mesh.positions[i + 2] ?? 0));
    }
    expect(nearest).toBeGreaterThan(0);
  });

  it("builds a mesh scene that fits the device and starts at its own sun time", () => {
    const mesh = makeGeneratedTerrainMesh();
    expect(mesh.materialIds.length).toBeLessThanOrEqual(MAX_TRIANGLES);
    const scene = buildGeneratedTerrainScene(makeSceneMesh(mesh));
    expect(
      meshSceneFitsDevice(scene, {
        maxStorageBufferBindingSize: 1 << 30,
        maxBufferSize: 1 << 30,
      }),
    ).toBeNull();

    expect(sceneFlags(scene) & FLAG_HAS_WATER).toBe(FLAG_HAS_WATER);

    const patch = sceneChangePatch("generatedTerrain", DEFAULT_SETTINGS);
    expect(patch.scene).toBe("generatedTerrain");
    expect(patch).toMatchObject(
      sunTimePatch(DEFAULT_SETTINGS, GENERATED_TERRAIN_TIME),
    );
  });

  it("builds the mesh from the given grid size, river width and seed", () => {
    const small = makeGeneratedTerrainMesh({
      seed: 3,
      cells: TERRAIN_CELLS_RANGE.min,
      riverWidth: TERRAIN_RIVER_WIDTH_RANGE.min,
    });
    expect(small.materialIds.length).toBe(
      triangleCountFor({
        cells: TERRAIN_CELLS_RANGE.min,
        riverWidth: TERRAIN_RIVER_WIDTH_RANGE.min,
      }),
    );
    const largest = makeGeneratedTerrainMesh({
      seed: 3,
      cells: TERRAIN_CELLS_RANGE.max,
      riverWidth: TERRAIN_RIVER_WIDTH_RANGE.max,
    });
    expect(largest.materialIds.length).toBeLessThanOrEqual(MAX_TRIANGLES);
    expect(makeGeneratedTerrainMesh().materialIds.length).toBe(
      triangleCountFor(DEFAULT_TERRAIN_PARAMS),
    );
  });

  it("leaves the accumulated image alone until the rebuilt scene is installed", () => {
    expect(
      requiresAccumulationReset(DEFAULT_SETTINGS, {
        ...DEFAULT_SETTINGS,
        terrainCells: 64,
      }),
    ).toBe(false);
  });
});
