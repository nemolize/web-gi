import type { PlateauCity } from "./plateau-scene";
import { convertPlateauCity } from "./plateau-scene";

const SHINJUKU: PlateauCity = {
  name: "Shinjuku",
  script: "scripts/convert-shinjuku.ts",
  archive: "13100_tokyo23-ku_2020_obj_3_op.zip",
  centre: { x: -12475, y: -34273 },
  tiles: ["53394525", "53394526", "53394535", "53394536"],
  bridgeTiles: ["53394525", "53394526", "53394535"],
  secondMesh: "533945",
};

export const main = (args: readonly string[]): Promise<void> =>
  convertPlateauCity(SHINJUKU, args);
