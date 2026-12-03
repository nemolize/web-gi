import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { createInterface } from "node:readline";

import { MeshoptSimplifier } from "meshoptimizer";

import { vec3 } from "@/gi/math";
import { makeSceneMesh } from "@/gi/mesh";
import { encodeMesh } from "@/gi/mesh-file";

export type Triplet = readonly [number, number, number];

const readMaterials = async (path: string) => {
  const materials: { name: string; diffuse?: Triplet }[] = [];
  for (const line of (await readFile(path, "utf8")).split(/\r?\n/)) {
    const name = /^\s*newmtl\s+(.+?)\s*$/.exec(line)?.[1];
    if (name !== undefined) {
      materials.push({ name });
      continue;
    }
    const match = /^\s*Kd\s+(\S+)\s+(\S+)\s+(\S+)\s*$/.exec(line);
    const material = materials.at(-1);
    if (match !== null && material !== undefined) {
      material.diffuse = [Number(match[1]), Number(match[2]), Number(match[3])];
    }
  }
  return materials;
};

type Group = { readonly positions: number[]; readonly indices: number[] };

const readObj = async (
  path: string,
  materialNames: readonly string[],
): Promise<Group[]> => {
  const vertices: number[] = [];
  const groups = materialNames.map((): Group => ({
    positions: [],
    indices: [],
  }));
  let current = 0;
  const lines = createInterface({
    input: createReadStream(path),
    crlfDelay: Infinity,
  });
  for await (const line of lines) {
    if (line.startsWith("v ")) {
      const [, x, y, z] = line.split(/\s+/);
      vertices.push(Number(x), Number(y), Number(z));
    } else if (line.startsWith("usemtl ")) {
      const index = materialNames.indexOf(line.slice(7).trim());
      if (index < 0) throw new Error(`Unknown material in OBJ: ${line}`);
      current = index;
    } else if (line.startsWith("f ")) {
      const corners = line
        .slice(2)
        .trim()
        .split(/\s+/)
        .map((corner) => Number(corner.split("/")[0]) - 1);
      const group = groups[current];
      if (group === undefined) throw new Error("A face precedes any usemtl");
      for (let k = 1; k + 1 < corners.length; k++) {
        group.indices.push(
          corners[0] ?? 0,
          corners[k] ?? 0,
          corners[k + 1] ?? 0,
        );
      }
    }
  }
  for (const group of groups) {
    const remap = new Map<number, number>();
    group.indices.forEach((index, i) => {
      let local = remap.get(index);
      if (local === undefined) {
        local = remap.size;
        remap.set(index, local);
        group.positions.push(
          vertices[index * 3] ?? 0,
          vertices[index * 3 + 1] ?? 0,
          vertices[index * 3 + 2] ?? 0,
        );
      }
      group.indices[i] = local;
    });
  }
  return groups;
};

type ObjConversion = {
  readonly usage: string;
  readonly targetTriangles: number;
  readonly place?: (positions: Float32Array) => void;
  readonly colourFor?: (name: string) => Triplet;
};

export const convertObj = async (
  args: readonly string[],
  conversion: ObjConversion,
): Promise<void> => {
  const [objPath, mtlPath, outPath, target] = args;
  if (objPath === undefined || mtlPath === undefined || outPath === undefined) {
    console.info(conversion.usage);
    return;
  }
  const targetTriangles =
    target === undefined ? conversion.targetTriangles : Number(target);
  await MeshoptSimplifier.ready;
  const materialDefs = await readMaterials(mtlPath);
  const names = materialDefs.map(({ name }) => name);
  const groups = await readObj(objPath, names);
  const inputTriangles = groups.reduce((n, g) => n + g.indices.length / 3, 0);
  console.info(
    `read ${String(inputTriangles)} triangles, ${String(names.length)} materials`,
  );

  const ratio = Math.min(1, targetTriangles / inputTriangles);
  const outPositions: number[] = [];
  const outMaterial: number[] = [];
  groups.forEach((group, materialIndex) => {
    if (group.indices.length === 0) return;
    const positions = Float32Array.from(group.positions);
    let indices = Uint32Array.from(group.indices);
    if (ratio < 1) {
      const wanted = Math.max(3, Math.floor((indices.length * ratio) / 3) * 3);
      indices = Uint32Array.from(
        MeshoptSimplifier.simplify(indices, positions, 3, wanted, 0.02, [])[0],
      );
    }
    for (const index of indices) {
      outPositions.push(
        positions[index * 3] ?? 0,
        positions[index * 3 + 1] ?? 0,
        positions[index * 3 + 2] ?? 0,
      );
    }
    for (let t = 0; t < indices.length / 3; t++)
      outMaterial.push(materialIndex);
  });

  const positions = Float32Array.from(outPositions);
  conversion.place?.(positions);
  const materials = materialDefs.map(({ name, diffuse }) => {
    const albedo = conversion.colourFor?.(name) ?? diffuse;
    if (
      albedo === undefined ||
      albedo.some((value) => !Number.isFinite(value))
    ) {
      throw new Error(`Missing or invalid diffuse colour for ${name}`);
    }
    const [r, g, b] = albedo;
    return { albedo: vec3(r, g, b), emission: vec3(0, 0, 0) };
  });
  const sceneMesh = makeSceneMesh({
    positions,
    materialIds: Uint32Array.from(outMaterial),
    materials,
  });
  console.info(
    `${String(outMaterial.length)} triangles, BVH ${String(sceneMesh.bvh.nodeCount)} nodes in ${(sceneMesh.buildMs ?? 0).toFixed(0)} ms`,
  );

  const bytes = new Uint8Array(encodeMesh(sceneMesh));
  await mkdir(dirname(resolve(outPath)), { recursive: true });
  await writeFile(outPath, bytes);
  console.info(
    JSON.stringify(
      {
        bytes: bytes.length,
        sha256: createHash("sha256").update(bytes).digest("hex"),
        triangles: outMaterial.length,
      },
      null,
      2,
    ),
  );
};
