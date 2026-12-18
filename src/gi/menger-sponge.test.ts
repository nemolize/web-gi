import { expect, it } from "vitest";

import { vec3 } from "@/gi/math";
import { mengerSponge } from "@/gi/menger-sponge";
import { makeSceneMesh, triangleCount } from "@/gi/mesh";
import {
  buildMengerSpongeScene,
  makeMengerSpongeMesh,
  meshSceneFitsDevice,
  sceneBindingBytes,
} from "@/gi/scene";

it("creates the level-three boundary with finite positions and full cube bounds", () => {
  const size = 27;
  const center = vec3(13.5, 13.5, 13.5);
  const mesh = mengerSponge(center, size, 3, {
    albedo: vec3(1, 1, 1),
    emission: vec3(0, 0, 0),
  });
  // 8,000 cells share 14,976 face pairs, leaving 18,048 exposed faces.
  expect(triangleCount(mesh)).toBe(36_096);
  const { positions } = mesh;
  expect(positions).toHaveLength(36_096 * 9);
  expect(positions.every(Number.isFinite)).toBe(true);

  const bounds = [0, 1, 2].map((axis) => {
    let min = Infinity;
    let max = -Infinity;
    for (let i = axis; i < positions.length; i += 3) {
      const position = positions[i] ?? NaN;
      min = Math.min(min, position);
      max = Math.max(max, position);
    }
    return [min, max];
  });
  expect(bounds).toEqual([
    [0, size],
    [0, size],
    [0, size],
  ]);

  const edges = new Map<string, number>();
  for (let i = 0; i < positions.length; i += 9) {
    const a = positions.subarray(i, i + 3).join(",");
    const b = positions.subarray(i + 3, i + 6).join(",");
    const c = positions.subarray(i + 6, i + 9).join(",");
    for (const [from, to] of [
      [a, b],
      [b, c],
      [c, a],
    ] as const) {
      const edge = from < to ? `${from}:${to}` : `${to}:${from}`;
      edges.set(edge, (edges.get(edge) ?? 0) + (from < to ? 1 : -1));
    }
  }
  expect([...edges.values()].every((balance) => balance === 0)).toBe(true);
});

it("fits the default WebGPU device and checks both buffer limits before upload", () => {
  const scene = buildMengerSpongeScene(makeSceneMesh(makeMengerSpongeMesh()));
  const bytes = Math.max(...Object.values(sceneBindingBytes(scene)));
  const limits = {
    maxStorageBufferBindingSize: 128 * 2 ** 20,
    maxBufferSize: 256 * 2 ** 20,
  };
  expect(scene.mesh?.mesh.materialIds.length).toBe(36_096);
  expect(meshSceneFitsDevice(scene, limits)).toBeNull();
  expect(
    meshSceneFitsDevice(scene, {
      ...limits,
      maxStorageBufferBindingSize: bytes - 1,
    }),
  ).toContain("needs");
  expect(
    meshSceneFitsDevice(scene, { ...limits, maxBufferSize: bytes - 1 }),
  ).toContain("needs");
  expect(
    meshSceneFitsDevice(scene, {
      maxStorageBufferBindingSize: bytes,
      maxBufferSize: bytes,
    }),
  ).toBeNull();
});
