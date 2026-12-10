import type { PlateauCity } from "./plateau-scene";
import { convertPlateauCity } from "./plateau-scene";

const SHINJUKU: PlateauCity = {
  name: "Shinjuku",
  script: "scripts/convert-shinjuku.ts",
  archive: "13100_tokyo23-ku_2020_obj_3_op.zip",
  centre: { x: -12475, y: -34273 },
  tiles: ["53394525", "53394526", "53394535", "53394536"],
  bridgeTiles: ["53394525", "53394526", "53394535"],
  // West Exit rotary rim, traced from the DEM contour around the spiral ramps.
  roadOpening: [
    [-12217, -34280],
    [-12187, -34279],
    [-12173, -34274],
    [-12166, -34269],
    [-12158, -34253],
    [-12157, -34245],
    [-12158, -34234],
    [-12161, -34229],
    [-12173, -34215],
    [-12183, -34214],
    [-12211, -34215],
    [-12219, -34219],
    [-12223, -34223],
    [-12224, -34245],
    [-12221, -34271],
  ],
  secondMesh: "533945",
};

export const main = (args: readonly string[]): Promise<void> =>
  convertPlateauCity(SHINJUKU, args);
