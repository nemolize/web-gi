import { readFile } from "node:fs/promises";

import proj4 from "proj4";

import { assertCityTriangleBudget, MAX_CITY_BYTES } from "./city-mesh-budget";
import { writeMeshFile } from "./convert-obj";
import { extrudeFootprint } from "./nyc-extrusion";
import type { Projection } from "./nyc-geojson";
import { rectAround, rectHas } from "./plateau-city";
import type { Layer, Rgb } from "./plateau-mesh";
import {
  buildCitySceneMesh,
  cityMaterial,
  survivesMeshStorage,
} from "./plateau-mesh";
import { readBuildings } from "./sf-buildings";
import { readElevation } from "./sf-elevation-tiff";
import { fourSides, pyramidLayers } from "./sf-pyramid";
import { flattenSeaBed, heightRangeUnder, terrainLayers } from "./sf-terrain";
import { waterfrontLayers } from "./sf-waterfront";

const NAME = "San Francisco";
const CENTRE_LON_LAT: [number, number] = [-122.4085, 37.7946];
const CROP_HALF_WIDTH = 750;
const TERRAIN_SPACING = 10;
const TERRAIN_SIZE = 181;
const UNITS_PER_METRE = 0.001;
// Chosen empirically.
const ROOF_CLEARANCE_METRES = 2;
const TRANSAMERICA = "201006.0000687";
const TRANSAMERICA_METRES = 260;
const MATERIAL = {
  ground: 0,
  wall: 1,
  roof: 2,
  pyramid: 3,
  goldenGate: 4,
  water: 5,
  white: 6,
  dark: 7,
  red: 8,
  green: 9,
  rock: 10,
  bayBridge: 11,
} as const;
const ALBEDOS: Record<(typeof MATERIAL)[keyof typeof MATERIAL], Rgb> = {
  [MATERIAL.ground]: [0.24, 0.25, 0.22],
  [MATERIAL.wall]: [0.66, 0.61, 0.53],
  [MATERIAL.roof]: [0.52, 0.45, 0.39],
  [MATERIAL.pyramid]: [0.79, 0.78, 0.73],
  [MATERIAL.goldenGate]: [0.66, 0.11, 0.04],
  [MATERIAL.water]: [0.04, 0.07, 0.09],
  [MATERIAL.white]: [0.85, 0.83, 0.77],
  [MATERIAL.dark]: [0.06, 0.06, 0.07],
  [MATERIAL.red]: [0.5, 0.05, 0.05],
  [MATERIAL.green]: [0.1, 0.3, 0.12],
  [MATERIAL.rock]: [0.3, 0.25, 0.19],
  [MATERIAL.bayBridge]: [0.45, 0.47, 0.5],
};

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
  // The margin reaches the bay, where 3DEP gives the sea bed.
  const terrain = flattenSeaBed(raster, extent);

  const footprints = readBuildings(source, toUtm);
  const buildings = footprints.filter(({ centre }) =>
    rectHas(extent, ...centre),
  );
  if (!buildings.some(({ id }) => id === TRANSAMERICA)) {
    throw new Error("The Transamerica Pyramid footprint is missing");
  }

  const layers: Layer[] = terrainLayers(terrain, MATERIAL.ground);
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
      const roof = Math.max(roofElevationMetres, high + ROOF_CLEARANCE_METRES);
      if (roof > roofElevationMetres) {
        raisedRoofs++;
        largestRaise = Math.max(largestRaise, roof - roofElevationMetres);
      }
      for (const polygon of polygons) {
        layers.push(
          ...extrudeFootprint(polygon, low, roof, MATERIAL.wall, MATERIAL.roof),
        );
      }
    } catch (cause) {
      throw new Error(`Failed to build sf16_bldgid ${id}`, { cause });
    }
  }

  layers.push(
    ...waterfrontLayers(terrain, [x, y], toUtm, {
      ...MATERIAL,
      roof: MATERIAL.goldenGate,
    }),
  );

  const floor = terrain.heights.reduce((a, b) => Math.min(a, b));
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
    { includes: ({ material }) => material === MATERIAL.ground },
  ]);
  await writeMeshFile(mesh, outputPath, MAX_CITY_BYTES);
};
