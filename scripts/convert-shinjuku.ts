import type { SoupTriangle } from "./plateau-city";
import type { PlateauCity } from "./plateau-scene";
import { convertPlateauCity } from "./plateau-scene";

// The West Exit ventilation shafts in EPSG:6677 metres.
const WEST_EXIT_SHAFTS = [
  { x: -12210.5, y: -34157.5, innerRadius: 5, outerRadius: 6.2 },
  { x: -12173.1, y: -34160.27, innerRadius: 0, outerRadius: 4.2 },
  { x: -12210.1, y: -34312.9, innerRadius: 0, outerRadius: 5.7 },
  { x: -12196.3, y: -34317.4, innerRadius: 0, outerRadius: 4.65 },
] as const;

const isVentilationShaftWall = ({ corners, up }: SoupTriangle): boolean =>
  Math.abs(up) <= 0.1 &&
  WEST_EXIT_SHAFTS.some(({ x, y, innerRadius, outerRadius }) =>
    [0, 3, 6].every((i) => {
      const radius = Math.hypot(
        (corners[i] ?? 0) - x,
        (corners[i + 1] ?? 0) - y,
      );
      return radius >= innerRadius && radius <= outerRadius;
    }),
  );

const SHINJUKU: PlateauCity = {
  name: "Shinjuku",
  script: "scripts/convert-shinjuku.ts",
  archive: "13100_tokyo23-ku_2020_obj_3_op.zip",
  centre: { x: -11975, y: -34273 },
  extentHalfWidth: 1000,
  tiles: [
    "53394515",
    "53394516",
    "53394517",
    "53394525",
    "53394526",
    "53394527",
    "53394535",
    "53394536",
    "53394537",
    "53394545",
    "53394546",
    "53394547",
  ],
  lod2Tiles: [
    "53394515",
    "53394516",
    "53394517",
    "53394525",
    "53394526",
    "53394535",
    "53394536",
  ],
  bridgeTiles: ["53394516", "53394517", "53394525", "53394526", "53394535"],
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
  wallSmoothing: { includes: isVentilationShaftWall, angleDegrees: 45 },
  secondMesh: "533945",
};

export const main = (args: readonly string[]): Promise<void> =>
  convertPlateauCity(SHINJUKU, args);
