import { readFile } from "node:fs/promises";

import { sceneTexture } from "./chicago-atlas";
import { cityFacades, readFacadeImages, roofColour } from "./chicago-facades";
import {
  millenniumPark,
  STEEL_CREASE_DEGREES,
  TRACED_FRAME,
} from "./chicago-landmarks";
import { partitionLawn, surveyLawns } from "./chicago-lawn";
import { groundReturns } from "./chicago-quays";
import { readRoads } from "./chicago-road-network";
import { paveRoads, roadSurfaces } from "./chicago-roads";
import { assertCityTriangleBudget, MAX_CITY_BYTES } from "./city-mesh-budget";
import { WATER_ALBEDO, waterMaterial } from "./city-water";
import { writeMeshFile } from "./convert-obj";
import { canopyLayers, LEAF_CREASE_DEGREES } from "./crown-mesh";
import { readPoints } from "./ept";
import {
  addPoint,
  cellBounds,
  cellCentre,
  GROUND,
  groupBuildings,
  heightGrid,
  mostlyOnWater,
  nearDeck,
  segment,
  underlapped,
} from "./lidar-grid";
import { polygonHas, regionPolygons } from "./lidar-outline";
import { findTrees } from "./lidar-trees";
import { readImagery } from "./naip-imagery";
import { triangulateSurface } from "./nyc-extrusion";
import type { Point, Polygon, Projection } from "./nyc-geojson";
import { geoJsonFeatures, projectedPolygons } from "./nyc-geojson";
import { partitionGround } from "./nyc-water";
import { mapRect, rectAround, rectHas } from "./plateau-city";
import type { Layer, Rgb } from "./plateau-mesh";
import {
  buildCitySceneMesh,
  cityMaterial,
  survivesMeshStorage,
} from "./plateau-mesh";

const NAME = "Chicago";
const SURVEY =
  "https://s3-us-west-2.amazonaws.com/usgs-lidar-public/USGS_LPC_IL_4County_Cook_2017_LAS_2019";
const CENTRE = { lon: -87.62048, lat: 41.885 };
const EXTENT_HALF_WIDTH = 2125;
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
// Cut corners turn by 45°, which must stay a hard edge.
const WALL_CREASE_DEGREES = 40;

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
const toMercator = ([x, y]: Point): Point => [
  centreX + x / SCALE,
  centreY + y / SCALE,
];
const project: Projection = (lon, lat) => toLocal(...mercator(lon, lat));

const MATERIAL = {
  ground: 0,
  water: 1,
  leaves: 2,
  darkLeaves: 3,
  lightLeaves: 4,
  lawn: 5,
  steel: 6,
  walkway: 7,
  glass: 8,
  granite: 9,
} as const;
const ALBEDOS: Record<(typeof MATERIAL)[keyof typeof MATERIAL], Rgb> = {
  [MATERIAL.ground]: [0.25, 0.25, 0.24],
  [MATERIAL.water]: WATER_ALBEDO,
  [MATERIAL.leaves]: [0.08, 0.12, 0.04],
  [MATERIAL.darkLeaves]: [0.055, 0.09, 0.035],
  [MATERIAL.lightLeaves]: [0.11, 0.15, 0.05],
  [MATERIAL.lawn]: [0.09, 0.13, 0.045],
  // A diffuse stand-in: the renderer has no metal.
  [MATERIAL.steel]: [0.5, 0.5, 0.52],
  [MATERIAL.walkway]: [0.3, 0.22, 0.15],
  [MATERIAL.glass]: [0.45, 0.52, 0.55],
  [MATERIAL.granite]: [0.05, 0.05, 0.055],
};
const IMAGERY_YEAR = 2019;
const IMAGERY_STATE = "IL";
// The service refuses much larger requests.
const ROOF_IMAGE_SIDE = 2000;

const DARK_TOWERS = [
  { name: "Willis Tower", lon: -87.63591, lat: 41.87886, radius: 50 },
  { name: "875 North Michigan", lon: -87.62309, lat: 41.89878, radius: 45 },
];
const DARK_MIN_HEIGHT = 40;
// The two Marina City towers, drawn round.
const ROUND_TOWERS = [
  { lon: -87.62911, lat: 41.88795 },
  { lon: -87.62846, lat: 41.8882 },
].map(({ lon, lat }) => project(lon, lat));
const ROUND_RADIUS = 20;
const ROUND_MIN_HEIGHT = 100;
// Curved plans, picked from a top view of the roofs.
const CURVED_TOWERS = [
  { lon: -87.61231, lat: 41.8915 }, // Lake Point Tower
  { lon: -87.63604, lat: 41.8809 },
  { lon: -87.63941, lat: 41.88623 },
  { lon: -87.62627, lat: 41.89729 },
  { lon: -87.61613, lat: 41.88718 },
  { lon: -87.61818, lat: 41.89146 },
  { lon: -87.63596, lat: 41.88614 }, // 333 West Wacker Drive
].map(({ lon, lat }) => project(lon, lat));
const CURVED_RADIUS = 25;
const CURVED_MIN_HEIGHT = 40;

