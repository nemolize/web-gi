import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { createInterface } from "node:readline";

import { MeshoptSimplifier } from "meshoptimizer";

import { vec3 } from "@/gi/math";
import { makeSceneMesh } from "@/gi/mesh";
import { encodeMesh } from "@/gi/mesh-file";

const USAGE = `Convert the Amazon Lumberyard Bistro exterior (OBJ + MTL) into the mesh file the renderer loads.

  node scripts/run-ts.mjs scripts/convert-bistro.ts <exterior.obj> <exterior.mtl> <out.wgmb> [targetTriangles=250000]

Prints the manifest fields (bytes, sha256) to record next to the published URL.
Bistro: Amazon Lumberyard, via NVIDIA ORCA, CC BY 4.0. This conversion decimates
the geometry, drops textures and gives each material an approximate colour.`;

const MODEL_SPAN = 2;
const GROUND_Y = 0;

type Rgb = readonly [number, number, number];

/**
 * The OBJ's textures are not part of this conversion, so a material's colour is
 * a rough pick from its name; first matching keyword wins.
 */
const PALETTE: readonly (readonly [RegExp, Rgb])[] = [
  [/glass|window|mirror/i, [0.55, 0.62, 0.65]],
  [/leaf|leaves|foliage|buxus|plant|grass|tree|vine|bush/i, [0.18, 0.32, 0.1]],
  [
    /cobble|pavement|street|asphalt|road|stone|concrete|curb/i,
    [0.38, 0.36, 0.33],
  ],
  [/brick/i, [0.5, 0.26, 0.2]],
  [
    /wood|door|panel|chair|table|shutter|barrel|crate|board/i,
    [0.42, 0.28, 0.16],
  ],
  [
    /metal|iron|steel|lamp|pipe|rail|chrome|aluminium|copper/i,
    [0.35, 0.35, 0.37],
  ],
  [/roof|tile|slate|zinc/i, [0.33, 0.3, 0.3]],
  [/plaster|wall|paint|stucco|facade|trim/i, [0.68, 0.62, 0.52]],
  [/cloth|awning|flag|fabric|umbrella|canvas/i, [0.6, 0.18, 0.15]],
];
const FALLBACK_COLOUR: Rgb = [0.5, 0.48, 0.45];

const colourFor = (name: string): Rgb =>
  PALETTE.find(([pattern]) => pattern.test(name))?.[1] ?? FALLBACK_COLOUR;

const readMaterialNames = async (path: string): Promise<string[]> =>
  (await readFile(path, "utf8"))
    .split(/\r?\n/)
    .map((line) => /^\s*newmtl\s+(.+?)\s*$/.exec(line)?.[1])
    .filter((name): name is string => name !== undefined);

type Group = { readonly positions: number[]; readonly indices: number[] };

const readObj = async (
  path: string,
  materialNames: readonly string[],
): Promise<{ groups: Group[]; vertexCount: number }> => {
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
  const total = vertices.length / 3;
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
  return { groups, vertexCount: total };
};

export const main = async (args: readonly string[]): Promise<void> => {
  const [objPath, mtlPath, outPath, target = "250000"] = args;
  if (objPath === undefined || mtlPath === undefined || outPath === undefined) {
    console.info(USAGE);
    return;
  }
  const targetTriangles = Number(target);
  await MeshoptSimplifier.ready;
  const names = await readMaterialNames(mtlPath);
  const { groups } = await readObj(objPath, names);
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
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i++) {
    const axis = i % 3;
    lo[axis] = Math.min(lo[axis] ?? 0, positions[i] ?? 0);
    hi[axis] = Math.max(hi[axis] ?? 0, positions[i] ?? 0);
  }
  const span = Math.max(
    (hi[0] ?? 0) - (lo[0] ?? 0),
    (hi[2] ?? 0) - (lo[2] ?? 0),
  );
  const scale = MODEL_SPAN / span;
  const centre = [
    ((lo[0] ?? 0) + (hi[0] ?? 0)) / 2,
    lo[1] ?? 0,
    ((lo[2] ?? 0) + (hi[2] ?? 0)) / 2,
  ];
  for (let i = 0; i < positions.length; i++) {
    const axis = i % 3;
    const placed = ((positions[i] ?? 0) - (centre[axis] ?? 0)) * scale;
    positions[i] = placed + (axis === 1 ? GROUND_Y : 0.5);
  }

  const materials = names.map((name) => {
    const [r, g, b] = colourFor(name);
    return { albedo: vec3(r, g, b), emission: vec3(0, 0, 0) };
  });
  const started = performance.now();
  const sceneMesh = makeSceneMesh({
    positions,
    materialIds: Uint32Array.from(outMaterial),
    materials,
  });
  console.info(
    `${String(outMaterial.length)} triangles, BVH ${String(sceneMesh.bvh.nodeCount)} nodes in ${(performance.now() - started).toFixed(0)} ms`,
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
