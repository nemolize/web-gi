import { describe, expect, it } from "vitest";

import { vec3 } from "@/gi/math";
import { makeSceneMesh } from "@/gi/mesh";
import { decodeMesh, encodeMesh, MeshFileError } from "@/gi/mesh-file";
import type { MeshModelManifest } from "@/gi/mesh-loader";
import {
  describeMeshLoad,
  loadMeshModel,
  MeshLoadError,
} from "@/gi/mesh-loader";
import { meshLayout, packMeshRegion } from "@/gi/mesh-pack";
import { icosphere } from "@/gi/mesh-shapes";
import { traceMeshClosest } from "@/gi/mesh-trace";

const MATERIAL = { albedo: vec3(0.2, 0.4, 0.6), emission: vec3(0, 0, 0) };
const sceneMesh = makeSceneMesh(icosphere(vec3(0, 0, 0), 1, 2, MATERIAL, true));
const file = encodeMesh(sceneMesh);

const sha256 = async (buffer: ArrayBuffer): Promise<string> =>
  Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", buffer)),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");

const manifestFor = async (
  buffer: ArrayBuffer,
): Promise<MeshModelManifest> => ({
  name: "Test model",
  url: "https://models.example.com/test.wgmb",
  bytes: buffer.byteLength,
  sha256: await sha256(buffer),
});

const respond =
  (body: ArrayBuffer | string, init: ResponseInit = {}) =>
  () =>
    Promise.resolve(new Response(body, init));

describe("the mesh file", () => {
  it("round-trips a mesh so a ray hits the same place", () => {
    const decoded = decodeMesh(file);
    const ray = [vec3(0.1, 0.2, 5), vec3(0, 0, -1)] as const;
    expect(traceMeshClosest(decoded, ...ray)?.t).toBeCloseTo(
      traceMeshClosest(sceneMesh, ...ray)?.t ?? Number.NaN,
      6,
    );
    expect(decoded.mesh.normals).toBeDefined();
    expect(decoded.mesh.materials[0]?.albedo.z).toBeCloseTo(0.6);
    expect(decoded.mesh.materials[0]?.surface).toBeUndefined();
  });

  it("round-trips a water material and exposes its flag to the shader", () => {
    const data = encodeMesh({
      ...sceneMesh,
      mesh: {
        ...sceneMesh.mesh,
        materials: [{ ...MATERIAL, surface: "water" }, MATERIAL],
      },
    });
    const decoded = decodeMesh(data);
    expect(decoded.mesh.materials.map(({ surface }) => surface)).toEqual([
      "water",
      undefined,
    ]);
    const materialsAt = meshLayout(decoded, 0).materials * 8;
    const gpu = packMeshRegion(decoded, 0).clusterRecords;
    expect(gpu[materialsAt + 7]).toBe(0x40000);
    expect(gpu[materialsAt + 15]).toBe(0);

    const words = new Uint32Array(data);
    words[words.length - 1] = 3;
    expect(() => decodeMesh(data)).toThrow(/surface type/);
  });

  it("packs the cutaway bit for a cutaway mirror only", () => {
    const pack = (material: (typeof sceneMesh.mesh.materials)[number]) => {
      const mesh = {
        ...sceneMesh,
        mesh: { ...sceneMesh.mesh, materials: [material] },
      };
      return packMeshRegion(mesh, 0).clusterRecords[
        meshLayout(mesh, 0).materials * 8 + 7
      ];
    };
    expect(pack({ ...MATERIAL, surface: "mirror", cutaway: true })).toBe(
      0x180000,
    );
    expect(pack({ ...MATERIAL, surface: "mirror" })).toBe(0x80000);
  });

  it("round-trips a mirror alone and beside water, and exposes its flag", () => {
    const withMaterials = (
      materials: (typeof sceneMesh.mesh.materials)[number][],
    ): ArrayBuffer =>
      encodeMesh({ ...sceneMesh, mesh: { ...sceneMesh.mesh, materials } });
    const alone = decodeMesh(
      withMaterials([{ ...MATERIAL, surface: "mirror" }]),
    );
    expect(alone.mesh.materials[0]?.surface).toBe("mirror");
    const gpu = packMeshRegion(alone, 0).clusterRecords;
    expect(gpu[meshLayout(alone, 0).materials * 8 + 7]).toBe(0x80000);

    const mixed = decodeMesh(
      withMaterials([
        { ...MATERIAL, surface: "water" },
        { ...MATERIAL, surface: "mirror" },
        MATERIAL,
      ]),
    );
    expect(mixed.mesh.materials.map(({ surface }) => surface)).toEqual([
      "water",
      "mirror",
      undefined,
    ]);
    const base = meshLayout(mixed, 0).materials * 8;
    const mixedGpu = packMeshRegion(mixed, 0).clusterRecords;
    expect([7, 15, 23].map((at) => mixedGpu[base + at])).toEqual([
      0x40000, 0x80000, 0,
    ]);
  });

  it("rejects a mirror that emits when the file loads", () => {
    const data = encodeMesh({
      ...sceneMesh,
      mesh: {
        ...sceneMesh.mesh,
        materials: [
          { albedo: vec3(0, 0, 0), emission: vec3(1, 1, 1), surface: "mirror" },
        ],
      },
    });
    expect(() => decodeMesh(data)).toThrow(/emissive mirror/);
  });

  it("preserves a texture alongside surface types", () => {
    const texture = {
      atlasSide: 1,
      atlas: Uint8Array.of(7, 15, 31, 255),
      uvs: new Float32Array(sceneMesh.mesh.materialIds.length * 6),
      tiles: [{ x: 0, y: 0, width: 1, height: 1, masked: false }],
    };
    const decoded = decodeMesh(
      encodeMesh({
        ...sceneMesh,
        mesh: {
          ...sceneMesh.mesh,
          materials: [{ ...MATERIAL, surface: "water" }],
          texture,
        },
      }),
    );
    expect(decoded.mesh.texture).toEqual(texture);
    expect(decoded.mesh.materials[0]?.surface).toBe("water");
    const materialAt = meshLayout(decoded, 0).materials * 8;
    expect(packMeshRegion(decoded, 0).clusterRecords[materialAt + 7]).toBe(
      0x50000,
    );
  });

  it("rejects what the shader could not trust", () => {
    const words = (edit: (u32: Uint32Array, f32: Float32Array) => void) => {
      const copy = file.slice(0);
      edit(new Uint32Array(copy), new Float32Array(copy));
      return copy;
    };
    expect(() => decodeMesh(new ArrayBuffer(10))).toThrow(MeshFileError);
    expect(() => decodeMesh(words((u) => void (u[0] = 1)))).toThrow(/magic/);
    expect(() => decodeMesh(words((u) => void (u[1] = 9)))).toThrow(/version/);
    expect(() => decodeMesh(file.slice(0, file.byteLength - 4))).toThrow(
      /section sizes/,
    );
    expect(() => decodeMesh(words((u) => void (u[7 + 1] = 0)))).not.toThrow();
    const positionsAt = 8 + sceneMesh.bvh.nodeCount * 8;
    expect(() =>
      decodeMesh(words((_, f) => void (f[positionsAt] = Number.NaN))),
    ).toThrow(/non-finite/);
    const idsAt = positionsAt + sceneMesh.mesh.materialIds.length * 18;
    expect(() => decodeMesh(words((u) => void (u[idsAt] = 7)))).toThrow(
      /material id/,
    );
    expect(() => decodeMesh(words((u) => void (u[6] = 40)))).toThrow(
      /too deep/,
    );
    expect(() => decodeMesh(words((_, f) => void (f[8 + 3] = 1e9)))).toThrow(
      /node reference/,
    );
  });
});

