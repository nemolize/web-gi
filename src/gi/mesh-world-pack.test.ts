import { describe, expect, it } from "vitest";

import { vec3 } from "@/gi/math";
import type { SceneMesh } from "@/gi/mesh";
import { makeSceneMesh, triangleCount } from "@/gi/mesh";
import { IDENTITY_TRANSFORM, makeMeshWorld } from "@/gi/mesh-world";
import { packMeshWorld, worldLayout } from "@/gi/mesh-world-pack";
import { maskedCardWorld } from "@/gi/mesh-world-raster-fixture.test-helper";
import {
  buildMeshWorldScene,
  isInstancedScene,
  packSceneBuffers,
  sceneBindingBytes,
} from "@/gi/scene";
import { FLAG_HAS_WATER } from "@/gi/settings";
import { sceneFlags } from "@/gi/uniforms";

const RECORD = 8;

describe("packing a world", () => {
  const world = maskedCardWorld();
  const layout = worldLayout(world, 3);
  const packed = packMeshWorld(world, 3);
  const at = (record: number, lane: number): number =>
    packed.clusterRecords[(record - 3) * RECORD + lane] ?? Number.NaN;

  it("starts with a world header naming the instance and top-level records", () => {
    expect([0, 1, 2, 3].map((lane) => at(layout.header, lane))).toEqual([
      layout.instances,
      world.instances.length,
      layout.topLevel,
      world.topLevel.nodeCount,
    ]);
  });

  const [card, wall] = world.prototypes;
  if (card === undefined || wall === undefined) throw new Error("fixture");

  it("gives each prototype header its first triangle and shading row", () => {
    expect(layout.triangleBases).toEqual([0, triangleCount(card.mesh)]);
    layout.prototypes.forEach((prototype, p) => {
      expect(at(prototype.header, 4)).toBe(layout.triangleBases[p]);
      expect(at(prototype.header, 7)).toBe(layout.shadingRowBases[p]);
    });
    expect(layout.shadingRowBases[1]).toBe(triangleCount(card.mesh) * 3 * 2);
    expect(at(layout.prototypes[1]?.header ?? 0, 1)).toBe(3);
  });

  it("points every instance at its prototype's header and its first surface id", () => {
    world.instances.forEach(({ prototypeId, transform }, id) => {
      const second = layout.instances + id * 2 + 1;
      expect(at(second, 4)).toBe(Math.fround(transform.scale));
      expect(at(second, 5)).toBe(layout.prototypes[prototypeId]?.header);
      expect(at(second, 6)).toBe(id * triangleCount(card.mesh));
    });
  });

  it("draws each prototype once, over its own contiguous run of instance ids", () => {
    expect(packed.rasterDraws).toEqual([
      { triangles: 2, instances: 3, firstInstance: 0 },
      { triangles: 2, instances: 2, firstInstance: 3 },
    ]);
    expect(Array.from(packed.rasterInstanceIds)).toEqual([0, 1, 2, 3, 4]);
  });

  it("sizes the scene bindings to the packed buffers", () => {
    const scene = buildMeshWorldScene(world);
    const buffers = packSceneBuffers(scene);
    const bytes = sceneBindingBytes(scene);
    expect(buffers.clusters.byteLength).toBe(bytes.clusters);
    expect(buffers.positions.byteLength).toBe(bytes.positions);
    expect(buffers.shading.byteLength).toBe(bytes.shading);
    expect(isInstancedScene(scene)).toBe(true);
  });

  it("flags water on a prototype other than the first", () => {
    const plain = makeSceneMesh({
      positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0),
      materialIds: new Uint32Array(1),
      materials: [{ albedo: vec3(1, 1, 1), emission: vec3(0, 0, 0) }],
    });
    const water = makeSceneMesh({
      positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0),
      materialIds: new Uint32Array(1),
      materials: [
        { albedo: vec3(0, 0, 1), emission: vec3(0, 0, 0), surface: "water" },
      ],
    });
    const worldWithWater = makeMeshWorld(
      [plain, water],
      [0, 1].map((prototypeId, i) => ({
        prototypeId,
        transform: { ...IDENTITY_TRANSFORM, translation: vec3(i, 0, 0) },
      })),
    );
    expect(
      sceneFlags(buildMeshWorldScene(worldWithWater)) & FLAG_HAS_WATER,
    ).toBe(FLAG_HAS_WATER);
    expect(sceneFlags(buildMeshWorldScene(world)) & FLAG_HAS_WATER).toBe(0);
  });

  it("groups instances by prototype when the world interleaves them", () => {
    const mesh = (): SceneMesh =>
      makeSceneMesh({
        positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0),
        materialIds: new Uint32Array(1),
        materials: [{ albedo: vec3(1, 1, 1), emission: vec3(0, 0, 0) }],
      });
    const interleaved = packMeshWorld(
      makeMeshWorld(
        [mesh(), mesh()],
        [0, 1, 0, 1].map((prototypeId, i) => ({
          prototypeId,
          transform: { ...IDENTITY_TRANSFORM, translation: vec3(i, 0, 0) },
        })),
      ),
      0,
    );
    expect(Array.from(interleaved.rasterInstanceIds)).toEqual([0, 2, 1, 3]);
    expect(
      interleaved.rasterDraws.map(({ firstInstance }) => firstInstance),
    ).toEqual([0, 2]);
  });
});
