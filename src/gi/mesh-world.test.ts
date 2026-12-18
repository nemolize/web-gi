import { describe, expect, it } from "vitest";

import { vec3 } from "@/gi/math";
import type { SceneMesh, TriangleMesh } from "@/gi/mesh";
import { makeSceneMesh } from "@/gi/mesh";
import type { InstanceTransform, MeshWorld } from "@/gi/mesh-world";
import {
  decodeSurfaceId,
  IDENTITY_TRANSFORM,
  identityMeshWorld,
  isFlatWorld,
  makeMeshWorld,
  surfaceBases,
  worldSurfaceId,
} from "@/gi/mesh-world";
import { buildMeshScene, buildScene } from "@/gi/scene";
import sceneWgsl from "@/gi/shaders/scene.wgsl?raw";
import sceneMeshWgsl from "@/gi/shaders/scene-mesh.wgsl?raw";
import {
  assertSurfaceRange,
  DIFFUSE_SPHERE_ID_BASE,
  MESH_ID_BASE,
  MESH_SURFACE_CAPACITY,
  meshSurfaceId,
} from "@/gi/surface-id";

const material = { albedo: vec3(0.5, 0.5, 0.5), emission: vec3(0, 0, 0) };

const triangles = (count: number): TriangleMesh => ({
  positions: new Float32Array(
    Array.from({ length: count }, (_, t) => [
      t,
      0,
      0,
      t + 1,
      0,
      0,
      t,
      1,
      0,
    ]).flat(),
  ),
  materialIds: new Uint32Array(count),
  materials: [material],
});

const prototype = (count: number): SceneMesh => makeSceneMesh(triangles(count));

const wgslConstant = (source: string, name: string): number => {
  const match = new RegExp(`const ${name}: u32 = (0x[0-9a-f]+)u;`).exec(source);
  if (match?.[1] === undefined) throw new Error(`${name} not found in WGSL`);
  return Number(match[1]);
};

describe("surface id constants", () => {
  it("equal the WGSL constants they mirror", () => {
    expect(MESH_ID_BASE).toBe(wgslConstant(sceneMeshWgsl, "MESH_ID_BASE"));
    expect(DIFFUSE_SPHERE_ID_BASE).toBe(
      wgslConstant(sceneWgsl, "DIFFUSE_SPHERE_ID_BASE"),
    );
  });

  it("leaves 2^29 ids and keeps every replay code in a u32", () => {
    expect(MESH_SURFACE_CAPACITY).toBe(2 ** 29);
    const largest = meshSurfaceId(0, MESH_SURFACE_CAPACITY - 1);
    expect(largest).toBe(DIFFUSE_SPHERE_ID_BASE - 1);
    expect(largest * 2 + 1).toBeLessThanOrEqual(0x7fffffff);
  });

  it("accepts 2^29 surfaces and rejects one more, without allocating them", () => {
    expect(() => {
      assertSurfaceRange(0, 2 ** 29);
    }).not.toThrow();
    expect(() => {
      assertSurfaceRange(0, 2 ** 29 + 1);
    }).toThrow(RangeError);
    expect(() => {
      assertSurfaceRange(2 ** 29, 1);
    }).toThrow(RangeError);
    expect(() => {
      assertSurfaceRange(-1, 1);
    }).toThrow(RangeError);
    expect(() => {
      assertSurfaceRange(0, Number.NaN);
    }).toThrow(RangeError);
  });
});

