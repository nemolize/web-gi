import { readFile } from "node:fs/promises";

import { assertCityTriangleBudget, MAX_CITY_BYTES } from "./city-mesh-budget";
import { writeMeshFile } from "./convert-obj";
import {
  extrudeFootprint,
  survivesMeshStorage,
  triangulateSurface,
} from "./nyc-extrusion";
import { METRES_PER_FOOT, readFootprints } from "./nyc-footprints";
import { partitionGround, readWaterways } from "./nyc-water";
import { rectAround, rectHas } from "./plateau-city";
import type { Layer, Rgb } from "./plateau-mesh";
import { buildCitySceneMesh, cityMaterial } from "./plateau-mesh";

const NAME = "New York";
const TERMINAL = "49507";
const EXTENT_HALF_WIDTH = 1925;
const GROUND_HALF_WIDTH = EXTENT_HALF_WIDTH + 100;
const UNITS_PER_METRE = 0.001;
const STAND_IN_METRES = 6;
const TOWERS = new Map([
  [
    "1284912",
    { name: "One Vanderbilt", originalFeet: 1401, roofFeet: 1301, wall: 5 },
  ],
  [
    "1298882",
    { name: "270 Park Avenue", originalFeet: 700, roofFeet: 1388, wall: 6 },
  ],
]);
const ALBEDOS: readonly Rgb[] = [
  [0.25, 0.25, 0.24], // Ground
  [0.62, 0.58, 0.51], // Building walls
  [0.51, 0.48, 0.43], // Roofs
  [0.73, 0.63, 0.47], // Terminal walls
  [0.54, 0.45, 0.32], // Terminal roof
  [0.45, 0.53, 0.57], // One Vanderbilt walls
  [0.45, 0.34, 0.26], // 270 Park Avenue walls
];
const WATER_MATERIAL = ALBEDOS.length;

export const main = async (args: readonly string[]): Promise<void> => {
  const [inputPath, waterPath, outputPath] = args;
  if (!inputPath || !waterPath || !outputPath) {
    throw new Error(
      "Expected Building Footprints and Hydrography GeoJSON paths and a WGMB output path",
    );
  }
  const source: unknown = JSON.parse(await readFile(inputPath, "utf8"));
  const hydrography: unknown = JSON.parse(await readFile(waterPath, "utf8"));
  const waterways = readWaterways(hydrography);
  const footprints = readFootprints(source);
  const ids = new Set(footprints.map(({ id }) => id));
  if (ids.size !== footprints.length) throw new Error("Duplicate DOITT_ID");
  const terminal = footprints.find(({ id }) => id === TERMINAL);
  if (terminal === undefined)
    throw new Error("Grand Central Terminal footprint is missing");
  const [x, y] = terminal.centre;
  const extent = rectAround(x, y, EXTENT_HALF_WIDTH);
  const buildings = footprints.filter(({ centre }) =>
    rectHas(extent, ...centre),
  );
  const elevations = buildings
    .flatMap(({ elevationFeet }) =>
      elevationFeet === null ? [] : [elevationFeet],
    )
    .sort((a, b) => a - b);
  const firstMiddle = elevations[Math.floor((elevations.length - 1) / 2)];
  const lastMiddle = elevations[Math.floor(elevations.length / 2)];
  if (firstMiddle === undefined || lastMiddle === undefined) {
    throw new Error("No ground elevations in the crop");
  }
  const ground = (firstMiddle + lastMiddle) * 0.5 * METRES_PER_FOOT;

  let { minX, minY, maxX, maxY } = rectAround(x, y, GROUND_HALF_WIDTH);
  const layers: Layer[] = [];
  let zeroHeights = 0;
  let nullHeights = 0;
  const corrections = new Set<string>();
  for (const { id, polygons, heightFeet } of buildings) {
    const tower = TOWERS.get(id);
    if (tower !== undefined) {
      if (heightFeet !== tower.originalFeet) {
        throw new Error(
          `Recheck ${tower.name}'s roof correction against the source height`,
        );
      }
      corrections.add(id);
    }
    if (heightFeet === 0) zeroHeights++;
    if (heightFeet === null) nullHeights++;
    const roofFeet = tower?.roofFeet ?? heightFeet;
    const height = roofFeet ? roofFeet * METRES_PER_FOOT : STAND_IN_METRES;
    const wallMaterial = id === TERMINAL ? 3 : (tower?.wall ?? 1);
    const roofMaterial = id === TERMINAL ? 4 : 2;
    try {
      for (const polygon of polygons) {
        for (const [px, py] of polygon[0] ?? []) {
          minX = Math.min(minX, px);
          minY = Math.min(minY, py);
          maxX = Math.max(maxX, px);
          maxY = Math.max(maxY, py);
        }
        layers.push(
          ...extrudeFootprint(
            polygon,
            ground,
            ground + height,
            wallMaterial,
            roofMaterial,
          ),
        );
      }
    } catch (cause) {
      throw new Error(`Failed to extrude DOITT_ID ${id}`, { cause });
    }
  }
  if (corrections.size !== TOWERS.size) {
    throw new Error(
      "One Vanderbilt and 270 Park Avenue must both be in the crop",
    );
  }

  const groundExtent = { minX, minY, maxX, maxY };
  const { land, water } = partitionGround(groundExtent, waterways);
  layers.unshift(
    ...land.flatMap((polygon) => triangulateSurface(polygon, ground, 0)),
    ...water.flatMap((polygon) =>
      triangulateSurface(polygon, ground, WATER_MATERIAL),
    ),
  );
  const placement = {
    originX: x,
    originY: y,
    unitsPerMetre: UNITS_PER_METRE,
    groundY: 0.2 - ground * UNITS_PER_METRE,
    centreXZ: 0.5,
  };
  const visibleLayers = layers.filter(({ triangle }) =>
    survivesMeshStorage(triangle, placement),
  );
  assertCityTriangleBudget(NAME, visibleLayers.length);
  console.log(
    JSON.stringify({
      centreMetres: [x, y],
      rectangles: { extent, ground: groundExtent },
      sourceFootprints: footprints.length,
      buildings: buildings.length,
      zeroHeights,
      nullHeights,
      groundMetres: ground,
      elevationSamples: elevations.length,
      collapsedTriangles: layers.length - visibleLayers.length,
      waterTriangles: visibleLayers.filter(
        ({ material }) => material === WATER_MATERIAL,
      ).length,
      triangles: visibleLayers.length,
    }),
  );
  const materials = [
    ...ALBEDOS.map(cityMaterial),
    { ...cityMaterial([0.0624, 0.0858, 0.0741]), surface: "water" as const },
  ];
  const mesh = buildCitySceneMesh(materials, placement, visibleLayers);
  await writeMeshFile(mesh, outputPath, MAX_CITY_BYTES);
};
