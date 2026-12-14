import { vec3 } from "@/gi/math";

import type { Layer } from "./plateau-mesh";
import { bridgeLayers } from "./sf-bridge";
import { districtLayers } from "./sf-district";
import {
  alongStreet,
  BRIDGE_ENDS,
  BRIDGE_ROADS,
  city,
  crossStreets,
  HILL_STREET,
  isLand,
  QUAY,
  SHORE_METRES,
  STREET_METRES,
} from "./sf-geography";
import { harbourLayers } from "./sf-harbour";
import { ridge, trees } from "./sf-nature";
import type { Materials } from "./sf-paint";
import { cableCar, ribbon } from "./sf-roads";
import { sightLayers } from "./sf-sights";
import type { Height } from "./sf-solids";
import { quad } from "./sf-solids";

const CABLE_CARS = [0.2, 0.6];

const cars = (surface: Height, materials: Materials): Layer[] =>
  CABLE_CARS.flatMap((share) => {
    const { at, heading } = alongStreet(share * STREET_METRES);
    return cableCar(at, heading, surface, {
      body: materials.red,
      trim: materials.trim,
    });
  });

/** Everything that comes from no dataset, around the scene centre. */
export const dressingLayers = (
  surface: Height,
  materials: Materials,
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
    ...crossStreets.flatMap((path) =>
      ribbon(
        path.filter(isLand),
        surface,
        { width: 30, lift: 2 },
        materials.road,
      ),
    ),
    ...districtLayers(surface, materials),
    ...sightLayers(surface, materials),
    ...harbourLayers(materials),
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