describe("identity world", () => {
  it("is one prototype, one identity instance and one leaf", () => {
    const mesh = prototype(5);
    const world = identityMeshWorld(mesh);
    expect(world.prototypes).toEqual([mesh]);
    expect(world.instances).toEqual([
      { prototypeId: 0, transform: IDENTITY_TRANSFORM },
    ]);
    expect(world.topLevel.nodeCount).toBe(1);
    expect(Array.from(world.topLevel.nodes.subarray(3, 8))).toEqual([
      0,
      ...Array.from(world.topLevel.nodes.subarray(4, 7)),
      1,
    ]);
    expect(isFlatWorld(world.prototypes, world.instances)).toBe(true);
  });

  it("gives surface ids equal to MESH_ID_BASE + tri", () => {
    const world = identityMeshWorld(prototype(7));
    for (let tri = 0; tri < 7; tri++) {
      expect(worldSurfaceId(world, 0, tri)).toBe(MESH_ID_BASE + tri);
    }
  });

  it("is attached to every scene that has a mesh and to no other", () => {
    const mesh = prototype(3);
    const scene = buildMeshScene(mesh);
    expect(scene.mesh).toBe(mesh);
    if (scene.world === undefined) throw new Error("scene has no world");
    expect(isFlatWorld(scene.world.prototypes, scene.world.instances)).toBe(
      true,
    );
    expect(buildScene("classic").world).toBeUndefined();
  });
});

describe("surface ids across instances", () => {
  const two = (): MeshWorld =>
    makeMeshWorld(
      [prototype(3), prototype(4)],
      [
        { prototypeId: 0, transform: IDENTITY_TRANSFORM },
        { prototypeId: 1, transform: IDENTITY_TRANSFORM },
        { prototypeId: 0, transform: IDENTITY_TRANSFORM },
      ],
    );

  it("starts each instance after the triangles of the earlier ones", () => {
    expect(surfaceBases(two())).toEqual([0, 3, 7]);
  });

  it("never gives two surfaces one id, and decodes every id back", () => {
    const world = two();
    const seen = new Map<number, string>();
    world.instances.forEach(({ prototypeId }, instanceId) => {
      const count = world.prototypes[prototypeId]?.mesh.materialIds.length ?? 0;
      for (let local = 0; local < count; local++) {
        const id = worldSurfaceId(world, instanceId, local);
        expect(seen.has(id)).toBe(false);
        seen.set(id, `${instanceId}:${local}`);
        expect(decodeSurfaceId(world, id)).toEqual({
          instanceId,
          localTriangle: local,
        });
      }
    });
    expect(seen.size).toBe(10);
    expect(decodeSurfaceId(world, MESH_ID_BASE + 10)).toBeUndefined();
    expect(decodeSurfaceId(world, MESH_ID_BASE - 1)).toBeUndefined();
  });

  it("does not depend on where a prototype is stored", () => {
    const [small, large] = [prototype(3), prototype(4)];
    const place = (prototypeId: number) => ({
      prototypeId,
      transform: IDENTITY_TRANSFORM,
    });
    const a = makeMeshWorld([small, large], [place(0), place(1), place(0)]);
    const b = makeMeshWorld([large, small], [place(1), place(0), place(1)]);
    for (const [instance, count] of [
      [0, 3],
      [1, 4],
      [2, 3],
    ] as const) {
      for (let local = 0; local < count; local++) {
        expect(worldSurfaceId(b, instance, local)).toBe(
          worldSurfaceId(a, instance, local),
        );
      }
    }
  });

  it("refuses an out-of-range local triangle", () => {
    const world = two();
    expect(() => worldSurfaceId(world, 0, 3)).toThrow(RangeError);
    expect(() => worldSurfaceId(world, 9, 0)).toThrow(RangeError);
    expect(() => worldSurfaceId(world, 0, -1)).toThrow(RangeError);
  });
});

describe("construction", () => {
  it("rejects a world with no prototype or no instance", () => {
    expect(() => makeMeshWorld([], [])).toThrow(RangeError);
    expect(() => makeMeshWorld([prototype(1)], [])).toThrow(RangeError);
  });

  it("rejects an instance of a missing prototype", () => {
    expect(() =>
      makeMeshWorld(
        [prototype(1)],
        [{ prototypeId: 1, transform: IDENTITY_TRANSFORM }],
      ),
    ).toThrow(RangeError);
  });
});

