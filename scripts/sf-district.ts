import { vec3 } from "@/gi/math";

import type { Point } from "./nyc-geojson";
import type { Layer } from "./plateau-mesh";
import { HILL_STREET, QUAY } from "./sf-geography";
import type { Paint } from "./sf-landmarks";
import { alcatraz, coitTower, ferryBuilding, palm, pier } from "./sf-landmarks";
import { pyramidLayers } from "./sf-pyramid";
import type { Height } from "./sf-solids";
import { around, beam, box } from "./sf-solids";

const HOUSE_SPACING = 33;
const HOUSE_SETBACK = 56;

const house = (
  [x, y]: Point,
  [dx, dy]: Point,
  height: Height,
  materials: { readonly wall: number; readonly roof: number },
): Layer[] => {
  const corner = (along: number, across: number): Point => [
    x + dx * along - dy * across,
    y + dy * along + dx * across,
  ];
  const under = [
    corner(-14, -13),
    corner(14, -13),
    corner(14, 13),
    corner(-14, 13),
    corner(0, 0),
  ].map(height);
  const [low, high] = [Math.min(...under), Math.max(...under)];
  const eaves = high + 34;
  const middle = (low - 2 + eaves) / 2;
  return [
    ...beam(
      vec3(...corner(-12, 0), middle),
      vec3(...corner(12, 0), middle),
      26,
      eaves - low + 2,
      materials.wall,
    ),
    ...pyramidLayers(
      [corner(-14, -15), corner(14, -15), corner(14, 15), corner(-14, 15)],
      eaves,
      eaves + 20,
      materials.roof,
    ),
  ];
};

const houses = (
  height: Height,
  walls: readonly number[],
  roof: number,
): Layer[] => {
  const layers: Layer[] = [];
  let count = 0;
  for (let segment = 0; segment < 3; segment++) {
    const [ax, ay] = HILL_STREET[segment] ?? [0, 0];
    const [bx, by] = HILL_STREET[segment + 1] ?? [ax, ay];
    const length = Math.hypot(bx - ax, by - ay);
    const [dx, dy] = [(bx - ax) / length, (by - ay) / length];
    for (let along = 16; along < length - 8; along += HOUSE_SPACING) {
      for (const side of [-HOUSE_SETBACK, HOUSE_SETBACK]) {
        const x = ax + dx * along - dy * side;
        const y = ay + dy * along + dx * side;
        const wall = walls[count++ % walls.length] ?? roof;
        layers.push(...house([x, y], [dx, dy], height, { wall, roof }));
      }
    }
  }
  return layers;
};

const sail = (
  [x, y]: Point,
  materials: { readonly white: number; readonly red: number },
): Layer[] => [
  ...beam(vec3(x - 22, y, 5), vec3(x + 22, y, 5), 14, 9, materials.white),
  ...pyramidLayers(
    [
      [x - 16, y - 3],
      [x + 14, y - 3],
      [x + 14, y + 3],
      [x - 16, y + 3],
    ],
    12,
    92,
    materials.white,
  ),
  ...pyramidLayers(
    [
      [x + 15, y - 2],
      [x + 34, y - 2],
      [x + 34, y + 2],
      [x + 15, y + 2],
    ],
    12,
    58,
    materials.red,
  ),
];

const boat = ([x, y]: Point, [dx, dy]: Point, paint: Paint): Layer[] => {
  const at = (along: number, z: number) =>
    vec3(x + dx * along, y + dy * along, z);
  return [
    ...beam(at(-40, 6), at(40, 6), 24, 12, paint.white),
    ...beam(at(-22, 17), at(18, 17), 18, 10, paint.white),
    ...beam(at(-8, 27), at(0, 27), 9, 10, paint.red),
  ];
};

export const districtLayers = (
  height: Height,
  materials: {
    readonly paint: Paint;
    readonly houses: readonly number[];
    readonly houseRoof: number;
  },
): Layer[] => {
  const { paint } = materials;
  const [coitX, coitY] = QUAY.coitTower;
  const footing = Math.min(
    ...around(QUAY.coitTower, 52, 8).map(height),
    height(QUAY.coitTower),
  );
  return [
    ...houses(height, materials.houses, materials.houseRoof),
    ...coitTower(coitX, coitY, footing, paint),
    ...ferryBuilding(...QUAY.ferryBuilding, paint),
    ...QUAY.piers.flatMap(([x, y]) => pier(x, y, paint)),
    ...alcatraz(...QUAY.alcatraz, paint),
    ...boat([1020, 560], [0.3, 0.95], paint),
    ...boat([560, 800], [-0.9, 0.44], paint),
    ...boat([200, 980], [1, 0.1], paint),
    ...sail([330, 800], paint),
    ...sail([420, 760], paint),
    ...sail([1100, 120], paint),
    ...sail([160, 1180], paint),
    ...QUAY.palms.flatMap(([x, y]) => palm(x, y, height([x, y]), paint)),
    ...box([coitX, coitY, footing], [74, 74, 14], paint.rock),
  ];
};
