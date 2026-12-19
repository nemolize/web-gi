import { describe, expect, it } from "vitest";

import { dot, vec3 } from "@/gi/math";
import { makeSceneMesh } from "@/gi/mesh";
import { collectMeshEmitters, instanceEmitterBases } from "@/gi/mesh-lights";
import type { MeshInstance } from "@/gi/mesh-world";
import { IDENTITY_TRANSFORM, makeMeshWorld } from "@/gi/mesh-world";
import { packMeshWorld, worldLayout } from "@/gi/mesh-world-pack";
import {
  buildMeshWorldScene,
  meshSceneFitsDevice,
  packQuads,
  packSceneBuffers,
  sceneBindingBytes,
} from "@/gi/scene";
import bdptMisWgsl from "@/gi/shaders/bdpt-mis.wgsl?raw";

const EMISSION = vec3(5, 5, 5);

const emitterPrototype = () =>
  makeSceneMesh({
    positions: Float32Array.of(
      ...[0, 0, 0, 1, 0, 0, 0, 1, 0],
      ...[0, 0, 5, 2, 0, 5, 0, 2, 5],
      ...[0, 0, 9, 1, 0, 9, 0, 1, 9],
    ),
    materialIds: Uint32Array.of(0, 0, 1),
    materials: [
      { albedo: vec3(0, 0, 0), emission: EMISSION },
      { albedo: vec3(1, 1, 1), emission: vec3(0, 0, 0) },
    ],
  });

const at = (x: number, scale = 1): MeshInstance => ({
  prototypeId: 0,
  transform: { ...IDENTITY_TRANSFORM, translation: vec3(x, 0, 0), scale },
});

const LUMINANCE = vec3(0.2126, 0.7152, 0.0722);

