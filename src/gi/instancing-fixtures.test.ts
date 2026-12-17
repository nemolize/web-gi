import { describe, expect, it } from "vitest";

import {
  INSTANCING_FIXTURE_SCALE,
  makeStreetTreePrototype,
  makeStreetTreesMesh,
  makeVendingMachinePrototype,
  makeVendingMachinesMesh,
  STREET_TREE_COUNT,
  STREET_TREE_TRIANGLES,
  VENDING_EMISSIVE_TRIANGLES,
  VENDING_MACHINE_COUNT,
  VENDING_MACHINE_TRIANGLES,
} from "@/gi/instancing-fixtures";
import { makeSceneMesh, triangleCount } from "@/gi/mesh";
import { buildInstancingFixtureScene, meshSceneFitsDevice } from "@/gi/scene";

const DEFAULT_LIMITS = {
  maxStorageBufferBindingSize: 128 * 1024 ** 2,
  maxBufferSize: 256 * 1024 ** 2,
};

const emissiveTriangles = (mesh: ReturnType<typeof makeVendingMachinesMesh>) =>
  mesh.materialIds.filter((id) => {
    const { emission } = mesh.materials[id] ?? {
      emission: { x: 0, y: 0, z: 0 },
    };
    return emission.x + emission.y + emission.z > 0;
  }).length;

describe("instancing fixtures", () => {
  it("keeps the street tree prototype at 100 triangles", () => {
    expect(makeStreetTreePrototype().materialIds).toHaveLength(
      STREET_TREE_TRIANGLES,
    );
  });

  it("expands 10,000 trees plus a 2-triangle ground", () => {
    const mesh = makeStreetTreesMesh();
    expect(triangleCount(mesh)).toBe(
      STREET_TREE_COUNT * STREET_TREE_TRIANGLES + 2,
    );
    expect(mesh.positions).toHaveLength(triangleCount(mesh) * 9);
    expect(mesh.materialIds.every((id) => id < mesh.materials.length)).toBe(
      true,
    );
    expect(emissiveTriangles(mesh)).toBe(0);
  });

  it("gives every tree vertex a unit smooth normal", () => {
    const { positions, normals } = makeStreetTreesMesh();
    expect(normals).toHaveLength(positions.length);
    let worst = 0;
    for (let at = 0; at < (normals?.length ?? 0); at += 3) {
      worst = Math.max(
        worst,
        Math.abs(
          Math.hypot(
            normals?.[at] ?? 0,
            normals?.[at + 1] ?? 0,
            normals?.[at + 2] ?? 0,
          ) - 1,
        ),
      );
    }
    expect(worst).toBeLessThan(1e-5);
  });

  it("places every tree inside the ground, standing on it", () => {
    const { positions } = makeStreetTreesMesh();
    const half = 250 / INSTANCING_FIXTURE_SCALE.metresPerUnit;
    let low = Infinity;
    let high = -Infinity;
    let floor = Infinity;
    for (let at = 0; at < positions.length; at += 3) {
      low = Math.min(low, positions[at] ?? 0, positions[at + 2] ?? 0);
      high = Math.max(high, positions[at] ?? 0, positions[at + 2] ?? 0);
      floor = Math.min(floor, positions[at + 1] ?? 0);
    }
    expect(low).toBeGreaterThanOrEqual(0.5 - half - 1e-6);
    expect(high).toBeLessThanOrEqual(0.5 + half + 1e-6);
    expect(floor).toBe(0);
  });

  it("expands 1,000 vending machines with 2 emissive triangles each", () => {
    expect(makeVendingMachinePrototype().materialIds).toHaveLength(
      VENDING_MACHINE_TRIANGLES,
    );
    const mesh = makeVendingMachinesMesh();
    expect(triangleCount(mesh)).toBe(
      VENDING_MACHINE_COUNT * VENDING_MACHINE_TRIANGLES + 2,
    );
    expect(emissiveTriangles(mesh)).toBe(
      VENDING_MACHINE_COUNT * VENDING_EMISSIVE_TRIANGLES,
    );
  });

  it("fits the default storage binding when fully expanded", () => {
    for (const mesh of [makeStreetTreesMesh(), makeVendingMachinesMesh()]) {
      const scene = buildInstancingFixtureScene(makeSceneMesh(mesh));
      expect(meshSceneFitsDevice(scene, DEFAULT_LIMITS)).toBeNull();
    }
  }, 60_000);
});
