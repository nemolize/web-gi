import type { Point, Projection } from "./nyc-geojson";
import type { Layer, Rgb } from "./plateau-mesh";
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
const BAY = { shore: 80, north: 700, east: 800 };
const COIT_LON_LAT: [number, number] = [-122.4058, 37.8024];
// Along California Street, climbing Nob Hill.
const CABLE_CAR_STOPS: [number, number][] = [
  [-122.4046, 37.7929],
  [-122.4071, 37.79259],
  [-122.4096, 37.79227],
  [-122.4121, 37.79196],
];

export const WATERFRONT = {
  bridge: 4,
  water: 5,
  white: 6,
  dark: 7,
  red: 8,
  green: 9,
  rock: 10,
  bay: 11,
} as const;
export const WATERFRONT_ALBEDOS: Record<
  (typeof WATERFRONT)[keyof typeof WATERFRONT],
  Rgb
> = {
  [WATERFRONT.bridge]: [0.66, 0.11, 0.04],
  [WATERFRONT.water]: [0.04, 0.07, 0.09],
  [WATERFRONT.white]: [0.85, 0.83, 0.77],
  [WATERFRONT.dark]: [0.06, 0.06, 0.07],
  [WATERFRONT.red]: [0.5, 0.05, 0.05],
  [WATERFRONT.green]: [0.1, 0.3, 0.12],
  [WATERFRONT.rock]: [0.3, 0.25, 0.19],
  [WATERFRONT.bay]: [0.45, 0.47, 0.5],
};

export const waterfrontLayers = (
  terrain: Terrain,
  [x, y]: Point,
  toUtm: Projection,
  ground: number,
): Layer[] => {
  const reach = ((terrain.size - 1) * terrain.spacing) / 2;
  const [north, east] = [y + reach, x + reach];
  const quay = east + BAY.shore;
  const onGround = ([px, py]: readonly [number, number]) =>
    [px, py, heightAt(terrain, px, py)] as const;
  const stops = CABLE_CAR_STOPS.map((stop) => toUtm(...stop));
  const [first = [0, 0], last = [0, 0]] = [stops[0], stops.at(-1)];
  const paint: Paint = { ...WATERFRONT, roof: WATERFRONT.bridge };
  return [
    ...coastLayers(terrain, BAY, { ground, water: WATERFRONT.water }),
    ...bridgeLayers(x - 150, north + 320, WATERFRONT.bridge),
    ...bridgeLayers(quay + 420, y - 520, WATERFRONT.bay, 0.6),
    ...alcatraz(east + 240, north + 420, paint),
    ...ferryBuilding(quay + 25, y + 100, paint),
    ...[-420, -290, -170, 370, 500, 630].flatMap((offset) =>
      pier(quay, y + offset, paint),
    ),
    ...Array.from({ length: 19 }, (_, i) =>
      palm(quay - 12, y - 800 + i * 90, 0, paint),
    ).flat(),
    ...coitTower(...onGround(toUtm(...COIT_LON_LAT)), paint),
    ...stops.flatMap((stop) =>
      cableCar(onGround(stop), [last[0] - first[0], last[1] - first[1]], paint),
    ),
  ];
};