describe("per-instance emitters", () => {
  it("select the same emitter at scales 1, 2 and 3 in the ratio 1:4:9", () => {
    const prototype = emitterPrototype();
    const world = makeMeshWorld([prototype], [at(0, 1), at(10, 2), at(20, 3)]);
    const { lights } = buildMeshWorldScene(world);
    const perInstance = collectMeshEmitters(prototype).length;
    expect(lights).toHaveLength(3 * perInstance);
    const [one, two, three] = [0, 1, 2].map((instance) => {
      const first = lights[instance * perInstance];
      if (first === undefined) throw new Error("light");
      return first.selectPdf;
    });
    expect((two ?? 0) / (one ?? 1)).toBeCloseTo(4, 12);
    expect((three ?? 0) / (one ?? 1)).toBeCloseTo(9, 12);
    expect(
      lights.reduce((sum, { selectPdf }) => sum + selectPdf, 0),
    ).toBeCloseTo(1, 12);
    expect(lights.at(-1)?.cdf).toBe(1);
  });

  it("expand to world space: area s^2 A, rotated normal, radiance kept", () => {
    const half = Math.SQRT1_2;
    const world = makeMeshWorld(
      [emitterPrototype()],
      [
        {
          prototypeId: 0,
          transform: {
            translation: vec3(3, 0, 0),
            rotation: [0, 0, half, half],
            scale: 2,
          },
        },
      ],
    );
    const [light] = buildMeshWorldScene(world).lights;
    const geometry = light?.meshEmitter?.geometry;
    if (geometry === undefined) throw new Error("emitter");
    const local = collectMeshEmitters(emitterPrototype())[0]?.geometry;
    expect(geometry.area).toBeCloseTo((local?.area ?? 0) * 4, 12);
    expect(geometry.u.x).toBeCloseTo(0, 6);
    expect(geometry.u.y).toBeCloseTo(2, 6);
    expect(geometry.origin.x).toBeCloseTo(3, 6);
    expect(Math.abs(geometry.normal.z)).toBeCloseTo(1, 6);
    expect(geometry.material.emission).toEqual(EMISSION);
  });

  it("give every instance's emitter its own packed surface index", () => {
    const prototype = emitterPrototype();
    const world = makeMeshWorld([prototype], [at(0), at(50)]);
    const scene = buildMeshWorldScene(world);
    const indices = scene.lights.map(({ quadIndex }) => quadIndex);
    expect(new Set(indices).size).toBe(indices.length);
    const perInstance = collectMeshEmitters(prototype).length;
    const bases = instanceEmitterBases(world, scene.quads.length);
    expect(bases).toEqual([
      scene.quads.length,
      scene.quads.length + perInstance,
    ]);
    const second = scene.lights[perInstance]?.meshEmitter?.geometry;
    expect(second?.origin.x).toBeCloseTo(50, 6);
    expect(scene.lights[perInstance]?.quadIndex).toBe(bases[1]);
  });

  it("pack the prototype's local index and each instance's base", () => {
    const prototype = emitterPrototype();
    const world = makeMeshWorld([prototype], [at(0), at(50)]);
    const first = 7;
    const packed = packMeshWorld(world, 0, first);
    const layout = worldLayout(world, 0);
    const lane = (record: number, index: number) =>
      packed.clusterRecords[record * 8 + index] ?? Number.NaN;
    const perInstance = collectMeshEmitters(prototype).length;
    expect(lane(layout.instances + 1, 7)).toBe(first);
    expect(lane(layout.instances + 3, 7)).toBe(first + perInstance);
    const tags = collectMeshEmitters(prototype).map(
      ({ triangleIndex }) => packed.positions[triangleIndex * 10 + 9],
    );
    expect(tags).toEqual(tags.map((_, local) => -(local + 1)));
  });

  it("leave a prototype without emitters with base 0", () => {
    const plain = makeSceneMesh({
      positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0),
      materialIds: new Uint32Array(1),
      materials: [{ albedo: vec3(1, 1, 1), emission: vec3(0, 0, 0) }],
    });
    const world = makeMeshWorld([plain], [at(0), at(5)]);
    const packed = packMeshWorld(world, 0, 9);
    const layout = worldLayout(world, 0);
    expect(packed.clusterRecords[(layout.instances + 1) * 8 + 7]).toBe(0);
  });

  it("put world-space geometry at each emitter's packed surface index", () => {
    const world = makeMeshWorld([emitterPrototype()], [at(0, 1), at(10, 2)]);
    const scene = buildMeshWorldScene(world);
    const quads = new Float32Array(packQuads(scene));
    for (const { quadIndex, meshEmitter } of scene.lights) {
      const geometry = meshEmitter?.geometry;
      if (geometry === undefined) throw new Error("emitter");
      const base = quadIndex * 24;
      expect(quads[base]).toBeCloseTo(geometry.origin.x, 6);
      expect(quads[base + 3]).toBeCloseTo(geometry.area, 6);
      expect(quads[base + 15]).toBe(1);
    }
  });

  it("store the total light power the area PDF is derived from", () => {
    const world = makeMeshWorld([emitterPrototype()], [at(0, 1), at(10, 3)]);
    const scene = buildMeshWorldScene(world);
    const total = new Float32Array(packSceneBuffers(scene).small)[2] ?? 0;
    for (const { selectPdf, meshEmitter } of scene.lights) {
      const geometry = meshEmitter?.geometry;
      if (geometry === undefined) throw new Error("emitter");
      const fromQuad =
        (dot(geometry.material.emission, LUMINANCE) * Math.PI) / total;
      expect(fromQuad).toBeCloseTo(selectPdf / geometry.area, 5);
    }
  });

  it("keep the BDPT emitter area PDF free of any scan over the lights", () => {
    const start = bdptMisWgsl.indexOf("fn bdptEmitterPdfArea");
    const end = bdptMisWgsl.indexOf("\n}\n", start);
    const body = bdptMisWgsl.slice(start, end);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(body).not.toMatch(/\bfor\b|\bloop\b|\bwhile\b|lightCount/);
  });

  it("count the expanded emitters when the scene is checked against the device", () => {
    const scene = buildMeshWorldScene(
      makeMeshWorld([emitterPrototype()], [at(0), at(10), at(20)]),
    );
    const { small } = sceneBindingBytes(scene);
    const limits = (bytes: number) => ({
      maxStorageBufferBindingSize: bytes,
      maxBufferSize: bytes,
    });
    expect(meshSceneFitsDevice(scene, limits(2 ** 30))).toBeNull();
    expect(meshSceneFitsDevice(scene, limits(small - 1))).not.toBeNull();
    expect(small).toBeGreaterThanOrEqual(16 + 6 * 96);
  });
});
