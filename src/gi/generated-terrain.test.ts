import { generateCity, MAX_TRIANGLES } from "@web-gi/city-gen";
import { describe, expect, it } from "vitest";

import { cameraPosition, DEFAULT_CAMERA } from "@/gi/camera";
import {
  cityMeshToTriangleMesh,
  GENERATED_TERRAIN_SEED,
  GENERATED_TERRAIN_TIME,
  makeGeneratedTerrainMesh,
} from "@/gi/generated-terrain";
import { makeSceneMesh } from "@/gi/mesh";
import { buildGeneratedTerrainScene, meshSceneFitsDevice } from "@/gi/scene";
import {
  DEFAULT_SETTINGS,
  sceneChangePatch,
  sunTimePatch,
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
});
