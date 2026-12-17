import { vec3 } from "@/gi/math";
import { makeSceneMesh } from "@/gi/mesh";

import { assertCityMeshFitsDevice } from "./city-mesh-budget";
import { readMaterials, readObj, writeMeshFile } from "./convert-obj";
import { normalsByAngle } from "./mesh-normals";
import type { Group } from "./obj-simplify";
import { MeshoptSimplifier } from "./obj-simplify";
import { materialAlbedo } from "./obj-textures";
import { shapeChannel } from "./river-channel";

const TILE_CENTRE_CM = 50_000;
const UNITS_PER_CM = 2 / 100_000;
const TREE_MATERIALS = new Set(["M_TreeBark", "M_TreeLeaves"]);
// The simplified trees have coarse canopy facets and right-angle trunk sides.
const TREE_SMOOTHING_DEGREES = 90;
const WATER_MATERIAL = "M_Water";
const CHANNEL_SOURCE_MATERIALS = { bed: "M_Terrain", wall: "M_Bridges" };
const SIMPLIFICATION_CM = new Map([
  ["M_Buildings", 75],
  ["M_TreeBark", 50],
  ["M_TreeLeaves", 50],
]);

// The summit-connected mesh includes the podium and extends toward London Bridge station.
const shardLocks = (positions: Float32Array): Uint8Array =>
  Uint8Array.from({ length: positions.length / 3 }, (_, index) => {
    const x = positions[index * 3] ?? 0;
    const z = positions[index * 3 + 2] ?? 0;
    return x >= 85_000 && x <= 101_000 && z >= 81_000 && z <= 100_000 ? 1 : 0;
  });

const simplifyGroup = (group: Group, material: string) => {
  const positions = Float32Array.from(group.positions);
  const original = Uint32Array.from(group.indices);
  const tolerance = SIMPLIFICATION_CM.get(material);
  const [indices, error] =
    tolerance === undefined
      ? [original, 0]
      : MeshoptSimplifier.simplifyWithAttributes(
          original,
          positions,
          3,
          new Float32Array(),
          0,
          [],
          material === "M_Buildings" ? shardLocks(positions) : null,
          0,
          tolerance,
          ["LockBorder", "ErrorAbsolute"],
        );
  console.info(
    `${material}: ${String(original.length / 3)} -> ${String(indices.length / 3)} triangles (${error.toFixed(1)} cm estimated error)`,
  );
  return { positions, indices };
};

export const main = async (args: readonly string[]): Promise<void> => {
  const [objPath, mtlPath, outPath] = args;
  if (
    objPath === undefined ||
    mtlPath === undefined ||
    outPath === undefined ||
    args.length !== 3
  ) {
    throw new Error(
      "Usage: node scripts/run-ts.mjs scripts/convert-london.ts <TQ3280.obj> <TQ3280.mtl> <london.wgmb>",
    );
  }

  const materials = await readMaterials(mtlPath, false);
  const sourceMaterial = (name: string) => {
    const found = materials.find((material) => material.name === name);
    if (found === undefined) throw new Error(`Missing source material ${name}`);
    return found;
  };
  const channelFaces = ["bed", "wall"] as const;
  const channelMaterials = channelFaces.map((face) => ({
    albedo: vec3(
      ...materialAlbedo(
        sourceMaterial(CHANNEL_SOURCE_MATERIALS[face]),
        false,
        undefined,
      ),
    ),
    emission: vec3(0, 0, 0),
  }));
  const channelMaterialIds = {
    bed: materials.length + channelFaces.indexOf("bed"),
    wall: materials.length + channelFaces.indexOf("wall"),
  };
  const groups = await readObj(
    objPath,
    materials.map(({ name }) => name),
    false,
  );
  await MeshoptSimplifier.ready;
  const reduced = groups.map((group, index) =>
    simplifyGroup(group, materials[index]?.name ?? ""),
  );
  const triangles = reduced.reduce(
    (n, { indices }) => n + indices.length / 3,
    0,
  );

  const positions = new Float32Array(triangles * 9);
  const materialIds = new Uint32Array(triangles);
  const treeFaces: number[] = [];
  let corner = 0;
  for (const [material, group] of reduced.entries()) {
    const firstTriangle = corner / 3;
    for (const index of group.indices) {
      const x = group.positions[index * 3] ?? 0;
      const y = group.positions[index * 3 + 1] ?? 0;
      const z = group.positions[index * 3 + 2] ?? 0;
      positions[corner * 3] = (x - TILE_CENTRE_CM) * UNITS_PER_CM + 0.5;
      positions[corner * 3 + 1] = y * UNITS_PER_CM + 0.2;
      positions[corner * 3 + 2] = (z - TILE_CENTRE_CM) * UNITS_PER_CM + 0.5;
      corner++;
    }
    const endTriangle = corner / 3;
    if (materials[material]?.name === WATER_MATERIAL) {
      shapeChannel(positions, materialIds, [firstTriangle, endTriangle], {
        water: material,
        ...channelMaterialIds,
      });
    } else {
      materialIds.fill(material, firstTriangle, endTriangle);
    }
    if (TREE_MATERIALS.has(materials[material]?.name ?? "")) {
      for (let triangle = firstTriangle; triangle < endTriangle; triangle++) {
        treeFaces.push(triangle);
      }
    }
  }

  const mesh = makeSceneMesh({
    positions,
    normals: normalsByAngle(positions, treeFaces, TREE_SMOOTHING_DEGREES),
    materialIds,
    materials: [
      ...materials.map((material) => ({
        ...(material.name === WATER_MATERIAL
          ? { surface: "water" as const }
          : {}),
        albedo:
          material.name === WATER_MATERIAL
            ? vec3(0.08, 0.11, 0.095)
            : vec3(...materialAlbedo(material, false, undefined)),
        emission: vec3(0, 0, 0),
      })),
      ...channelMaterials,
    ],
  });
  assertCityMeshFitsDevice(mesh);
  await writeMeshFile(mesh, outPath);
};
