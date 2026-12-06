import { createHash } from "node:crypto";
import { mkdtemp, readFile, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it, vi } from "vitest";

import { vec3 } from "@/gi/math";
import { makeSceneMesh } from "@/gi/mesh";

import {
  parseMapPath,
  readMaterials,
  readObj,
  writeMeshFile,
} from "./convert-obj";
import { materialAlbedo } from "./obj-textures";

const write = async (name: string, text: string): Promise<string> => {
  const path = join(await mkdtemp(join(tmpdir(), "convert-obj-")), name);
  await writeFile(path, text);
  return path;
};

describe("MTL maps", () => {
  it("reads a path with backslashes and refuses an option", () => {
    expect(parseMapPath("\tmap_Kd ..\\Props\\a b_diff.png", "map_Kd")).toBe(
      "../Props/a b_diff.png",
    );
    expect(parseMapPath("\tmap_Kd2 x.png", "map_Kd")).toBeUndefined();
    expect(() => parseMapPath("map_d -imfchan m a.png", "map_d")).toThrow(
      /Unsupported/,
    );
  });

  it("keeps map_d apart from map_Kd", async () => {
    const mtl = await write(
      "a.mtl",
      "newmtl leaf\nKd 1 1 1\nmap_Kd ..\\a_diff.png\nmap_d ..\\a_mask.png\nnewmtl wall\nKd 0.5 0.5 0.5\n",
    );
    const [leaf, wall] = await readMaterials(mtl, true);
    expect(leaf).toMatchObject({
      colourMap: "../a_diff.png",
      maskMap: "../a_mask.png",
    });
    expect(wall?.colourMap).toBeUndefined();
  });
});

describe("OBJ vertices", () => {
  const obj = [
    "v 0 0 0",
    "v 1 0 0",
    "v 1 1 0",
    "v 0 1 0",
    "vt 0 0",
    "vt 1 0",
    "vt 1 1",
    "vt 0.5 0.5",
    "usemtl m",
    "f 1/1 2/2 3/3",
    "f 1/4 3/3 4/4",
  ].join("\n");

  it("splits a position that carries two different texture coordinates", async () => {
    const [group] = await readObj(await write("a.obj", obj), ["m"], true);
    expect(group?.positions).toHaveLength(5 * 3);
    expect(group?.uvs).toHaveLength(5 * 2);
    const first = group?.indices.slice(0, 3) ?? [];
    const second = group?.indices.slice(3, 6) ?? [];
    expect(first[0]).not.toBe(second[0]);
    expect(
      group?.uvs.slice((second[0] ?? 0) * 2, (second[0] ?? 0) * 2 + 2),
    ).toEqual([0.5, 0.5]);
  });

  it("shares the position when UVs are not wanted", async () => {
    const [group] = await readObj(await write("b.obj", obj), ["m"], false);
    expect(group?.positions).toHaveLength(4 * 3);
  });

  it("rejects an index that points nowhere", async () => {
    const bad = "v 0 0 0\nusemtl m\nf 1 2 3\n";
    await expect(
      readObj(await write("c.obj", bad), ["m"], true),
    ).rejects.toThrow(/out of range/);
  });
});

describe("material colour", () => {
  it("uses the MTL colour for a textured material and the name colour otherwise", () => {
    const def = { name: "leaf", diffuse: [0.5, 0.5, 0.5] as const };
    expect(materialAlbedo(def, true, () => [1, 0, 0])).toEqual([0.5, 0.5, 0.5]);
    expect(materialAlbedo(def, false, () => [1, 0, 0])).toEqual([1, 0, 0]);
    expect(materialAlbedo({ name: "x" }, true, undefined)).toEqual([1, 1, 1]);
    expect(() => materialAlbedo({ name: "x" }, false, undefined)).toThrow(
      /Missing or invalid/,
    );
  });
});

describe("writing a mesh file", () => {
  const oneTriangle = () =>
    makeSceneMesh({
      positions: Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0]),
      materialIds: Uint32Array.from([0]),
      materials: [{ albedo: vec3(0.5, 0.5, 0.5), emission: vec3(0, 0, 0) }],
    });

  it("prints the byte count and hash of the bytes it wrote", async () => {
    const out = join(await mkdtemp(join(tmpdir(), "write-mesh-")), "a.wgmb");
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    await writeMeshFile(oneTriangle(), out);
    const bytes = await readFile(out);
    const printed: unknown = JSON.parse(String(info.mock.calls.at(-1)?.[0]));
    info.mockRestore();
    expect(printed).toEqual({
      bytes: bytes.length,
      sha256: createHash("sha256").update(bytes).digest("hex"),
      triangles: 1,
    });
  });

  it("refuses a file over the budget and writes nothing", async () => {
    const out = join(await mkdtemp(join(tmpdir(), "write-mesh-")), "b.wgmb");
    const info = vi.spyOn(console, "info").mockImplementation(() => undefined);
    await expect(writeMeshFile(oneTriangle(), out, 10)).rejects.toThrow(
      /over the 10 budget/,
    );
    info.mockRestore();
    await expect(stat(out)).rejects.toThrow(/ENOENT/);
  });
});
