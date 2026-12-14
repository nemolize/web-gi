import type { Point } from "./nyc-geojson";
import type { Layer } from "./plateau-mesh";
import {
  alongStreet,
  CROSS_STREET_SHARES,
  QUAY,
  STREET_METRES,
} from "./sf-geography";
import { boatLayers } from "./sf-harbour";
import type { HouseKind } from "./sf-houses";
import { houseLayers, houseWidth } from "./sf-houses";
import { alcatraz, coitTower, ferryBuilding, palm } from "./sf-landmarks";
import type { Materials } from "./sf-paint";
import { pyramidLayers } from "./sf-pyramid";
import type { Height } from "./sf-solids";
import { around, box, rounded } from "./sf-solids";

const SETBACK = 45;

type Plot = HouseKind | "tree";
type Row = readonly (readonly [Plot, keyof Materials] | "gap")[];

// Read from the hilltop down.
const LEFT: Row = [
  ["gabled", "cream"],
  ["tall", "pink"],
  ["low", "coral"],
  ["row", "white"],
  ["tree", "green"],
  "gap",
  ["tall", "sage"],
  ["gabled", "teal"],
  ["low", "cream"],
  ["turret", "coral"],
  "gap",
  ["gabled", "blue"],
  ["gabled", "blue"],
  ["gabled", "blue"],
  ["tree", "pine"],
  "gap",
  ["row", "white"],
  ["tall", "cream"],
  ["gabled", "pink"],
  ["low", "lavender"],
  "gap",
  ["turret", "lavender"],
  ["tall", "white"],
  ["row", "coral"],
  ["gabled", "cream"],
  ["tall", "blue"],
];
const RIGHT: Row = [
  ["low", "cream"],
  ["tall", "white"],
  ["row", "lavender"],
  "gap",
  ["gabled", "cream"],
  ["turret", "sage"],
  ["low", "white"],
  ["tree", "green"],
  "gap",
  ["row", "pink"],
  ["tall", "teal"],
  ["gabled", "white"],
  ["low", "blue"],
  "gap",
  ["tree", "green"],
  ["gabled", "coral"],
  ["row", "cream"],
  ["tall", "lavender"],
  ["tree", "pine"],
  "gap",
  ["low", "pink"],
  ["turret", "cream"],
  ["gabled", "blue"],
  ["row", "peach"],
];

const streetRow = (
  row: Row,
  side: 1 | -1,
  height: Height,
  materials: Materials,
): Layer[] => {
  const layers: Layer[] = [];
  let along = side > 0 ? 40 : 22;
  for (const [count, plot] of row.entries()) {
    if (plot === "gap") {
      along += 14;
      continue;
    }
    const [kind, colour] = plot;
    const width = kind === "tree" ? 20 : houseWidth(kind);
    const crossing = CROSS_STREET_SHARES.map(
      (share) => share * STREET_METRES,
    ).find((at) => Math.abs(along + width / 2 - at) < 26);
    if (crossing !== undefined) along = crossing + 26;
    if (along + width > STREET_METRES - 40) break;
    const { at, heading } = alongStreet(along + width / 2);
    const setback = SETBACK + ([0, 6, 2, 8, 1][count % 5] ?? 0);
    const centre: Point = [
      at[0] - heading[1] * side * setback,
      at[1] + heading[0] * side * setback,
    ];
    if (kind === "tree") {
      layers.push(...treeAt(centre, height, materials[colour]));
    } else {
      layers.push(
        ...houseLayers(
          kind,
          centre,
          [heading[1] * side, -heading[0] * side],
          height,
          {
            wall: materials[colour],
            roof:
              [
                materials.slate,
                materials.roof,
                materials.brown,
                materials.cream,
              ][(count * 3 + (side > 0 ? 1 : 0)) % 4] ?? materials.roof,
            trim: materials.white,
            window: materials.window,
            door:
              [materials.brown, materials.slate, materials.roof][count % 3] ??
              materials.brown,
            stone: materials.rock,
          },
        ),
      );
    }
    along += width + ([3, 6, 4][count % 3] ?? 4);
  }
  return layers;
};

const treeAt = (at: Point, height: Height, material: number): Layer[] => {
  const base = height(at);
  return [
    ...box([...at, base - 2], [4, 4, 16], material),
    ...rounded(
      pyramidLayers(around(at, 13, 7), base + 10, base + 46, material),
    ),
  ];
};

export const districtLayers = (
  height: Height,
  materials: Materials,
): Layer[] => {
  const [coitX, coitY] = QUAY.coitTower;
  const footing = Math.min(
    ...around(QUAY.coitTower, 52, 8).map(height),
    height(QUAY.coitTower),
  );
  return [
    ...streetRow(LEFT, 1, height, materials),
    ...streetRow(RIGHT, -1, height, materials),
    ...coitTower(coitX, coitY, footing, materials),
    ...ferryBuilding(...QUAY.ferryBuilding, materials),
    ...alcatraz(...QUAY.alcatraz, materials),
    ...boatLayers([330, 800], [1, 0.2], 46, {
      hull: materials.white,
      cabin: materials.white,
      mast: materials.white,
    }),
    ...boatLayers([430, 750], [1, 0.3], 40, {
      hull: materials.red,
      cabin: materials.white,
      mast: materials.white,
    }),
    ...boatLayers([1120, 150], [0.4, 1], 70, {
      hull: materials.white,
      cabin: materials.white,
      mast: materials.red,
    }),
    ...boatLayers([200, 1180], [1, 0.1], 60, {
      hull: materials.white,
      cabin: materials.cream,
    }),
    ...QUAY.palms.flatMap(([x, y]) => palm(x, y, height([x, y]), materials)),
    ...box([coitX, coitY, footing], [74, 74, 14], materials.rock),
  ];
};
