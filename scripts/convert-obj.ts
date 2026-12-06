import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { createInterface } from "node:readline";

import { vec3 } from "@/gi/math";
import type { SceneMesh } from "@/gi/mesh";
import { makeSceneMesh } from "@/gi/mesh";
import { buildAtlas } from "@/gi/mesh-atlas";
import { encodeMesh } from "@/gi/mesh-file";

import type { Group } from "./obj-simplify";
import { MeshoptSimplifier, reduceGroups } from "./obj-simplify";
import type { MaterialDef, Triplet } from "./obj-textures";
import { loadAtlasSources, materialAlbedo } from "./obj-textures";

export type { Triplet };

export const parseMapPath = (
  line: string,
  keyword: string,
): string | undefined => {
  const match = new RegExp(`^\\s*${keyword}\\s+(.+?)\\s*$`).exec(line);
  const value = match?.[1];
  if (value === undefined) return undefined;
  if (value.startsWith("-")) {
    throw new Error(`Unsupported ${keyword} option: ${line.trim()}`);
  }
  return value.replaceAll("\\", "/");
};

export const readMaterials = async (
  path: string,
  textured: boolean,
): Promise<MaterialDef[]> => {
  const materials: MaterialDef[] = [];
  for (const line of (await readFile(path, "utf8")).split(/\r?\n/)) {
    const name = /^\s*newmtl\s+(.+?)\s*$/.exec(line)?.[1];
    if (name !== undefined) {
      materials.push({ name });
      continue;
    }
    const material = materials.at(-1);
    if (material === undefined) continue;
    if (textured) {
      const colourMap = parseMapPath(line, "map_Kd");
      if (colourMap !== undefined) material.colourMap = colourMap;
      const maskMap = parseMapPath(line, "map_d");
      if (maskMap !== undefined) material.maskMap = maskMap;
    }
    const match = /^\s*Kd\s+(\S+)\s+(\S+)\s+(\S+)\s*$/.exec(line);
    if (match !== null) {
      material.diffuse = [Number(match[1]), Number(match[2]), Number(match[3])];
    }
  }
  return materials;
};

const cornerIndex = (text: string | undefined, count: number): number => {
  const value = Number(text);
  if (!Number.isInteger(value) || value < 1 || value > count) {
    throw new Error(`OBJ index out of range: ${String(text)}`);
  }
  return value - 1;
};

export const readObj = async (
  path: string,
  materialNames: readonly string[],
  textured: boolean,
): Promise<Group[]> => {
  const vertices: number[] = [];
  const texcoords: number[] = [];
  const groups = materialNames.map((): Group => ({
    positions: [],
    uvs: [],
    indices: [],
  }));
  const keys = materialNames.map(() => new Map<string, number>());
  let current = 0;
  const lines = createInterface({
    input: createReadStream(path),
    crlfDelay: Infinity,
  });
  for await (const line of lines) {
    if (line.startsWith("v ")) {
      const [, x, y, z] = line.split(/\s+/);
      vertices.push(Number(x), Number(y), Number(z));
    } else if (line.startsWith("vt ")) {
      const [, u, v] = line.split(/\s+/);
      texcoords.push(Number(u), Number(v));
    } else if (line.startsWith("usemtl ")) {
      const index = materialNames.indexOf(line.slice(7).trim());
      if (index < 0) throw new Error(`Unknown material in OBJ: ${line}`);
      current = index;
    } else if (line.startsWith("f ")) {
      const group = groups[current];
      const remap = keys[current];
      if (group === undefined || remap === undefined) {
        throw new Error("A face precedes any usemtl");
      }
      const corners = line
        .slice(2)
        .trim()
        .split(/\s+/)
        .map((corner) => {
          const [vertex, texcoord] = corner.split("/");
          const position = cornerIndex(vertex, vertices.length / 3);
          const uv =
            textured && texcoord !== undefined && texcoord !== ""
              ? cornerIndex(texcoord, texcoords.length / 2)
              : -1;
          const key = textured ? `${String(position)}/${String(uv)}` : position;
          let local = remap.get(String(key));
          if (local === undefined) {
            local = remap.size;
            remap.set(String(key), local);
            group.positions.push(
              vertices[position * 3] ?? 0,
              vertices[position * 3 + 1] ?? 0,
              vertices[position * 3 + 2] ?? 0,
            );
            group.uvs.push(
              uv < 0 ? 0 : (texcoords[uv * 2] ?? 0),
              uv < 0 ? 0 : (texcoords[uv * 2 + 1] ?? 0),
            );
          }
          return local;
        });
      for (let k = 1; k + 1 < corners.length; k++) {
        group.indices.push(
          corners[0] ?? 0,
          corners[k] ?? 0,
          corners[k + 1] ?? 0,
        );
      }
    }
  }
  return groups;
};

