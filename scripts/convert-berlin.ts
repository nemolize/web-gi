import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

import proj4 from "proj4";

import { cathedralDomeLayers, tvTowerLayers } from "./berlin-landmarks";
import { assertCityTriangleBudget, MAX_CITY_BYTES } from "./city-mesh-budget";
import type { CityBuilding } from "./citygml";
import { readCityGml } from "./citygml";
import { writeMeshFile } from "./convert-obj";
import { triangulateFacet } from "./facet";
import { triangulateSurface } from "./nyc-extrusion";
import type { Polygon, Projection } from "./nyc-geojson";
import { geoJsonFeatures, projectedPolygons } from "./nyc-geojson";
import { partitionGround } from "./nyc-water";
import { rectAround, rectHas } from "./plateau-city";
import type { Layer, Rgb } from "./plateau-mesh";
import {
  buildCitySceneMesh,
  cityMaterial,
  survivesMeshStorage,
} from "./plateau-mesh";
import { bufferSource, openZip, readEntry } from "./plateau-zip";

const NAME = "Berlin";
const TILES_URL = "https://gdi.berlin.de/data/a_lod2/atom";
const SRS = "urn:adv:crs:ETRS89_UTM33*DE_DHHN2016_NH";
// EPSG:25833 metres, between Museum Island and Alexanderplatz.
const CENTRE = { x: 391700, y: 5820100 };
const EXTENT_HALF_WIDTH = 1000;
const GROUND_HALF_WIDTH = EXTENT_HALF_WIDTH + 100;
const TILE_METRES = 1000;
const UNITS_PER_METRE = 0.001;
// Cut corners turn by 45°, which must stay a hard edge.
const WALL_CREASE_DEGREES = 40;

// LoD2 draws the TV Tower as a column as wide as its sphere, and the cathedral
// as a block with a flat roof (ADR 0006).
const TV_TOWER_ID = "DEBE01YYK0000B8a";
const CATHEDRAL_ID = "DEBE01YYK000000D";

const MATERIAL = {
  ground: 0,
  wall: 1,
  roof: 2,
  water: 3,
  towerConcrete: 4,
  towerSteel: 5,
  domeCopper: 6,
  gilt: 7,
} as const;
const ALBEDOS: Record<(typeof MATERIAL)[keyof typeof MATERIAL], Rgb> = {
  [MATERIAL.ground]: [0.25, 0.25, 0.24],
  [MATERIAL.wall]: [0.62, 0.57, 0.49],
  [MATERIAL.roof]: [0.42, 0.27, 0.21],
  [MATERIAL.water]: [0.0336, 0.0462, 0.0399],
  [MATERIAL.towerConcrete]: [0.55, 0.54, 0.52],
  [MATERIAL.towerSteel]: [0.42, 0.45, 0.49],
  [MATERIAL.domeCopper]: [0.19, 0.33, 0.28],
  [MATERIAL.gilt]: [0.6, 0.45, 0.15],
};

const utm = proj4(
  "EPSG:4326",
  "+proj=utm +zone=33 +ellps=GRS80 +units=m +no_defs",
);
const project: Projection = (lon, lat) => {
  const [x, y] = utm.forward<[number, number]>([lon, lat]);
  return [x - CENTRE.x, y - CENTRE.y];
};

/** The 1 km LoD2 tiles covering a square, named by their south-west corner. */
export const tileNames = (
  x: number,
  y: number,
  halfWidth: number,
): string[] => {
  const span = (centre: number) => {
    const first = Math.floor((centre - halfWidth) / TILE_METRES);
    const last = Math.floor((centre + halfWidth) / TILE_METRES);
    return Array.from({ length: last - first + 1 }, (_, i) => first + i);
  };
  return span(x).flatMap((east) =>
    span(y).map((north) => `LoD2_${String(east)}_${String(north)}`),
  );
};

export const readTile = async (
  cacheDir: string,
  name: string,
): Promise<Buffer> => {
  const path = join(cacheDir, `${name}.zip`);
  try {
    return await readFile(path);
  } catch (error) {
    const absent =
      error instanceof Error && "code" in error && error.code === "ENOENT";
    if (!absent) throw error;
  }
  const url = `${TILES_URL}/${name}.zip`;
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`${url} answered ${String(response.status)}`);
  }
  const bytes = Buffer.from(await response.arrayBuffer());
  await mkdir(cacheDir, { recursive: true });
  await writeFile(`${path}.part`, bytes);
  await rename(`${path}.part`, path);
  return bytes;
};

const tileXml = async (zip: Buffer, name: string): Promise<string> => {
  const source = bufferSource(zip);
  const entries = await openZip(source);
  const [entry, ...rest] = entries.filter((e) => e.name.endsWith(".xml"));
  if (entry === undefined || rest.length > 0) {
    throw new Error(`Expected one CityGML file in ${name}`);
  }
  return (await readEntry(source, entry)).toString("utf8");
};

export const groundedLayers = ({ polygons }: CityBuilding): Layer[] => {
  const corners = polygons.flatMap(({ rings }) => rings.flat());
  const base = corners.reduce((low, [, , z]) => Math.min(low, z), Infinity);
  return polygons.flatMap(({ surface, rings }) =>
    triangulateFacet(
      rings.map((ring) =>
        ring.map(([x, y, z]) => [x - CENTRE.x, y - CENTRE.y, z - base]),
      ),
      surface === "roof" ? MATERIAL.roof : MATERIAL.wall,
    ),
  );
};

