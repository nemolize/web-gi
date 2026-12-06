import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { parseMapPath, readMaterials, readObj } from "./convert-obj";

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