export const writeMeshFile = async (
  sceneMesh: SceneMesh,
  outPath: string,
  maxBytes = Infinity,
): Promise<void> => {
  const triangles = sceneMesh.mesh.materialIds.length;
  console.info(
    `${String(triangles)} triangles, BVH ${String(sceneMesh.bvh.nodeCount)} nodes in ${(sceneMesh.buildMs ?? 0).toFixed(0)} ms`,
  );
  const bytes = new Uint8Array(encodeMesh(sceneMesh));
  if (bytes.length > maxBytes) {
    throw new Error(
      `The mesh file is ${String(bytes.length)} bytes, over the ${String(maxBytes)} budget`,
    );
  }
  await mkdir(dirname(resolve(outPath)), { recursive: true });
  await writeFile(outPath, bytes);
  console.info(
    JSON.stringify(
      {
        bytes: bytes.length,
        sha256: createHash("sha256").update(bytes).digest("hex"),
        triangles,
      },
      null,
      2,
    ),
  );
};

type ObjConversion = {
  readonly usage: string;
  readonly targetTriangles: number;
  readonly place?: (positions: Float32Array) => void;
  readonly colourFor?: (name: string) => Triplet;
  readonly textures?: boolean;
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
  const textured = conversion.textures === true;
  const targetTriangles =
    target === undefined ? conversion.targetTriangles : Number(target);
  await MeshoptSimplifier.ready;
  const materialDefs = await readMaterials(mtlPath, textured);
  const names = materialDefs.map(({ name }) => name);
  const groups = await readObj(objPath, names, textured);
  const inputTriangles = groups.reduce((n, g) => n + g.indices.length / 3, 0);
  console.info(
    `read ${String(inputTriangles)} triangles, ${String(names.length)} materials`,
  );

  const {
    positions: outPositions,
    uvs: outUvs,
    materialIds: outMaterial,
  } = reduceGroups(
    groups,
    materialDefs.map((def) => def.maskMap !== undefined),
    textured,
    targetTriangles,
  );

  const positions = Float32Array.from(outPositions);
  conversion.place?.(positions);
  const sources = textured
    ? await loadAtlasSources(materialDefs, mtlPath)
    : materialDefs.map(() => undefined);
  const built = sources.some((source) => source !== undefined)
    ? buildAtlas(sources)
    : undefined;
  if (built !== undefined) {
    console.info(
      `atlas ${String(built.atlasSide)} x ${String(built.atlasSide)}, ${String(built.tiles.filter((tile) => tile !== undefined).length)} tiles`,
    );
  }
  const materials = materialDefs.map((def, index) => {
    const [r, g, b] = materialAlbedo(
      def,
      sources[index] !== undefined,
      conversion.colourFor,
    );
    return { albedo: vec3(r, g, b), emission: vec3(0, 0, 0) };
  });
  const sceneMesh = makeSceneMesh({
    positions,
    materialIds: Uint32Array.from(outMaterial),
    materials,
    ...(built
      ? {
          texture: {
            uvs: Float32Array.from(outUvs),
            atlasSide: built.atlasSide,
            atlas: built.atlas,
            tiles: built.tiles,
          },
        }
      : {}),
  });
  await writeMeshFile(sceneMesh, outPath);
};
