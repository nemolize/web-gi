import { vec3 } from "@/gi/math";

import type { Point } from "./nyc-geojson";
import type { Layer } from "./plateau-mesh";
import { bridgeLayers } from "./sf-bridge";
import { districtLayers } from "./sf-district";
import {
  BRIDGE_ENDS,
  BRIDGE_ROADS,
  city,
  HILL_STREET,
  QUAY,
  SHORE_METRES,
} from "./sf-geography";
import type { Paint } from "./sf-landmarks";
import { ridge, trees } from "./sf-nature";
import { cableCar, ribbon } from "./sf-roads";
import type { Height } from "./sf-solids";
import { quad } from "./sf-solids";

export type DressingMaterials = Paint &
  Record<
    | "water"
    | "bridge"
    | "road"
    | "rail"
    | "trim"
    | "pink"
    | "blue"
    | "cream"
    | "mint"
    | "pine"
    | "distant",
    number
  >;

// Street segment and the fraction of it where each car stands.
const CABLE_CARS = [
  [1, 0.4],
  [2, 0.7],
] as const;

const cars = (surface: Height, materials: DressingMaterials): Layer[] =>
  CABLE_CARS.flatMap(([segment, t]) => {
    const [ax, ay] = HILL_STREET[segment] ?? [0, 0];
    const [bx, by] = HILL_STREET[segment + 1] ?? [ax, ay];
    const length = Math.hypot(bx - ax, by - ay);
    const at: Point = [ax + (bx - ax) * t, ay + (by - ay) * t];
    return cableCar(at, [(bx - ax) / length, (by - ay) / length], surface, {
      body: materials.red,
      trim: materials.trim,
    });
  });

/** Everything that comes from no dataset, around the scene centre. */
export const dressingLayers = (
  surface: Height,
  materials: DressingMaterials,
): Layer[] => {
  const woods = [materials.pine, materials.green];
  return [
    ...quad(
      [
        vec3(-3000, -2500, 0),
        vec3(3200, -2500, 0),
        vec3(3200, 3600, 0),
        vec3(-3000, 3600, 0),
      ],
      materials.water,
    ),
    ...bridgeLayers(BRIDGE_ENDS, materials.bridge),
    ...BRIDGE_ROADS.flatMap((road) =>
      ribbon(road, surface, { width: 36, lift: 2 }, materials.road),
    ),
    ...ribbon(HILL_STREET, surface, { width: 56, lift: 2 }, materials.road),
    ...[-7, 7].flatMap((offset) =>
      ribbon(
        HILL_STREET,
        surface,
        { width: 4, lift: 3, offset },
        materials.rail,
      ),
    ),
    ...cars(surface, materials),
    ...districtLayers(surface, {
      paint: materials,
      houses: [materials.pink, materials.blue, materials.cream, materials.mint],
      houseRoof: materials.white,
    }),
    ...trees([-480, 1700], 330, 190, surface, woods),
    ...trees([220, 1790], 270, 120, surface, woods),
    ...trees([-90, 1520], 130, 40, surface, woods),
    ...trees(QUAY.coitTower, 105, 46, surface, woods),
    ...trees([-370, 520], 80, 24, surface, woods),
    ...ridge([-2900, 900], [-900, -2300], 210, materials.distant),
    ...ridge([-1200, -2300], [1900, -2300], 170, materials.distant),
    ...ribbon(
      [...city, city[0] ?? [0, 0]],
      () => SHORE_METRES,
      { width: 22, lift: 1 },
      materials.rail,
    ),
  ];
};
