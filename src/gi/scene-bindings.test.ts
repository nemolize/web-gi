import { describe, expect, it } from "vitest";

import { vec3 } from "@/gi/math";
import type { MeshMaterial } from "@/gi/mesh";
import { makeSceneMesh } from "@/gi/mesh";
import {
  MESH_POSITION_BYTES,
  MESH_POSITION_VEC2S,
  SHADING_NORMAL_VEC2S,
} from "@/gi/mesh-pack";
import type { MeshTexture } from "@/gi/mesh-texture";
import type { Scene, SceneBindingBytes } from "@/gi/scene";
import {
  buildMeshScene,
  buildScene,
  GLASS_SHAPE_STRIDE_BYTES,
  LIGHT_STRIDE_BYTES,
  makeQuad,
  meshSceneFitsDevice,
  packSceneBuffers,
  QUAD_STRIDE_BYTES,
  sceneBindingBytes,
  smallSceneLayout,
} from "@/gi/scene";
import { composeScene } from "@/gi/shaders/scene-source";

const GREY: MeshMaterial = {
  albedo: vec3(0.5, 0.5, 0.5),
  emission: vec3(0, 0, 0),
};

const sources = import.meta.glob<string>("./shaders/*.wgsl", {
  query: "?raw",
  import: "default",
  eager: true,
});
const sceneWgsl = sources["./shaders/scene.wgsl"] ?? "";

const texture = (count: number, atlasSide: number): MeshTexture => ({
  uvs: new Float32Array(count * 6),
  atlasSide,
  atlas: new Uint8Array(atlasSide * atlasSide * 4),
  tiles: [{ x: 0, y: 0, width: atlasSide, height: atlasSide, masked: false }],
});

const triangles = (count: number) => {
  const positions = new Float32Array(count * 9);
  for (let t = 0; t < count; t++) {
    positions.set([t, 0, 0, t + 1, 0, 0, t, 1, 0], t * 9);
  }
  return {
    positions,
    materialIds: new Uint32Array(count),
    materials: [GREY],
  };
};

const meshScene = (
  count: number,
  options: { atlasSide?: number; quads?: number } = {},
): Scene => {
  const quad = makeQuad(vec3(0, 3, 0), vec3(1, 0, 0), vec3(0, 0, 1), {
    albedo: vec3(1, 1, 1),
    emission: vec3(0, 0, 0),
  });
  return buildMeshScene(
    makeSceneMesh({
      ...triangles(count),
      ...(options.atlasSide === undefined
        ? {}
        : { texture: texture(count, options.atlasSide) }),
    }),
    options.quads === undefined
      ? []
      : [Array.from({ length: options.quads }, () => quad)],
  );
};

const BINDINGS = ["small", "clusters", "positions", "shading"] as const;

const largest = (bytes: SceneBindingBytes): (typeof BINDINGS)[number] =>
  BINDINGS.reduce((a, b) => (bytes[b] > bytes[a] ? b : a));

const limitsOf = (bytes: number) => ({
  maxStorageBufferBindingSize: bytes,
  maxBufferSize: 2 * bytes,
});

describe("meshSceneFitsDevice judges each binding on its own", () => {
  it.each([
    ["positions", () => meshScene(64), () => meshScene(65)],
    [
      "shading",
      () => meshScene(64, { atlasSide: 1 }),
      () => meshScene(65, { atlasSide: 1 }),
    ],
    [
      "clusters",
      () => meshScene(4, { atlasSide: 64 }),
      () => meshScene(5, { atlasSide: 65 }),
    ],
    [
      "small",
      () => meshScene(2, { quads: 200 }),
      () => meshScene(2, { quads: 201 }),
    ],
  ] as const)(
    "the %s binding: its exact size fits, one byte less or one more record does not",
    (name, make, makeLarger) => {
      const scene = make();
      const bytes = sceneBindingBytes(scene);
      expect(largest(bytes)).toBe(name);
      const exact = bytes[name];
      expect(meshSceneFitsDevice(scene, limitsOf(exact))).toBeNull();
      expect(meshSceneFitsDevice(scene, limitsOf(exact - 1))).toContain(
        "needs",
      );
      expect(
        meshSceneFitsDevice(scene, {
          maxStorageBufferBindingSize: 2 * exact,
          maxBufferSize: exact - 1,
        }),
      ).toContain("needs");
      expect(meshSceneFitsDevice(makeLarger(), limitsOf(exact))).toContain(
        "needs",
      );
    },
  );

  it("sizes the uploaded buffers as the check does", () => {
    for (const scene of [
      meshScene(64),
      meshScene(64, { atlasSide: 4 }),
      meshScene(3, { quads: 5 }),
    ]) {
      const bytes = sceneBindingBytes(scene);
      const packed = packSceneBuffers(scene);
      expect(packed.small.byteLength).toBe(bytes.small);
      expect(packed.clusters.byteLength).toBe(bytes.clusters);
      expect(packed.positions.byteLength).toBe(bytes.positions);
      expect(packed.shading.byteLength).toBe(bytes.shading);
    }
  });

  it("accepts a model whose old single binding would not fit", () => {
    const OLD_TRIANGLE_BYTES = 64;
    const OLD_UV_BYTES = 32;
    const old = (scene: Scene, perTriangle: number): number =>
      sceneBindingBytes(scene).clusters +
      (scene.mesh?.mesh.materialIds.length ?? 0) * perTriangle;
    for (const [scene, perTriangle] of [
      [meshScene(1000), OLD_TRIANGLE_BYTES],
      [meshScene(1000, { atlasSide: 4 }), OLD_TRIANGLE_BYTES + OLD_UV_BYTES],
    ] as const) {
      const limit = old(scene, perTriangle) - 1;
      expect(meshSceneFitsDevice(scene, limitsOf(limit))).toBeNull();
    }
    expect(MESH_POSITION_BYTES).toBe(40);
  });
});