const LEAVES = [MATERIAL.leaves, MATERIAL.darkLeaves, MATERIAL.lightLeaves];
const isLeaf = (material: number) => LEAVES.some((leaf) => leaf === material);
// Parks only: the whole crop's vegetation would not fit the triangle budget.
const PARK = { west: -87.6242, east: -87.6135, south: 41.866, north: 41.8844 };
// Lawns only: trees there would not fit the size budget. Its lawns must not
// overlap PARK's, which would cancel out.
const LAKESHORE = {
  west: PARK.east,
  east: -87.5975,
  south: PARK.north,
  north: 41.896,
};
// Chosen empirically to fit the size budget, no fixed source.
const LAKESHORE_DETAIL = { toleranceCells: 6, minPatchCells: 200 };
// The steel trellis over the Pritzker Pavilion lawn is classed as vegetation.
const TRELLIS = {
  west: -87.6225,
  east: -87.6212,
  south: 41.8818,
  north: 41.8835,
};
const TREES = { minHeight: 3, maxHeight: 25, spacing: 8, minCover: 0.6 };
const boxed = ({ west, east, south, north }: typeof PARK) => {
  const [minX, minY] = project(west, south);
  const [maxX, maxY] = project(east, north);
  return { minX, minY, maxX, maxY };
};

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
  const groundSeen = groundReturns(GROUND_HALF_WIDTH);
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
        groundSeen.add(east, north);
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
  for (const layer of [grid.roof, grid.vegetation, grid.canopy, grid.deck]) {
    for (let i = 0; i < layer.length; i++) layer[i] = (layer[i] ?? 0) - ground;
  }

  const landmarks = millenniumPark(project(TRACED_FRAME.lon, TRACED_FRAME.lat));
  landmarks.discardReplacedReturns(grid);

  const segmentation = segment(grid, SEGMENT);
  const { regions, labels, dropped } = segmentation;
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
  const boundsCentre = ({
    west,
    east,
    south,
    north,
  }: ReturnType<typeof cellBounds>) =>
    toMetres([(west + east) / 2, (south + north) / 2]);
  const centres = regions.map(({ cells }) =>
    boundsCentre(cellBounds(cells, grid.side)),
  );
  const buildings = groupBuildings(segmentation, grid.side, () => true);
  const onWater = (i: number) =>
    waterways.some((water) => polygonHas(water, centres[i] ?? [0, 0]));
  // Boats and breakwaters are unclassified returns too.
  const ashore = buildings.filter(
    (building) => !mostlyOnWater(segmentation, building, onWater),
  );
  const kept = ashore.filter(
    ({ bounds, clipped }) =>
      !clipped && rectHas(extent, ...boundsCentre(bounds)),
  );

  const roofArea = rectAround(0, 0, GROUND_HALF_WIDTH);
  const roofImagery = await readImagery(
    cacheDir,
    mapRect(roofArea, toMercator),
    ROOF_IMAGE_SIDE,
    ROOF_IMAGE_SIDE,
    IMAGERY_YEAR,
    IMAGERY_STATE,
  );
  const baseMaterials = Object.values(ALBEDOS).map(cityMaterial);
  baseMaterials[MATERIAL.water] = waterMaterial();
  const facades = cityFacades(await readFacadeImages(), baseMaterials);
  let { minX, minY, maxX, maxY } = roofArea;
  const layers: Layer[] = [];
  let roundRoofs = 0;
  const curvedFound = new Set<number>();
  const roofs = kept.flatMap((building) =>
    building.regions.map((i) => ({ i, building })),
  );
  for (const { i, building } of roofs) {
    const height = regions[i]?.height ?? 0;
    const centre = centres[i] ?? [0, 0];
    const near = ([x, y]: Point, radius: number) =>
      Math.hypot(centre[0] - x, centre[1] - y) <= radius;
    const tower = towers.find(({ at, radius }) => near(at, radius));
    if (tower) tower.height = Math.max(tower.height, height);
    const paint = facades.paintOf(
      {
        seed: building.regions[0] ?? i,
        height: Math.max(
          ...building.regions.map((r) => regions[r]?.height ?? 0),
        ),
        dark: tower !== undefined && height >= DARK_MIN_HEIGHT,
      },
      roofColour(
        roofImagery,
        roofArea,
        (regions[i]?.cells ?? []).map((at) => cellCentre(grid, at)),
      ),
    );

    const members = new Set(building.regions);
    const occupied = (at: number) => {
      const other = labels[at] ?? -1;
      return members.has(other) && (regions[other]?.height ?? 0) > height;
    };
    let shape: "round" | "curved" | undefined;
    if (
      height >= ROUND_MIN_HEIGHT &&
      ROUND_TOWERS.some((at) => near(at, ROUND_RADIUS))
    ) {
      shape = "round";
      roundRoofs++;
    }
    const curvedIndex = CURVED_TOWERS.findIndex((at) =>
      near(at, CURVED_RADIUS),
    );
    if (height >= CURVED_MIN_HEIGHT && curvedIndex >= 0) {
      shape = "curved";
      curvedFound.add(curvedIndex);
    }
    const polygons = regionPolygons(
      underlapped(segmentation, grid.side, i, building),
      grid.side,
      occupied,
      { ...OUTLINE, shape },
    ).map((polygon) => polygon.map((ring) => ring.map(toMetres)));
    for (const polygon of polygons) {
      for (const [x, y] of polygon[0] ?? []) {
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
      }
      layers.push(...facades.extrude(polygon, height, paint));
    }
  }
  if (roundRoofs < ROUND_TOWERS.length) {
    throw new Error("A Marina City tower is missing from the crop");
  }
  const unfound = CURVED_TOWERS.filter((_, i) => !curvedFound.has(i));
  if (unfound.length > 0) {
    const positions = unfound.map((at) => at.map(Math.round).join(", "));
    throw new Error(
      `No curved tower at ${positions.join("; ")} metres from the centre`,
    );
  }
  const missing = towers.filter(({ height }) => height < DARK_MIN_HEIGHT);
  if (missing.length > 0) {
    throw new Error(
      `No tower found for ${missing.map(({ name }) => name).join(", ")}`,
    );
  }

  const park = boxed(PARK);
  const trellis = boxed(TRELLIS);
  const { bridgeFootprint: underBridge, pools } = landmarks;
  const built = [...underBridge, ...pools];
  const trees = findTrees(grid, TREES, (x, y, at) => {
    return (
      rectHas(park, x, y) &&
      !rectHas(trellis, x, y) &&
      !built.some((plan) => polygonHas(plan, [x, y])) &&
      (labels[at] ?? -1) === -1 &&
      !waterways.some((water) => polygonHas(water, [x, y]))
    );
  });
  if (trees.length === 0) throw new Error("No trees found in the parks");
  trees.forEach((tree, i) => {
    layers.push(...canopyLayers(tree, LEAVES[i % LEAVES.length] ?? 0));
  });

  const groundExtent = { minX, minY, maxX, maxY };
  const { land, water } = partitionGround(groundExtent, waterways);
  const lawnOutlines = (
    await Promise.all(
      [
        { window: park, detail: undefined },
        { window: boxed(LAKESHORE), detail: LAKESHORE_DETAIL },
      ].map(({ window, detail }) =>
        surveyLawns({
          cacheDir,
          grid,
          park: window,
          detail,
          toMercator,
          year: IMAGERY_YEAR,
          state: IMAGERY_STATE,
          isOpenGround: (at) =>
            (labels[at] ?? -1) === -1 && grid.deck[at] === -Infinity,
        }),
      ),
    )
  ).flat();
  const { lawn, rest } = partitionLawn(land, lawnOutlines, underBridge, pools);
  layers.push(...landmarks.layers(MATERIAL));
  const roads = await readRoads(
    cacheDir,
    mapRect(groundExtent, toMercator),
    project,
  );
  const streets = roadSurfaces(
    paveRoads(rest, roads, groundExtent, {
      cells: groundSeen.besideRoads(roads, (x, y) => nearDeck(grid, x, y)),
      water,
    }),
    facades.materials,
    MATERIAL.ground,
  );
  layers.unshift(
    ...streets.layers,
    ...lawn.flatMap((polygon) => triangulateSurface(polygon, 0, MATERIAL.lawn)),
    ...pools.flatMap((polygon) =>
      triangulateSurface(polygon, 0, MATERIAL.granite),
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
      buildings: kept.length,
      roofs: roofs.length,
      trees: trees.length,
      clippedBuildings: buildings.filter(({ clipped }) => clipped).length,
      elevatedCells: segmentation.elevatedCells,
      roundRoofs,
      curvedTowers: [...curvedFound].sort(),
      droppedRegions: dropped,
      buildingsOnWater: buildings.length - ashore.length,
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
  const smoothing = [
    {
      includes: ({ material }: Layer) => facades.isWall(material),
      angleDegrees: WALL_CREASE_DEGREES,
    },
    {
      includes: ({ material }: Layer) => isLeaf(material),
      angleDegrees: LEAF_CREASE_DEGREES,
    },
    {
      includes: ({ material }: Layer) => material === MATERIAL.steel,
      angleDegrees: STEEL_CREASE_DEGREES,
    },
  ];
  const mesh = buildCitySceneMesh(
    facades.materials,
    placement,
    visibleLayers,
    smoothing,
    sceneTexture(facades.materials.length, visibleLayers, [
      facades.textureSource(),
      streets,
    ]),
  );
  await writeMeshFile(mesh, outputPath, MAX_CITY_BYTES);
};
