import { convertObj } from "./convert-obj";

const USAGE = `Convert the OBJ and MTL produced by prepare-white-room.py to WGMB.

  node scripts/run-ts.mjs scripts/convert-white-room.ts <white-room.obj> <white-room.mtl> <out.wgmb> [targetTriangles=300000]

Prints the manifest fields (bytes, sha256) to record next to the published URL.`;

export const main = (args: readonly string[]): Promise<void> =>
  convertObj(args, { usage: USAGE, targetTriangles: 300000 });