describe("loadMeshModel", () => {
  it("reports progress, then returns the mesh", async () => {
    const manifest = await manifestFor(file);
    const stages: string[] = [];
    const loaded = await loadMeshModel(manifest, {
      fetch: respond(file),
      onProgress: (p) => stages.push(p.stage),
    });
    expect(loaded.bvh.nodeCount).toBe(sceneMesh.bvh.nodeCount);
    expect(stages[0]).toBe("fetching");
    expect(stages.slice(-2)).toEqual(["verifying", "building"]);
  });

  it("says what is fetched, from where and how large", async () => {
    expect(describeMeshLoad(await manifestFor(file))).toMatch(
      /Test model from models\.example\.com, \d+\.\d MiB/,
    );
  });

  it("fails with a message and returns nothing for a 404, a cut download, a wrong size and a page served as 200", async () => {
    const manifest = await manifestFor(file);
    await expect(
      loadMeshModel(manifest, { fetch: respond("no", { status: 404 }) }),
    ).rejects.toThrow(/404/);
    await expect(
      loadMeshModel(manifest, {
        fetch: () => Promise.reject(new TypeError("offline")),
      }),
    ).rejects.toThrow(/Could not reach/);
    await expect(
      loadMeshModel(manifest, { fetch: respond(file.slice(0, 100)) }),
    ).rejects.toThrow(/expected/);
    await expect(
      loadMeshModel(manifest, { fetch: respond("<!doctype html>") }),
    ).rejects.toThrow(MeshLoadError);
    const tampered = file.slice(0);
    const last = new Uint8Array(tampered);
    last[last.length - 1] = (last[last.length - 1] ?? 0) ^ 1;
    await expect(
      loadMeshModel(manifest, { fetch: respond(tampered) }),
    ).rejects.toThrow(/hash/);
  });

  it("surfaces a decode failure for a file with a matching hash", async () => {
    const bad = new ArrayBuffer(64);
    await expect(
      loadMeshModel(await manifestFor(bad), { fetch: respond(bad) }),
    ).rejects.toThrow(/Invalid mesh file/);
  });

  it("stops quietly when the request is aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    const manifest = await manifestFor(file);
    await expect(
      loadMeshModel(manifest, {
        signal: controller.signal,
        fetch: () => Promise.reject(new DOMException("aborted", "AbortError")),
      }),
    ).rejects.toThrow(/aborted/);
  });
});