describe("what makes a world flat", () => {
  const withTransform = (transform: InstanceTransform): MeshWorld => ({
    prototypes: [prototype(2)],
    instances: [{ prototypeId: 0, transform }],
    topLevel: identityMeshWorld(prototype(2)).topLevel,
  });

  const refused: [string, InstanceTransform][] = [
    ["a translation", { ...IDENTITY_TRANSFORM, translation: vec3(1, 0, 0) }],
    [
      "a rotation",
      { ...IDENTITY_TRANSFORM, rotation: [0, 0.7071068, 0, 0.7071068] },
    ],
    ["scale 2", { ...IDENTITY_TRANSFORM, scale: 2 }],
    ["scale 0", { ...IDENTITY_TRANSFORM, scale: 0 }],
    ["scale -1", { ...IDENTITY_TRANSFORM, scale: -1 }],
    ["scale NaN", { ...IDENTITY_TRANSFORM, scale: Number.NaN }],
  ];

  it.each(refused)("is not flat with %s", (_, transform) => {
    const world = withTransform(transform);
    expect(isFlatWorld(world.prototypes, world.instances)).toBe(false);
  });

  it("is not flat with two instances", () => {
    const world = makeMeshWorld(
      [prototype(2)],
      [
        { prototypeId: 0, transform: IDENTITY_TRANSFORM },
        { prototypeId: 0, transform: IDENTITY_TRANSFORM },
      ],
    );
    expect(isFlatWorld(world.prototypes, world.instances)).toBe(false);
  });

  it("is not flat with a valid but moved instance", () => {
    const moved = makeMeshWorld(
      [prototype(2)],
      [
        {
          prototypeId: 0,
          transform: { ...IDENTITY_TRANSFORM, translation: vec3(0, 3, 0) },
        },
      ],
    );
    expect(isFlatWorld(moved.prototypes, moved.instances)).toBe(false);
  });

  it("makeMeshWorld rejects a non-positive or non-finite scale and a non-unit rotation", () => {
    for (const transform of [
      { ...IDENTITY_TRANSFORM, scale: 0 },
      { ...IDENTITY_TRANSFORM, scale: -1 },
      { ...IDENTITY_TRANSFORM, scale: Number.NaN },
      { ...IDENTITY_TRANSFORM, rotation: [0, 0, 0, 2] as const },
    ]) {
      expect(() =>
        makeMeshWorld([prototype(1)], [{ prototypeId: 0, transform }]),
      ).toThrow(RangeError);
    }
  });
});

describe("emissive prototypes", () => {
  const emitter = (): SceneMesh =>
    makeSceneMesh({
      ...triangles(1),
      materials: [{ albedo: vec3(0, 0, 0), emission: vec3(5, 5, 5) }],
    });
  const moved: InstanceTransform = {
    ...IDENTITY_TRANSFORM,
    translation: vec3(1, 0, 0),
  };

  it("are refused once the world places more than one identity instance", () => {
    expect(() =>
      makeMeshWorld(
        [emitter()],
        [
          { prototypeId: 0, transform: IDENTITY_TRANSFORM },
          { prototypeId: 0, transform: moved },
        ],
      ),
    ).toThrow(/non-emissive/);
    expect(() =>
      makeMeshWorld([emitter()], [{ prototypeId: 0, transform: moved }]),
    ).toThrow(/non-emissive/);
    expect(() =>
      makeMeshWorld(
        [prototype(1), emitter()],
        [{ prototypeId: 0, transform: IDENTITY_TRANSFORM }],
      ),
    ).toThrow(/non-emissive/);
  });

  it("are refused only when a triangle uses the emissive material", () => {
    const unused = makeSceneMesh({
      ...triangles(1),
      materials: [
        { albedo: vec3(1, 1, 1), emission: vec3(0, 0, 0) },
        { albedo: vec3(0, 0, 0), emission: vec3(5, 5, 5) },
      ],
    });
    expect(() =>
      makeMeshWorld(
        [unused],
        [
          { prototypeId: 0, transform: IDENTITY_TRANSFORM },
          { prototypeId: 0, transform: moved },
        ],
      ),
    ).not.toThrow();
  });

  it("stay allowed as the one identity instance of the flat path", () => {
    const mesh = emitter();
    const flat = identityMeshWorld(mesh);
    expect(isFlatWorld(flat.prototypes, flat.instances)).toBe(true);
  });
});
