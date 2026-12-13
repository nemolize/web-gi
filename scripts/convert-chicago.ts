import { readFile } from "node:fs/promises";

import { assertCityTriangleBudget, MAX_CITY_BYTES } from "./city-mesh-budget";
import { writeMeshFile } from "./convert-obj";
import { readPoints } from "./ept";
import { addPoint, GROUND, heightGrid, segment } from "./lidar-grid";
import { polygonHas, regionPolygons } from "./lidar-outline";
import { extrudeFootprint, triangulateSurface } from "./nyc-extrusion";
import type { Point, Polygon, Projection } from "./nyc-geojson";
import { geoJsonFeatures, projectedPolygons } from "./nyc-geojson";
import { partitionGround } from "./nyc-water";
import { rectAround, rectHas } from "./plateau-city";
import type { Layer, Rgb } from "./plateau-mesh";
import {
  buildCitySceneMesh,
  cityMaterial,
  survivesMeshStorage,
} from "./plateau-mesh";

const NAME = "Chicago";
const SURVEY =
  "https://s3-us-west-2.amazonaws.com/usgs-lidar-public/USGS_LPC_IL_4County_Cook_2017_LAS_2019";
const CENTRE = { lon: -87.625, lat: 41.885 };
const EXTENT_HALF_WIDTH = 1750;
const GROUND_HALF_WIDTH = EXTENT_HALF_WIDTH + 100;
const UNITS_PER_METRE = 0.001;
// Octree depth 9 puts a point about every 1.2 m.
const SURVEY_DEPTH = 9;
const CELL = 1.5;
const SEGMENT = {
  minHeight: 4,
  tierStep: 4,
  minCells: 40,
  edgeTolerance: 4,
};
const OUTLINE = { tolerance: 1.1, minHoleCells: 60 };
const WALL_CREASE_DEGREES = 50;

const EARTH_RADIUS = 6378137;
const radians = (degrees: number) => (degrees * Math.PI) / 180;
const mercator = (lon: number, lat: number): Point => [
  EARTH_RADIUS * radians(lon),
  EARTH_RADIUS * Math.log(Math.tan(Math.PI / 4 + radians(lat) / 2)),
];
const [centreX, centreY] = mercator(CENTRE.lon, CENTRE.lat);
// Web Mercator stretches lengths by 1 / cos(latitude); over this extent the
// factor varies by under 0.1%.
const SCALE = Math.cos(radians(CENTRE.lat));
const toLocal = (x: number, y: number): Point => [
  (x - centreX) * SCALE,
  (y - centreY) * SCALE,
];
const project: Projection = (lon, lat) => toLocal(...mercator(lon, lat));

const MATERIAL = {
  ground: 0,
  wall: 1,
  roof: 2,
  darkWall: 3,
  water: 4,
} as const;
const ALBEDOS: Record<(typeof MATERIAL)[keyof typeof MATERIAL], Rgb> = {
  [MATERIAL.ground]: [0.25, 0.25, 0.24],
  [MATERIAL.wall]: [0.6, 0.57, 0.52],
  [MATERIAL.roof]: [0.47, 0.46, 0.44],
  [MATERIAL.darkWall]: [0.12, 0.13, 0.15],
  [MATERIAL.water]: [0.0336, 0.0462, 0.0399],
};

const DARK_TOWERS = [
  { name: "Willis Tower", lon: -87.63591, lat: 41.87886, radius: 50 },
  { name: "875 North Michigan", lon: -87.62309, lat: 41.89878, radius: 45 },
];
const DARK_MIN_HEIGHT = 40;

const WATER_TYPES = new Map([
  [336, "canal"],
  [390, "lake"],
  [460, "river"],
]);

const readWater = async (paths: readonly string[]): Promise<Polygon[]> => {
  const found = new Set<number>();
  const polygons: Polygon[] = [];
  for (const path of paths) {
    const source: unknown = JSON.parse(await readFile(path, "utf8"));
    for (const { properties, geometry } of geoJsonFeatures(source)) {
      const type = Number(properties["ftype"] ?? properties["FTYPE"]);
      if (!WATER_TYPES.has(type)) {
        throw new Error(`Unexpected NHD feature type ${String(type)}`);
      }
      found.add(type);
      polygons.push(...projectedPolygons(geometry, project));
    }
  }
  for (const [type, name] of WATER_TYPES) {
    if (type !== 336 && !found.has(type)) {
      throw new Error(`The NHD input has no ${name}`);
    }
  }
  return polygons;
};

