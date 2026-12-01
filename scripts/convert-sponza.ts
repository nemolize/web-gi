import { convertObj } from "./convert-obj";

const USAGE = `Convert the McGuire archive's Crytek Sponza OBJ and MTL to WGMB.

  node scripts/run-ts.mjs scripts/convert-sponza.ts <sponza.obj> <sponza.mtl> <out.wgmb> [targetTriangles=262267]

Prints the manifest fields (bytes, sha256) to record next to the published URL.`;

const placeSponza = (positions: Float32Array): void => {
  // Place the default camera inside the atrium and aim it along the colonnades.
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i] ?? 0;
    const y = positions[i + 1] ?? 0;
    const z = positions[i + 2] ?? 0;
    positions[i] = 0.5 - (z + 36) / 1100;
    positions[i + 1] = 0.5 + (y - 180) / 1100;
    positions[i + 2] = 0.5 + (x + 600) / 1100;
  }
};

export const main = (args: readonly string[]): Promise<void> =>
  convertObj(args, {
    usage: USAGE,
    targetTriangles: 262267,
    place: placeSponza,
    colourFor: (name) => {
      if (name === "leaf") return [0.16, 0.28, 0.09];
      if (name.startsWith("fabric_")) return [0.48, 0.12, 0.1];
      if (name === "roof") return [0.3, 0.19, 0.14];
      return [0.58, 0.48, 0.36];
    },
  });
