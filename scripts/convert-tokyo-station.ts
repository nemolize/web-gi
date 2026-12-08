import type { PlateauCity } from "./plateau-scene";
import { convertPlateauCity } from "./plateau-scene";

// Marunouchi building centre in EPSG:6677 (east, north) metres.
const TOKYO_STATION: PlateauCity = {
  name: "Tokyo Station",
  script: "scripts/convert-tokyo-station.ts",
  archive: "13100_tokyo23-ku_2020_obj_3_op.zip",
  centre: { x: -6091, y: -35369 },
  tiles: ["53394610", "53394611", "53394620", "53394621"],
  secondMesh: "533946",
  landmark: {
    halfX: 70,
    halfY: 175,
    wall: [0.55, 0.24, 0.18],
    roof: [0.27, 0.3, 0.32],
  },
};

export const main = (args: readonly string[]): Promise<void> =>
  convertPlateauCity(TOKYO_STATION, args);
