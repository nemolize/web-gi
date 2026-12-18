import { describe, expect, it } from "vitest";

import { vec3 } from "@/gi/math";
import type { TriangleMesh } from "@/gi/mesh";
import { makeSceneMesh } from "@/gi/mesh";
import { decodeMesh, encodeMesh, MeshFileError } from "@/gi/mesh-file";
import { meshLayout, meshShadingStride, packMeshRegion } from "@/gi/mesh-pack";
import type { MeshTexture } from "@/gi/mesh-texture";
import {
  atlasFloatCount,
  encodeTileOrigin,
  encodeTileShape,
  MESH_ALPHA_OPAQUE,
  packAtlasBytes,
  sampleMeshTexel,
  unpackAtlasByte,
} from "@/gi/mesh-texture";
import { traceMeshClosest, traceMeshOccluded } from "@/gi/mesh-trace";
import textureWgsl from "@/gi/shaders/scene-mesh-texture.wgsl?raw";

const MATERIAL = { albedo: vec3(0.5, 0.5, 0.5), emission: vec3(0, 0, 0) };

const alphaTexture = (
  alphas: readonly number[],
  uvs: readonly number[],
  materialCount = 2,
): MeshTexture => {
  const atlas = new Uint8Array(4 * 4 * 4);
  alphas.forEach((alpha, i) => {
    const at = (Math.floor(i / 2) * 4 + (i % 2)) * 4;
    atlas.set([10 * (i + 1), 20 * (i + 1), 30 * (i + 1), alpha], at);
  });
  return {
    uvs: Float32Array.from(uvs),
    atlasSide: 4,
    atlas,
    tiles: [
      { x: 0, y: 0, width: 2, height: 2, masked: true },
      ...Array.from({ length: materialCount - 1 }, () => undefined),
    ],
  };
};

