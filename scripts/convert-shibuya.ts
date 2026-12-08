import type { PlateauCity } from "./plateau-scene";
import { convertPlateauCity } from "./plateau-scene";

const SHIBUYA: PlateauCity = {
  name: "Shibuya",
  script: "scripts/convert-shibuya.ts",
  archive: "13100_tokyo23-ku_2020_obj_3_op.zip",
  centre: { x: -12027, y: -37769 },
  tiles: ["53393585", "53393586", "53393595", "53393596"],
  secondMesh: "533935",
  detailHalfWidth: 450,
};

export const main = (args: readonly string[]): Promise<void> =>
  convertPlateauCity(SHIBUYA, args);