describe("the small binding", () => {
  it("holds a header, then quads, lights and glass shapes, at the bases the header gives", () => {
    const scene = buildScene("glassShapes");
    const layout = smallSceneLayout(scene);
    const { small } = packSceneBuffers(scene);
    const floats = new Float32Array(small);
    expect(Array.from(floats.subarray(0, 2))).toEqual([
      layout.lightBase,
      layout.glassBase,
    ]);
    expect(layout.lightBase * 16).toBe(
      16 + scene.quads.length * QUAD_STRIDE_BYTES,
    );
    expect(layout.glassBase * 16).toBe(
      layout.lightBase * 16 + scene.lights.length * LIGHT_STRIDE_BYTES,
    );
    expect(small.byteLength).toBe(
      layout.glassBase * 16 +
        scene.glassShapes.length * GLASS_SHAPE_STRIDE_BYTES,
    );
    expect(floats[layout.lightBase * 4]).toBe(scene.lights[0]?.quadIndex);
    const sphere = scene.glassShapes[0];
    if (sphere?.kind !== "sphere") throw new Error("expected a sphere first");
    expect(floats[layout.glassBase * 4]).toBe(Math.fround(sphere.center.x));
    expect(floats[layout.glassBase * 4 + 7]).toBe(Math.fround(sphere.radius));
  });

  it("is read with the strides the packers write", () => {
    const constant = (name: string): number =>
      Number(new RegExp(`const ${name}: u32 = (\\d+)u;`).exec(sceneWgsl)?.[1]);
    expect(constant("SMALL_HEADER_VEC4S")).toBe(1);
    expect(constant("QUAD_VEC4S") * 16).toBe(QUAD_STRIDE_BYTES);
    expect(constant("GLASS_SHAPE_VEC4S") * 16).toBe(GLASS_SHAPE_STRIDE_BYTES);
    expect(LIGHT_STRIDE_BYTES).toBe(16);
  });

  it("reads a triangle and its shading row with the strides the mesh packer writes", () => {
    const constant = (path: string, name: string): number =>
      Number(
        new RegExp(`const ${name}: u32 = (\\d+)u;`).exec(
          sources[path] ?? "",
        )?.[1],
      );
    expect(constant("./shaders/scene-mesh.wgsl", "MESH_POSITION_VEC2S")).toBe(
      MESH_POSITION_VEC2S,
    );
    expect(
      constant("./shaders/scene-mesh-texture.wgsl", "MESH_SHADING_UV_OFFSET"),
    ).toBe(SHADING_NORMAL_VEC2S);
  });
});

describe("storage buffers per pass", () => {
  const storageIn = (source: string): number =>
    [...source.matchAll(/var<storage/g)].length;

  it("gives the scene four storage bindings with a mesh and two without", () => {
    expect(storageIn(composeScene(true, true))).toBe(4);
    expect(storageIn(composeScene(false))).toBe(2);
  });

  it("keeps every pass within the default limit of 8 once the scene's four are added", () => {
    const scene = storageIn(composeScene(true, true));
    const offenders = Object.entries(sources)
      .filter(([path]) => !/scene[^/]*\.wgsl$/.test(path))
      .map(([path, source]) => [path, scene + storageIn(source)] as const)
      .filter(([, count]) => count > 8);
    expect(offenders).toEqual([]);
  });
});