export const main = async (args: readonly string[]): Promise<void> => {
  const [cacheDir, areaPath, waterbodyPath, outputPath] = args;
  if (!cacheDir || !areaPath || !waterbodyPath || !outputPath) {
    throw new Error(
      "Expected a download cache directory, the NHD area and waterbody GeoJSON paths and a WGMB output path",
    );
  }
  const waterways = await readWater([areaPath, waterbodyPath]);

  const grid = heightGrid(GROUND_HALF_WIDTH, CELL);
  const groundCounts = new Map<number, number>();
  const reach = GROUND_HALF_WIDTH / SCALE;
  const survey = await readPoints(
    SURVEY,
    cacheDir,
    rectAround(centreX, centreY, reach),
    SURVEY_DEPTH,
    (x, y, z, classification) => {
      const [east, north] = toLocal(x, y);
      if (classification === GROUND) {
        const key = Math.round(z * 10);
        groundCounts.set(key, (groundCounts.get(key) ?? 0) + 1);
        return;
      }
      addPoint(grid, east, north, z, classification);
    },
  );
  const groundSamples = [...groundCounts.values()].reduce((a, b) => a + b, 0);
  let below = 0;
  const medianKey = [...groundCounts.keys()]
    .sort((a, b) => a - b)
    .find((key) => (below += groundCounts.get(key) ?? 0) * 2 >= groundSamples);
  if (medianKey === undefined) throw new Error("No ground points in the crop");
  const ground = medianKey / 10;
  for (const layer of [grid.roof, grid.vegetation]) {
    for (let i = 0; i < layer.length; i++) layer[i] = (layer[i] ?? 0) - ground;
  }

  const { regions, labels, dropped } = segment(grid, SEGMENT);
  const extent = rectAround(0, 0, EXTENT_HALF_WIDTH);
  const towers = DARK_TOWERS.map((tower) => ({
    ...tower,
    at: project(tower.lon, tower.lat),
    height: 0,
  }));
  const toMetres = ([i, j]: Point): Point => [
    grid.min + i * CELL,
    grid.min + j * CELL,
  ];
  let { minX, minY, maxX, maxY } = rectAround(0, 0, GROUND_HALF_WIDTH);
  const layers: Layer[] = [];
  let buildings = 0;
  let afloat = 0;
  for (const { cells, height } of regions) {
    let west = Infinity;
    let east = -Infinity;
    let south = Infinity;
    let north = -Infinity;
    for (const at of cells) {
      const i = at % grid.side;
      const j = Math.floor(at / grid.side);
      west = Math.min(west, i);
      east = Math.max(east, i + 1);
      south = Math.min(south, j);
      north = Math.max(north, j + 1);
    }
    const centre = toMetres([(west + east) / 2, (south + north) / 2]);
    if (!rectHas(extent, ...centre)) continue;
    // Boats and breakwaters are unclassified returns too.
    if (waterways.some((water) => polygonHas(water, centre))) {
      afloat++;
      continue;
    }
    buildings++;
    const tower = towers.find(
      ({ at, radius }) =>
        Math.hypot(centre[0] - at[0], centre[1] - at[1]) <= radius,
    );
    if (tower) tower.height = Math.max(tower.height, height);
    const wall =
      tower && height >= DARK_MIN_HEIGHT ? MATERIAL.darkWall : MATERIAL.wall;

    const occupied = (at: number) => {
      const other = regions[labels[at] ?? -1];
      return other !== undefined && other.height > height;
    };
    const polygons = regionPolygons(cells, grid.side, occupied, OUTLINE).map(
      (polygon) => polygon.map((ring) => ring.map(toMetres)),
    );
    for (const polygon of polygons) {
      for (const [x, y] of polygon[0] ?? []) {
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
      }
      layers.push(...extrudeFootprint(polygon, 0, height, wall, MATERIAL.roof));
    }
  }

  const groundExtent = { minX, minY, maxX, maxY };
  const { land, water } = partitionGround(groundExtent, waterways);
  layers.unshift(
    ...land.flatMap((polygon) =>
      triangulateSurface(polygon, 0, MATERIAL.ground),
    ),
    ...water.flatMap((polygon) =>
      triangulateSurface(polygon, 0, MATERIAL.water),
    ),
  );
  const placement = {
    originX: 0,
    originY: 0,
    unitsPerMetre: UNITS_PER_METRE,
    groundY: 0.2,
    centreXZ: 0.5,
  };
  const visibleLayers = layers.filter(({ triangle }) =>
    survivesMeshStorage(triangle, placement),
  );
  console.log(
    JSON.stringify({
      surveyNodes: survey.nodes,
      surveyPoints: survey.points,
      groundMetres: ground,
      groundSamples,
      regions: regions.length,
      buildings,
      droppedRegions: dropped,
      regionsOnWater: afloat,
      towerHeights: towers.map(({ name, height }) => [name, height]),
      tallest: Math.max(...regions.map(({ height }) => height)),
      collapsedTriangles: layers.length - visibleLayers.length,
      waterTriangles: visibleLayers.filter(
        ({ material }) => material === MATERIAL.water,
      ).length,
      triangles: visibleLayers.length,
    }),
  );
  assertCityTriangleBudget(NAME, visibleLayers.length);
  const materials = Object.values(ALBEDOS).map(cityMaterial);
  materials[MATERIAL.water] = {
    ...cityMaterial(ALBEDOS[MATERIAL.water]),
    surface: "water",
  };
  const mesh = buildCitySceneMesh(materials, placement, visibleLayers, {
    includes: ({ material }) =>
      material === MATERIAL.wall || material === MATERIAL.darkWall,
    angleDegrees: WALL_CREASE_DEGREES,
  });
  await writeMeshFile(mesh, outputPath, MAX_CITY_BYTES);
};
