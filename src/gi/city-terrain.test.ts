import { generateCity, MAX_TRIANGLES } from "@web-gi/city-gen";
import { describe, expect, it } from "vitest";

import {
  CITY_TERRAIN_SEED,
  CITY_TERRAIN_TIME,
  cityMeshToTriangleMesh,
  makeCityTerrainMesh,
} from "@/gi/city-terrain";
import { makeSceneMesh } from "@/gi/mesh";
import { buildGeneratedTerrainScene, meshSceneFitsDevice } from "@/gi/scene";
import {
  DEFAULT_SETTINGS,
  sceneChangePatch,
  sunTimePatch,
} from "@/gi/settings";

describe("Generated terrain", () => {
  it("turns a CityMesh into a TriangleMesh in front of the default camera", () => {
    const city = generateCity({ seed: CITY_TERRAIN_SEED });
    const mesh = cityMeshToTriangleMesh(city);

    expect(mesh.positions.length).toBe(city.positions.length);
    expect(mesh.materialIds).toBe(city.materialIds);
    expect(mesh.normals).toBe(city.normals);
    expect(mesh.materials).toHaveLength(city.materials.length);
    expect(mesh.positions[0]).toBeCloseTo((city.positions[0] ?? 0) + 0.5, 5);
    expect(mesh.positions[1]).toBe(city.positions[1]);
    expect(mesh.positions[2]).toBeCloseTo((city.positions[2] ?? 0) - 12, 5);
    const camera = { x: 0.5, y: 0.5, z: 2 };
    let nearest = Infinity;
    for (let i = 0; i < mesh.positions.length; i += 3) {
      nearest = Math.min(nearest, camera.z - (mesh.positions[i + 2] ?? 0));
    }
    expect(nearest).toBeGreaterThan(0);
  });

  it("builds a mesh scene that fits the device and starts at its own sun time", () => {
    const mesh = makeCityTerrainMesh();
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
      sunTimePatch(DEFAULT_SETTINGS, CITY_TERRAIN_TIME),
    );
  });
});
