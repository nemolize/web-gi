import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { createInterface } from "node:readline";

import { MeshoptSimplifier } from "meshoptimizer";
import { PNG } from "pngjs";

import { vec3 } from "@/gi/math";
import { makeSceneMesh } from "@/gi/mesh";
import type { AtlasSource, SourceImage } from "@/gi/mesh-atlas";
import { buildAtlas } from "@/gi/mesh-atlas";
import { encodeMesh } from "@/gi/mesh-file";

export type Triplet = readonly [number, number, number];

type MaterialDef = {
  name: string;
  diffuse?: Triplet;
  colourMap?: string;
  maskMap?: string;
};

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
  withMaps: boolean,
): Promise<MaterialDef[]> => {
  const materials: MaterialDef[] = [];
  for (const line of (await readFile(path, "utf8")).split(/\r?\n/)) {
    const name = /^\s*newmtl\s+(.+?)\s*$/.exec(line)?.[1];
    if (name !== undefined) {
      materials.push({ name });
      continue;
    }
    const current = materials.at(-1);
    if (current !== undefined && withMaps) {
      const colourMap = parseMapPath(line, "map_Kd");
      if (colourMap !== undefined) current.colourMap = colourMap;
      const maskMap = parseMapPath(line, "map_d");
      if (maskMap !== undefined) current.maskMap = maskMap;
    }
    const match = /^\s*Kd\s+(\S+)\s+(\S+)\s+(\S+)\s*$/.exec(line);
    const material = materials.at(-1);
    if (match !== null && material !== undefined) {
      material.diffuse = [Number(match[1]), Number(match[2]), Number(match[3])];
    }
  }
  return materials;
};

type Group = {
  readonly positions: number[];
  readonly uvs: number[];
  readonly indices: number[];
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
  withUvs: boolean,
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
            withUvs && texcoord !== undefined && texcoord !== ""
              ? cornerIndex(texcoord, texcoords.length / 2)
              : -1;
          const key = withUvs ? `${String(position)}/${String(uv)}` : position;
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

export const readPng = async (
  path: string,
  asMask: boolean,
): Promise<SourceImage> => {
  const png = PNG.sync.read(await readFile(path));
  const rgba = new Uint8Array(png.data);
  if (asMask) {
    for (let i = 0; i < png.width * png.height; i++) {
      rgba[i * 4 + 3] = png.alpha ? (rgba[i * 4 + 3] ?? 0) : (rgba[i * 4] ?? 0);
    }
  }
  return { width: png.width, height: png.height, rgba };
};

const WHITE_PIXEL: SourceImage = {
  width: 1,
  height: 1,
  rgba: Uint8Array.of(255, 255, 255, 255),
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

  const simplify = (ratio: number) => {
    const outPositions: number[] = [];
    const outUvs: number[] = [];
    const outMaterial: number[] = [];
    groups.forEach((group, materialIndex) => {
      if (group.indices.length === 0) return;
      const positions = Float32Array.from(group.positions);
      const uvs = Float32Array.from(group.uvs);
      let indices = Uint32Array.from(group.indices);
      if (ratio < 1) {
        const wanted = Math.max(
          3,
          Math.floor((indices.length * ratio) / 3) * 3,
        );
        indices = Uint32Array.from(
          textured
            ? MeshoptSimplifier.simplifyWithAttributes(
                indices,
                positions,
                3,
                uvs,
                2,
                [1, 1],
                null,
                wanted,
                0.1,
                [],
              )[0]
            : MeshoptSimplifier.simplify(
                indices,
                positions,
                3,
                wanted,
                0.02,
                [],
              )[0],
        );
      }
      for (const index of indices) {
        outPositions.push(
          positions[index * 3] ?? 0,
          positions[index * 3 + 1] ?? 0,
          positions[index * 3 + 2] ?? 0,
        );
        outUvs.push(uvs[index * 2] ?? 0, uvs[index * 2 + 1] ?? 0);
      }
      for (let t = 0; t < indices.length / 3; t++)
        outMaterial.push(materialIndex);
    });
    return { outPositions, outUvs, outMaterial };
  };

  let ratio = Math.min(1, targetTriangles / inputTriangles);
  let kept = simplify(ratio);
  for (let pass = 0; textured && pass < 8 && ratio < 1; pass++) {
    const count = kept.outMaterial.length;
    if (count <= targetTriangles * 1.05) break;
    ratio *= targetTriangles / count;
    kept = simplify(ratio);
  }
  const { outPositions, outUvs, outMaterial } = kept;

  const positions = Float32Array.from(outPositions);
  conversion.place?.(positions);
  const sources: (AtlasSource | undefined)[] = [];
  for (const def of materialDefs) {
    if (
      !textured ||
      (def.colourMap === undefined && def.maskMap === undefined)
    ) {
      sources.push(undefined);
      continue;
    }
    const root = dirname(resolve(mtlPath));
    const colour =
      def.colourMap === undefined
        ? WHITE_PIXEL
        : await readPng(resolve(root, def.colourMap), false);
    const mask =
      def.maskMap === undefined
        ? undefined
        : await readPng(resolve(root, def.maskMap), true);
    sources.push({ colour, ...(mask ? { mask } : {}) });
  }
  const built = sources.some((source) => source !== undefined)
    ? buildAtlas(sources)
    : undefined;
  if (built !== undefined) {
    console.info(
      `atlas ${String(built.atlasSize)} x ${String(built.atlasSize)}, ${String(built.tiles.filter((tile) => tile !== undefined).length)} tiles`,
    );
  }
  const materials = materialDefs.map(({ name, diffuse }, index) => {
    const albedo =
      sources[index] === undefined
        ? (conversion.colourFor?.(name) ?? diffuse)
        : (diffuse ?? [1, 1, 1]);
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
    ...(built
      ? {
          texture: {
            uvs: Float32Array.from(outUvs),
            atlasSize: built.atlasSize,
            atlas: built.atlas,
            tiles: built.tiles,
          },
        }
      : {}),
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