export const footprintCentre = ({
  polygons,
}: CityBuilding): readonly [number, number] => {
  let [west, south, east, north] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { rings } of polygons) {
    for (const [x, y] of rings[0] ?? []) {
      west = Math.min(west, x);
      south = Math.min(south, y);
      east = Math.max(east, x);
      north = Math.max(north, y);
    }
  }
  return [(west + east) / 2, (south + north) / 2];
};

export const buildingLayers = (building: CityBuilding): Layer[] => {
  const [x, y] = footprintCentre(building);
  const at = [x - CENTRE.x, y - CENTRE.y] as const;
  if (building.id === TV_TOWER_ID) {
    return tvTowerLayers(at, MATERIAL.towerConcrete, MATERIAL.towerSteel);
  }
  const layers = groundedLayers(building);
  if (building.id !== CATHEDRAL_ID) return layers;
  const roof = layers.reduce(
    (top, { triangle: { corners } }) =>
      Math.max(top, corners[2], corners[5], corners[8]),
    0,
  );
  return layers.concat(
    cathedralDomeLayers(
      at,
      roof,
      MATERIAL.wall,
      MATERIAL.domeCopper,
      MATERIAL.gilt,
    ),
  );
};

export const readWater = (source: unknown): Polygon[] => {
  const features = geoJsonFeatures(source);
  const matched =
    typeof source === "object" && source !== null && "numberMatched" in source
      ? source.numberMatched
      : undefined;
  if (matched !== features.length) {
    throw new Error(
      `The water query returned ${String(features.length)} of ${String(matched)} features`,
    );
  }
  return features.flatMap(({ geometry }) =>
    projectedPolygons(geometry, project),
  );
};

export const main = async (args: readonly string[]): Promise<void> => {
  const [cacheDir, waterPath, outputPath] = args;
  if (!cacheDir || !waterPath || !outputPath) {
    throw new Error(
      "Expected a download cache directory, the water GeoJSON path and a WGMB output path",
    );
  }
  const water: unknown = JSON.parse(await readFile(waterPath, "utf8"));
  const waterways = readWater(water);

  const extent = rectAround(CENTRE.x, CENTRE.y, EXTENT_HALF_WIDTH);
  let { minX, minY, maxX, maxY } = rectAround(0, 0, GROUND_HALF_WIDTH);
  const ids = new Set<string>();
  const layers: Layer[] = [];
  let kept = 0;
  const found = new Set<string>();
  const tiles = tileNames(CENTRE.x, CENTRE.y, GROUND_HALF_WIDTH);
  for (const name of tiles) {
    const xml = await tileXml(await readTile(cacheDir, name), name);
    for (const building of readCityGml(xml, SRS)) {
      if (ids.has(building.id)) {
        throw new Error(`Duplicate building ${building.id}`);
      }
      ids.add(building.id);
      if (!rectHas(extent, ...footprintCentre(building))) continue;
      kept++;
      const built = buildingLayers(building);
      found.add(building.id);
      for (const layer of built) {
        const { corners } = layer.triangle;
        for (let i = 0; i < 9; i += 3) {
          minX = Math.min(minX, corners[i] ?? 0);
          maxX = Math.max(maxX, corners[i] ?? 0);
          minY = Math.min(minY, corners[i + 1] ?? 0);
          maxY = Math.max(maxY, corners[i + 1] ?? 0);
        }
        layers.push(layer);
      }
    }
  }

  for (const id of [TV_TOWER_ID, CATHEDRAL_ID]) {
    if (!found.has(id)) throw new Error(`No building ${id} in the crop`);
  }

  const ground = partitionGround({ minX, minY, maxX, maxY }, waterways);
  const groundLayers = [
    ...ground.land.flatMap((polygon) =>
      triangulateSurface(polygon, 0, MATERIAL.ground),
    ),
    ...ground.water.flatMap((polygon) =>
      triangulateSurface(polygon, 0, MATERIAL.water),
    ),
  ];
  const placement = {
    originX: 0,
    originY: 0,
    unitsPerMetre: UNITS_PER_METRE,
    groundY: 0.2,
    centreXZ: 0.5,
  };
  const all = groundLayers.concat(layers);
  const visible = all.filter(({ triangle }) =>
    survivesMeshStorage(triangle, placement),
  );
  console.log(
    JSON.stringify({
      tiles: tiles.length,
      buildings: kept,
      collapsedTriangles: all.length - visible.length,
      waterTriangles: visible.filter(
        ({ material }) => material === MATERIAL.water,
      ).length,
      triangles: visible.length,
    }),
  );
  assertCityTriangleBudget(NAME, visible.length);
  const materials = Object.values(ALBEDOS).map(cityMaterial);
  materials[MATERIAL.water] = {
    ...cityMaterial(ALBEDOS[MATERIAL.water]),
    surface: "water",
  };
  const mesh = buildCitySceneMesh(materials, placement, visible, [
    {
      includes: ({ material }) =>
        material !== MATERIAL.ground &&
        material !== MATERIAL.roof &&
        material !== MATERIAL.water,
      angleDegrees: WALL_CREASE_DEGREES,
    },
  ]);
  await writeMeshFile(mesh, outputPath, MAX_CITY_BYTES);
};
