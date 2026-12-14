import { readFile } from "node:fs/promises";

import proj4 from "proj4";

import { vec3 } from "@/gi/math";

import { assertCityTriangleBudget, MAX_CITY_BYTES } from "./city-mesh-budget";
import { writeMeshFile } from "./convert-obj";
import { extrudeFootprint } from "./nyc-extrusion";
import type { Point, Projection } from "./nyc-geojson";
import type { SoupTriangle } from "./plateau-city";
import { rectAround, rectHas } from "./plateau-city";
import type { Layer, Rgb } from "./plateau-mesh";
import {
  buildCitySceneMesh,
  cityMaterial,
  survivesMeshStorage,
} from "./plateau-mesh";
import { bridgeLayers } from "./sf-bridge";
import { readBuildings } from "./sf-buildings";
import { districtLayers } from "./sf-district";
import { readElevation } from "./sf-elevation-tiff";
import {
  BRIDGE_ENDS,
  BRIDGE_ROADS,
  city,
  ground,
  HILL_STREET,
  isBuildable,
  SHORE_METRES,
} from "./sf-geography";
import { ridge, trees } from "./sf-nature";
import { fourSides, pyramidLayers } from "./sf-pyramid";
import { cableCar, ribbon } from "./sf-roads";
import { quad } from "./sf-solids";
import { heightAt, heightRangeUnder, terrainLayers } from "./sf-terrain";

const NAME = "San Francisco";
const CENTRE_LON_LAT: [number, number] = [-122.4085, 37.7946];
const CROP_HALF_WIDTH = 750;
const TERRAIN_SPACING = 10;
const TERRAIN_SIZE = 181;
const UNITS_PER_METRE = 0.001;
// Chosen empirically.
const ROOF_CLEARANCE_METRES = 2;
const TRANSAMERICA = "201006.0000687";
const TRANSAMERICA_METRES = 330;
const MATERIAL = {
  ground: 0,
  wall: 1,
  roof: 2,
  pyramid: 3,
  bridge: 4,
  water: 5,
  park: 6,
  road: 7,
  rail: 8,
  red: 9,
  trim: 10,
  white: 11,
  dark: 12,
  green: 13,
  rock: 14,
  cream: 15,
  pink: 16,
  blue: 17,
  mint: 18,
  glass: 19,
  pine: 20,
  distant: 21,
} as const;
const ALBEDOS: Record<(typeof MATERIAL)[keyof typeof MATERIAL], Rgb> = {
  [MATERIAL.ground]: [0.36, 0.34, 0.29],
  [MATERIAL.wall]: [0.72, 0.66, 0.55],
  [MATERIAL.roof]: [0.55, 0.42, 0.34],
  [MATERIAL.pyramid]: [0.88, 0.84, 0.74],
  [MATERIAL.bridge]: [0.8, 0.105, 0.035],
  [MATERIAL.water]: [0.025, 0.105, 0.14],
  [MATERIAL.park]: [0.18, 0.31, 0.12],
  [MATERIAL.road]: [0.09, 0.09, 0.1],
  [MATERIAL.rail]: [0.75, 0.72, 0.65],
  [MATERIAL.red]: [0.6, 0.05, 0.04],
  [MATERIAL.trim]: [0.85, 0.75, 0.5],
  [MATERIAL.white]: [0.86, 0.84, 0.78],
  [MATERIAL.dark]: [0.06, 0.06, 0.07],
  [MATERIAL.green]: [0.1, 0.3, 0.12],
  [MATERIAL.rock]: [0.36, 0.27, 0.18],
  [MATERIAL.cream]: [0.85, 0.66, 0.3],
  [MATERIAL.pink]: [0.82, 0.32, 0.3],
  [MATERIAL.blue]: [0.25, 0.5, 0.78],
  [MATERIAL.mint]: [0.3, 0.68, 0.46],
  [MATERIAL.glass]: [0.36, 0.46, 0.56],
  [MATERIAL.pine]: [0.07, 0.18, 0.08],
  [MATERIAL.distant]: [0.2, 0.15, 0.3],
};
const SCENE = { west: -1400, south: -1000, size: 321 };

const utm = proj4(
  "EPSG:4326",
  "+proj=utm +zone=10 +datum=NAD83 +units=m +no_defs",
);

const toUtm: Projection = (lon, lat) => {
  const [x, y] = utm.forward<[number, number]>([lon, lat]);
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    throw new Error("Position could not be projected to UTM");
  }
  return [x, y];
};

