import { readFile } from "node:fs/promises";

import proj4 from "proj4";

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
import { readBuildings, roofElevation } from "./sf-buildings";
import { dressingLayers } from "./sf-dressing";
import { readElevation } from "./sf-elevation-tiff";
import { ground, isBuildable, SHORE_METRES } from "./sf-geography";
import { fourSides, pyramidLayers } from "./sf-pyramid";
import { heightAt, heightRangeUnder, terrainLayers } from "./sf-terrain";

const NAME = "San Francisco";
const CENTRE_LON_LAT: [number, number] = [-122.4085, 37.7946];
const CROP_HALF_WIDTH = 750;
const TERRAIN_SPACING = 10;
const TERRAIN_SIZE = 181;
const UNITS_PER_METRE = 0.001;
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
  const { wall, white, cream } = MATERIAL;
  const tones = [wall, white, wall, cream, wall, wall, wall, wall];
  return tones[Number(id.slice(-4)) % tones.length] ?? wall;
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
      const { roof, raised } = roofElevation({
        lidarRoof: roofElevationMetres,
        surveyedLow: heightRangeUnder(raster, polygons).low,
        low,
        high,
      });
      if (raised > 0) {
        raisedRoofs++;
        largestRaise = Math.max(largestRaise, raised);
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

  const surface = ([px, py]: Point) =>
    Math.max(SHORE_METRES, heightAt(terrain, x + px, y + py));
  layers.push(
    ...dressingLayers(surface, MATERIAL).map((layer) => ({
      ...layer,
      triangle: moved(layer.triangle, x, y),
    })),
  );

  const placement = {
    originX: x,
    originY: y,
    unitsPerMetre: UNITS_PER_METRE,
    groundY: 0.2,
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
      terrainMetres: [
        terrain.heights.reduce((a, b) => Math.min(a, b)),
        terrain.heights.reduce((a, b) => Math.max(a, b)),
      ],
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