const cardAndWall = (alphas: readonly number[]): TriangleMesh => {
  const quad = (z: number): number[] => [
    0,
    0,
    z,
    1,
    0,
    z,
    1,
    1,
    z,
    0,
    0,
    z,
    1,
    1,
    z,
    0,
    1,
    z,
  ];
  return {
    positions: Float32Array.from([...quad(0), ...quad(-1)]),
    materialIds: Uint32Array.of(0, 0, 1, 1),
    materials: [MATERIAL, MATERIAL],
    texture: alphaTexture(
      alphas,
      [0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    ),
  };
};

const ray = (x: number, y: number) => [vec3(x, y, 5), vec3(0, 0, -1)] as const;

describe("the atlas bytes", () => {
  it("round-trip through floats without a NaN or a lane past 2^24", () => {
    const bytes = Uint8Array.of(0x7f, 0xc0, 0x00, 0x01, 0xff, 0xff, 0xff, 0x00);
    const floats = packAtlasBytes(bytes);
    expect(floats).toHaveLength(atlasFloatCount(bytes.length));
    for (const value of floats) {
      expect(Number.isFinite(value)).toBe(true);
      expect(value).toBeLessThan(2 ** 24);
    }
    expect(Array.from(bytes, (_, i) => unpackAtlasByte(floats, i))).toEqual(
      Array.from(bytes),
    );
  });
});

describe("texel lookup", () => {
  const texture = alphaTexture([255, 0, 128, 127], []);
  const tile = texture.tiles[0];
  if (tile === undefined) throw new Error("tile");

  it("reads V up from the top row and wraps UVs by repeat", () => {
    expect(sampleMeshTexel(texture, tile, 0.25, 0.75).r).toBe(10);
    expect(sampleMeshTexel(texture, tile, 0.75, 0.75).r).toBe(20);
    expect(sampleMeshTexel(texture, tile, 0.25, 0.25).r).toBe(30);
    expect(sampleMeshTexel(texture, tile, 1.25, 0.25).r).toBe(30);
    expect(sampleMeshTexel(texture, tile, -0.75, -0.75).r).toBe(30);
  });

  it("opens at alpha 128 and not at 127", () => {
    expect(MESH_ALPHA_OPAQUE).toBe(128);
    expect(sampleMeshTexel(texture, tile, 0.25, 0.25).a).toBe(128);
    expect(sampleMeshTexel(texture, tile, 0.75, 0.25).a).toBe(127);
  });

  it("encodes a tile so a zero shape means no texture", () => {
    expect(encodeTileShape(undefined)).toBe(0);
    expect(encodeTileShape({ ...tile, width: 1, height: 1 })).toBeGreaterThan(
      0,
    );
    expect(encodeTileOrigin({ ...tile, x: 3, y: 2 })).toBe(3 + 2 * 4096);
  });
});

describe("a masked card in the CPU ray mirror", () => {
  const holeAt = makeSceneMesh(cardAndWall([0, 0, 0, 0]));
  const solid = makeSceneMesh(cardAndWall([255, 255, 255, 255]));
  const half = makeSceneMesh(cardAndWall([255, 0, 255, 0]));

  it("is hit where it is opaque", () => {
    expect(traceMeshClosest(solid, ...ray(0.5, 0.2))?.t).toBeCloseTo(5);
  });

  it("lets a ray through a hole to the wall behind it", () => {
    expect(traceMeshClosest(holeAt, ...ray(0.5, 0.2))?.t).toBeCloseTo(6);
  });

  it("keeps the closest t of a hit behind a hole", () => {
    const [ro, rd] = ray(0.25, 0.25);
    expect(traceMeshClosest(half, ro, rd)?.t).toBeCloseTo(5);
    expect(traceMeshClosest(half, vec3(0.75, 0.25, 5), rd)?.t).toBeCloseTo(6);
  });

  it("lets a shadow ray stop short of the wall or reach it", () => {
    const [ro, rd] = ray(0.5, 0.2);
    expect(traceMeshOccluded(holeAt, ro, rd, 5.5)).toBe(false);
    expect(traceMeshOccluded(holeAt, ro, rd, 7)).toBe(true);
    expect(traceMeshOccluded(solid, ro, rd, 5.5)).toBe(true);
  });
});

describe("a textured mesh on the GPU side", () => {
  it("keeps each triangle's UVs after the BVH reorders them", () => {
    const count = 40;
    const positions = new Float32Array(count * 9);
    const uvs = new Float32Array(count * 6);
    for (let t = 0; t < count; t++) {
      const x = (t * 37) % 40;
      positions.set([x, 0, 0, x + 1, 0, 0, x, 1, 0], t * 9);
      uvs.set([t, 0.5, t + 0.25, 0.5, t, 0.75], t * 6);
    }
    const sceneMesh = makeSceneMesh({
      positions,
      materialIds: new Uint32Array(count),
      materials: [MATERIAL],
      texture: {
        uvs,
        atlasSide: 4,
        atlas: new Uint8Array(64),
        tiles: [{ x: 0, y: 0, width: 4, height: 4, masked: false }],
      },
    });
    expect(Array.from(sceneMesh.bvh.order)).not.toEqual(
      Array.from({ length: count }, (_, i) => i),
    );
    const layout = meshLayout(sceneMesh, 0);
    const packed = packMeshRegion(sceneMesh, 0);
    const stride = meshShadingStride(sceneMesh);
    expect(stride).toBe(6);
    sceneMesh.bvh.order.forEach((source, i) => {
      const at = i * stride * 2 + 6;
      expect(Array.from(packed.shading.subarray(at, at + 6))).toEqual(
        Array.from(uvs.subarray(source * 6, source * 6 + 6)),
      );
    });
    expect(Array.from(packed.clusterRecords.subarray(4, 7))).toEqual([
      0,
      layout.atlas,
      4,
    ]);
    expect(packed.clusterRecords[1]).toBe(stride);
    expect(layout.end).toBeGreaterThan(layout.atlas);
  });
});

describe("the packed region the shader reads", () => {
  const packedTexel = (
    packed: Float32Array,
    materialId: number,
    u: number,
    v: number,
    materialsAt: number,
  ) => {
    const lane = (record: number, slot: number): number =>
      packed[record * 8 + slot] ?? 0;
    const atlasBase = lane(0, 5);
    const side = lane(0, 6);
    const origin = lane(materialsAt + materialId, 3);
    const shape = lane(materialsAt + materialId, 7);
    const width = (shape & 255) + 1;
    const height = ((shape >> 8) & 255) + 1;
    const x =
      (origin & 4095) +
      Math.min(Math.floor((u - Math.floor(u)) * width), width - 1);
    const fy = 1 - v - Math.floor(1 - v);
    const y = (origin >> 12) + Math.min(Math.floor(fy * height), height - 1);
    const byteAt = (offset: number): number => {
      const word = Math.floor(offset / 3);
      const value = lane(atlasBase + (word >> 3), word & 7);
      return Math.floor(value / 2 ** (8 * (offset % 3))) & 255;
    };
    const at = (y * side + x) * 4;
    return {
      r: byteAt(at),
      g: byteAt(at + 1),
      b: byteAt(at + 2),
      a: byteAt(at + 3),
      masked: (shape & 0x20000) !== 0,
    };
  };

  it("samples the same texels as the typed lookup", () => {
    const sceneMesh = makeSceneMesh(cardAndWall([255, 0, 128, 127]));
    const layout = meshLayout(sceneMesh, 0);
    const packed = packMeshRegion(sceneMesh, 0).clusterRecords;
    const texture = sceneMesh.mesh.texture;
    const tile = texture?.tiles[0];
    if (texture === undefined || tile === undefined) throw new Error("texture");
    for (const [u, v] of [
      [0.25, 0.75],
      [0.75, 0.75],
      [0.25, 0.25],
      [0.75, 0.25],
      [1.25, -0.25],
      [-0.6, 2.4],
    ] as const) {
      const expected = sampleMeshTexel(texture, tile, u, v);
      const got = packedTexel(packed, 0, u, v, layout.materials);
      expect([got.r, got.g, got.b, got.a]).toEqual([
        expected.r,
        expected.g,
        expected.b,
        expected.a,
      ]);
      expect(got.masked).toBe(true);
    }
    expect(packedTexel(packed, 1, 0.5, 0.5, layout.materials).masked).toBe(
      false,
    );
  });
});

describe("the WGSL constants the tile encoding pins", () => {
  const constant = (name: string): number => {
    const match = new RegExp(`const ${name}: u32 = (0x[0-9a-f]+|\\d+)u;`).exec(
      textureWgsl,
    );
    if (match?.[1] === undefined) throw new Error(`${name} not found`);
    return Number(match[1]);
  };
  const tile = { x: 0, y: 0, width: 1, height: 1, masked: false };

  it("reads the alpha threshold, flag bits and shifts the encoder writes", () => {
    expect(constant("MESH_ALPHA_OPAQUE")).toBe(MESH_ALPHA_OPAQUE);
    expect(constant("MESH_TILE_TEXTURED")).toBe(encodeTileShape(tile));
    expect(constant("MESH_TILE_MASKED")).toBe(
      encodeTileShape({ ...tile, masked: true }) - encodeTileShape(tile),
    );
    const sized = encodeTileShape({ ...tile, width: 3, height: 5 });
    const mask = constant("MESH_TILE_SIDE_MASK");
    expect((sized & mask) + 1).toBe(3);
    expect(((sized >> constant("MESH_TILE_HEIGHT_SHIFT")) & mask) + 1).toBe(5);
    const origin = encodeTileOrigin({ ...tile, x: 7, y: 9 });
    expect(origin & constant("MESH_TILE_ORIGIN_MASK")).toBe(7);
    expect(origin >> constant("MESH_TILE_ORIGIN_SHIFT")).toBe(9);
  });
});

describe("the textured mesh file", () => {
  const source = makeSceneMesh(cardAndWall([255, 0, 255, 0]));
  const file = encodeMesh(source);

  it("round-trips UVs, tiles and the atlas", () => {
    const decoded = decodeMesh(file);
    expect(new Uint32Array(file)[1]).toBe(2);
    expect(Array.from(decoded.mesh.texture?.atlas ?? [])).toEqual(
      Array.from(source.mesh.texture?.atlas ?? [1]),
    );
    expect(decoded.mesh.texture?.tiles[0]).toEqual(
      source.mesh.texture?.tiles[0],
    );
    expect(decoded.mesh.texture?.tiles[1]).toBeUndefined();
    expect(traceMeshClosest(decoded, ...ray(0.25, 0.25))?.t).toBeCloseTo(5);
    expect(traceMeshClosest(decoded, ...ray(0.75, 0.25))?.t).toBeCloseTo(6);
  });

  it("writes a mesh without a texture as version 1", () => {
    const plain = makeSceneMesh({
      positions: Float32Array.of(0, 0, 0, 1, 0, 0, 0, 1, 0),
      materialIds: Uint32Array.of(0),
      materials: [MATERIAL],
    });
    const buffer = encodeMesh(plain);
    expect(new Uint32Array(buffer)[1]).toBe(1);
    expect(decodeMesh(buffer).mesh.texture).toBeUndefined();
  });

  it("rejects a truncated file, a tile off the atlas and a NaN UV", () => {
    const words = (edit: (u32: Uint32Array, f32: Float32Array) => void) => {
      const copy = file.slice(0);
      edit(new Uint32Array(copy), new Float32Array(copy));
      return copy;
    };
    const tableAt =
      8 + (Number(new Uint32Array(file)[3]) * 8 + 4 * 9 + 4 + 2 * 6 + 4 * 6);
    expect(() => decodeMesh(file.slice(0, file.byteLength - 4))).toThrow(
      MeshFileError,
    );
    expect(() => decodeMesh(words((u) => void (u[tableAt] = 3)))).toThrow(
      /tile out of range/,
    );
    expect(() =>
      decodeMesh(words((_, f) => void (f[tableAt - 4 * 6 + 1] = Number.NaN))),
    ).toThrow(/uv/);
    expect(() => decodeMesh(words((u) => void (u[7] = 0)))).toThrow(
      /atlas size/,
    );
  });
});