const moved = (
  { corners: [ax, ay, az, bx, by, bz, cx, cy, cz], up }: SoupTriangle,
  x: number,
  y: number,
): SoupTriangle => ({
  corners: [ax + x, ay + y, az, bx + x, by + y, bz, cx + x, cy + y, cz],
  up,
});

const wallOf = (id: string, height: number): number => {
  if (height > 75) return MATERIAL.glass;
  const tones = [MATERIAL.wall, MATERIAL.white, MATERIAL.wall, MATERIAL.cream];
  return tones[Number(id.slice(-4)) % 8] ?? MATERIAL.wall;
};

export const main = async (args: readonly string[]): Promise<void> => {
  const [footprintPath, elevationPath, outputPath] = args;
  if (!footprintPath || !elevationPath || !outputPath) {
    throw new Error(
      "Expected Building Footprints GeoJSON, 3DEP elevation TIFF and WGMB output paths",
    );
  }
  const source: unknown = JSON.parse(await readFile(footprintPath, "utf8"));
  const [east, north] = toUtm(...CENTRE_LON_LAT);
  const [x, y] = [Math.round(east), Math.round(north)];
  const reach = (TERRAIN_SPACING * TERRAIN_SIZE) / 2;
  const raster = readElevation(await readFile(elevationPath), {
    pixelWest: x - reach,
    pixelNorth: y + reach,
    spacing: TERRAIN_SPACING,
    size: TERRAIN_SIZE,
  });
  const extent = rectAround(x, y, CROP_HALF_WIDTH);
  const origin: Point = [x, y];
  const parks = new Set<number>();
  const heights = Float32Array.from(
    { length: SCENE.size * SCENE.size },
    (_, i) => {
      const { height, park } = ground(raster, origin, [
        SCENE.west + (i % SCENE.size) * TERRAIN_SPACING,
        SCENE.south + Math.floor(i / SCENE.size) * TERRAIN_SPACING,
      ]);
      if (park) parks.add(i);
      return height;
    },
  );
  const terrain = {
    west: x + SCENE.west,
    south: y + SCENE.south,
    spacing: TERRAIN_SPACING,
    size: SCENE.size,
    heights,
  };

  const footprints = readBuildings(source, toUtm);
  const buildings = footprints.filter(
    ({ id, centre, polygons }) =>
      rectHas(extent, ...centre) &&
      (id === TRANSAMERICA ||
        (isBuildable([centre[0] - x, centre[1] - y]) &&
          (polygons[0]?.[0] ?? []).every(
            ([px, py]) => ground(raster, origin, [px - x, py - y]).height > 0,
          ))),
  );
  if (!buildings.some(({ id }) => id === TRANSAMERICA)) {
    throw new Error("The Transamerica Pyramid footprint is missing");
  }

  const layers: Layer[] = terrainLayers(terrain, MATERIAL.ground)
    .filter(({ triangle: { corners: k } }) => Math.max(k[2], k[5], k[8]) > 0)
    .map((layer) => {
      const { corners: k } = layer.triangle;
      const i = Math.round((k[0] - terrain.west) / TERRAIN_SPACING);
      const j = Math.round((k[1] - terrain.south) / TERRAIN_SPACING);
      return parks.has(j * SCENE.size + i)
        ? { ...layer, material: MATERIAL.park }
        : layer;
    });
  let raisedRoofs = 0;
  let largestRaise = 0;
  let lowest = Infinity;
  let highest = -Infinity;
  for (const { id, polygons, roofElevationMetres } of buildings) {
    try {
      const { low, high } = heightRangeUnder(terrain, polygons);
      // Above-ground height comes from the real ground, not the raised hills.
      const real = heightRangeUnder(raster, polygons).low;
      const above = Math.max(8, roofElevationMetres - real);
      const wanted = low + (above > 40 ? above * 1.45 : above);
      lowest = Math.min(lowest, low);
      highest = Math.max(highest, high);
      if (id === TRANSAMERICA) {
        const shell = polygons[0]?.[0] ?? [];
        layers.push(
          ...pyramidLayers(
            fourSides(shell),
            low,
            low + TRANSAMERICA_METRES,
            MATERIAL.pyramid,
          ),
        );
        continue;
      }
      const roof = Math.max(wanted, high + ROOF_CLEARANCE_METRES);
      if (roof > wanted) {
        raisedRoofs++;
        largestRaise = Math.max(largestRaise, roof - wanted);
      }
      for (const polygon of polygons) {
        layers.push(
          ...extrudeFootprint(
            polygon,
            low,
            roof,
            wallOf(id, roof - low),
            MATERIAL.roof,
          ),
        );
      }
    } catch (cause) {
      throw new Error(`Failed to build sf16_bldgid ${id}`, { cause });
    }
  }

  const onGround = (px: number, py: number) =>
    Math.max(SHORE_METRES, heightAt(terrain, px, py));
  const surface = ([px, py]: Point) => onGround(x + px, y + py);
  const shift = (path: readonly Point[]) =>
    path.map(([px, py]): Point => [x + px, y + py]);
  const [from, to] = shift(BRIDGE_ENDS);
  const street = shift(HILL_STREET);
  layers.push(
    ...quad(
      [
        vec3(x - 3000, y - 2500, 0),
        vec3(x + 3200, y - 2500, 0),
        vec3(x + 3200, y + 3600, 0),
        vec3(x - 3000, y + 3600, 0),
      ],
      MATERIAL.water,
    ),
    ...bridgeLayers([from ?? origin, to ?? origin], MATERIAL.bridge),
    ...BRIDGE_ROADS.flatMap((road) =>
      ribbon(shift(road), onGround, { width: 36, lift: 2 }, MATERIAL.road),
    ),
    ...ribbon(street, onGround, { width: 56, lift: 2 }, MATERIAL.road),
    ...[-7, 7].flatMap((offset) =>
      ribbon(street, onGround, { width: 4, lift: 3, offset }, MATERIAL.rail),
    ),
  );
  for (const [segment, t] of [
    [1, 0.4],
    [2, 0.7],
  ] as const) {
    const [ax, ay] = street[segment] ?? origin;
    const [bx, by] = street[segment + 1] ?? origin;
    const length = Math.hypot(bx - ax, by - ay);
    layers.push(
      ...cableCar(
        [ax + (bx - ax) * t, ay + (by - ay) * t],
        [(bx - ax) / length, (by - ay) / length],
        onGround,
        { body: MATERIAL.red, trim: MATERIAL.trim },
      ),
    );
  }

  layers.push(
    ...districtLayers(surface, {
      paint: MATERIAL,
      houses: [MATERIAL.pink, MATERIAL.blue, MATERIAL.cream, MATERIAL.mint],
      houseRoof: MATERIAL.white,
    }).map((layer) => ({ ...layer, triangle: moved(layer.triangle, x, y) })),
    ...[
      ...trees([-480, 1700], 330, 190, surface, [
        MATERIAL.pine,
        MATERIAL.green,
      ]),
      ...trees([220, 1790], 270, 120, surface, [MATERIAL.pine, MATERIAL.green]),
      ...trees([-90, 1520], 130, 40, surface, [MATERIAL.pine, MATERIAL.green]),
      ...trees([80, 500], 105, 46, surface, [MATERIAL.pine, MATERIAL.green]),
      ...trees([-370, 520], 80, 24, surface, [MATERIAL.pine, MATERIAL.green]),
      ...ridge([-2900, 900], [-900, -2300], 210, MATERIAL.distant),
      ...ridge([-1200, -2300], [1900, -2300], 170, MATERIAL.distant),
    ].map((layer) => ({ ...layer, triangle: moved(layer.triangle, x, y) })),
    ...ribbon(
      shift([...city, city[0] ?? [0, 0]]),
      () => SHORE_METRES,
      { width: 22, lift: 1 },
      MATERIAL.rail,
    ),
  );

  const floor = 0;
  const placement = {
    originX: x,
    originY: y,
    unitsPerMetre: UNITS_PER_METRE,
    groundY: 0.2 - floor * UNITS_PER_METRE,
    centreXZ: 0.5,
  };
  const visibleLayers = layers.filter(({ triangle }) =>
    survivesMeshStorage(triangle, placement),
  );
  assertCityTriangleBudget(NAME, visibleLayers.length);
  console.log(
    JSON.stringify({
      centreMetres: [x, y],
      sourceFootprints: footprints.length,
      buildings: buildings.length,
      terrainMetres: [floor, terrain.heights.reduce((a, b) => Math.max(a, b))],
      groundUnderBuildingsMetres: [lowest, highest],
      raisedRoofs,
      largestRaiseMetres: largestRaise,
      collapsedTriangles: layers.length - visibleLayers.length,
      triangles: visibleLayers.length,
    }),
  );
  const materials = Object.values(ALBEDOS).map(cityMaterial);
  materials[MATERIAL.water] = {
    ...cityMaterial(ALBEDOS[MATERIAL.water]),
    surface: "water",
  };
  const mesh = buildCitySceneMesh(materials, placement, visibleLayers, [
    {
      includes: ({ material }) =>
        material === MATERIAL.ground || material === MATERIAL.park,
    },
  ]);
  await writeMeshFile(mesh, outputPath, MAX_CITY_BYTES);
};
