import { readFile } from "node:fs/promises";

import { vec3 } from "@/gi/math";
import { makeSceneMesh } from "@/gi/mesh";

import {
  assertCityMeshFitsDevice,
  assertCityTriangleBudget,
  MAX_CITY_BYTES,
} from "./city-mesh-budget";
import { writeMeshFile } from "./convert-obj";
import { MeshoptSimplifier } from "./obj-simplify";
import { placePoint } from "./plateau-city";

const SIDE = 1001;
const METRES_PER_SIDE = SIDE - 1;
const PLACEMENT = {
  originX: METRES_PER_SIDE / 2,
  originY: -METRES_PER_SIDE / 2,
  unitsPerMetre: 2 / METRES_PER_SIDE,
  groundY: 0.2,
  centreXZ: 0.5,
};

const TARGET_TRIANGLES = 300_000;
const SIMPLIFICATION_METRES = 1;
const MATERIALS = [
  { albedo: vec3(0.53, 0.48, 0.4), emission: vec3(0, 0, 0) },
  { albedo: vec3(0.16, 0.25, 0.28), emission: vec3(0, 0, 0) },
];

const readPositions = async (path: string): Promise<Float32Array> => {
  const bytes = await readFile(path);
  if (bytes.length !== SIDE * SIDE * Float32Array.BYTES_PER_ELEMENT) {
    throw new Error("Expected a 1001 × 1001 Float32 elevation grid");
  }

  const positions = new Float32Array(SIDE * SIDE * 3);
  for (let i = 0; i < SIDE * SIDE; i++) {
    const elevation = bytes.readFloatLE(i * Float32Array.BYTES_PER_ELEMENT);
    if (!Number.isFinite(elevation)) {
      throw new Error(`Non-finite elevation at sample ${String(i)}`);
    }
    positions.set(
      placePoint(PLACEMENT, i % SIDE, -Math.floor(i / SIDE), elevation),
      i * 3,
    );
  }
  return positions;
};

const makeGridIndices = (): Uint32Array => {
  const indices = new Uint32Array(METRES_PER_SIDE ** 2 * 6);
  let offset = 0;
  for (let row = 0; row < METRES_PER_SIDE; row++) {
    for (let column = 0; column < METRES_PER_SIDE; column++) {
      const nw = row * SIDE + column;
      const sw = nw + SIDE;
      indices.set([nw, sw, nw + 1, nw + 1, sw, sw + 1], offset);
      offset += 6;
    }
  }
  return indices;
};

// The north has flat survey levels. Near Lambeth Bridge the river height varies.
const isRiverVertex = (index: number, y: number): boolean => {
  const metres = (y - PLACEMENT.groundY) / PLACEMENT.unitsPerMetre;
  const east = index % SIDE;
  const south = Math.floor(index / SIDE);
  return (
    Math.abs(metres - 3.11) < 0.005 ||
    Math.abs(metres - 3.25) < 0.005 ||
    (south >= 525 &&
      east >= 435 &&
      east <= 735 &&
      metres >= 3.2 &&
      metres <= 3.85)
  );
};

export const main = async (args: readonly string[]): Promise<void> => {
  const [gridPath, outPath] = args;
  if (gridPath === undefined || outPath === undefined || args.length !== 2) {
    throw new Error(
      "Usage: node scripts/run-ts.mjs scripts/convert-london.ts <elevations.f32> <london.wgmb>",
    );
  }

  const positions = await readPositions(gridPath);
  const indices = makeGridIndices();
  await MeshoptSimplifier.ready;
  const [simplified, error] = MeshoptSimplifier.simplify(
    indices,
    positions,
    3,
    TARGET_TRIANGLES * 3,
    SIMPLIFICATION_METRES * PLACEMENT.unitsPerMetre,
    ["LockBorder", "ErrorAbsolute"],
  );
  const triangles = simplified.length / 3;
  assertCityTriangleBudget("London", triangles);
  console.info(
    `Simplified ${String(indices.length / 3)} triangles to ${String(triangles)} (meshoptimizer error ${(error / PLACEMENT.unitsPerMetre).toFixed(2)} m)`,
  );

  const faces = new Float32Array(simplified.length * 3);
  const materialIds = new Uint32Array(triangles);
  for (let t = 0; t < simplified.length; t += 3) {
    let river = true;
    for (let corner = 0; corner < 3; corner++) {
      const index = simplified[t + corner] ?? NaN;
      const source = index * 3;
      const y = positions[source + 1];
      if (y === undefined) throw new Error("Invalid simplified vertex index");
      faces.set(positions.subarray(source, source + 3), (t + corner) * 3);
      river &&= isRiverVertex(index, y);
    }
    materialIds[t / 3] = Number(river);
  }
  const mesh = makeSceneMesh({
    positions: faces,
    materialIds,
    materials: MATERIALS,
  });
  assertCityMeshFitsDevice(mesh);
  await writeMeshFile(mesh, outPath, MAX_CITY_BYTES);
};
