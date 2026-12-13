import type { Point, Projection } from "./nyc-geojson";
import type { Layer } from "./plateau-mesh";
import { bridgeLayers } from "./sf-bridge";
import { coastLayers } from "./sf-coast";
import type { Paint } from "./sf-landmarks";
import {
  alcatraz,
  cableCar,
  coitTower,
  ferryBuilding,
  palm,
  pier,
} from "./sf-landmarks";
import type { Terrain } from "./sf-terrain";
import { heightAt } from "./sf-terrain";

// Placed and sized for the picture, not the map.
const BAY = { shore: 80, northReach: 700, eastReach: 950 };
const COIT_LON_LAT: [number, number] = [-122.4058, 37.8024];
// Along California Street, climbing Nob Hill.
const CABLE_CAR_STOPS: [number, number][] = [
  [-122.4046, 37.7929],
  [-122.4071, 37.79259],
  [-122.4096, 37.79227],
  [-122.4121, 37.79196],
];

export type WaterfrontMaterials = Paint &
  Record<"ground" | "water" | "goldenGate" | "bayBridge", number>;

export const waterfrontLayers = (
  terrain: Terrain,
  [x, y]: Point,
  toUtm: Projection,
  materials: WaterfrontMaterials,
): Layer[] => {
  const reach = ((terrain.size - 1) * terrain.spacing) / 2;
  const [north, east] = [y + reach, x + reach];
  const quay = east + BAY.shore;
  const stops = CABLE_CAR_STOPS.map((stop) => toUtm(...stop));
  const [first = [0, 0], last = [0, 0]] = [stops[0], stops.at(-1)];
  const run = Math.hypot(last[0] - first[0], last[1] - first[1]);
  const heading: Point = [
    (last[0] - first[0]) / run,
    (last[1] - first[1]) / run,
  ];
  const [coitX, coitY] = toUtm(...COIT_LON_LAT);
  // The summit falls away, so the tower starts below its lowest corner.
  const footing = Math.min(
    ...[-35, 0, 35].flatMap((dx) =>
      [-35, 0, 30].map((dy) => heightAt(terrain, coitX + dx, coitY + dy)),
    ),
  );
  return [
    ...coastLayers(terrain, BAY, materials),
    ...bridgeLayers(x - 150, north + 320, materials.goldenGate),
    ...bridgeLayers(quay + 420, y - 520, materials.bayBridge, 0.6),
    ...alcatraz(east + 240, north + 420, materials),
    ...ferryBuilding(quay + 25, y + 100, materials),
    ...[-420, -290, -170, 370, 500, 630].flatMap((offset) =>
      pier(quay, y + offset, materials),
    ),
    ...Array.from({ length: 19 }, (_, i) =>
      palm(quay - 12, y - 800 + i * 90, 0, materials),
    ).flat(),
    ...coitTower(coitX, coitY, footing, materials),
    ...stops.flatMap((stop) => {
      // A level car rests on the lowest ground along its length.
      const low = Math.min(
        ...[-42, 0, 42].map((along) =>
          heightAt(
            terrain,
            stop[0] + heading[0] * along,
            stop[1] + heading[1] * along,
          ),
        ),
      );
      return cableCar([stop[0], stop[1], low], heading, materials);
    }),
  ];
};
