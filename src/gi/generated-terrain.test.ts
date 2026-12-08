import { generateCity, MAX_TRIANGLES } from "@web-gi/city-gen";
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
  sceneChangePatch,
  sunTimePatch,
  terrainParamsChanged,
} from "@/gi/settings";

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
    expect(small.materialIds.length).toBe(2 * TERRAIN_CELLS_RANGE.min ** 2);
    const largest = makeGeneratedTerrainMesh({
      seed: 3,
      cells: TERRAIN_CELLS_RANGE.max,
      riverWidth: TERRAIN_RIVER_WIDTH_RANGE.max,
    });
    expect(largest.materialIds.length).toBeLessThanOrEqual(MAX_TRIANGLES);
    expect(makeGeneratedTerrainMesh().materialIds.length).toBe(
      2 * DEFAULT_TERRAIN_PARAMS.cells ** 2,
    );
  });

  it("reports a change of any terrain setting, and nothing else", () => {
    expect(terrainParamsChanged(DEFAULT_SETTINGS, DEFAULT_SETTINGS)).toBe(
      false,
    );
    expect(
      terrainParamsChanged(DEFAULT_SETTINGS, {
        ...DEFAULT_SETTINGS,
        exposure: 2,
      }),
    ).toBe(false);
    for (const change of [
      { terrainSeed: 1 },
      { terrainCells: 64 },
      { terrainRiverWidth: 2 },
    ]) {
      expect(
        terrainParamsChanged(DEFAULT_SETTINGS, {
          ...DEFAULT_SETTINGS,
          ...change,
        }),
      ).toBe(true);
    }
  });
});
