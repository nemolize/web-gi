import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

import proj4 from "proj4";

import { cathedralDomeLayers, tvTowerLayers } from "./berlin-landmarks";
import { berlinStyle } from "./berlin-style";
import { readTrees, treeLayers } from "./berlin-trees";
import { assertCityTriangleBudget, MAX_CITY_BYTES } from "./city-mesh-budget";
import { groundAndWater, WATER_ALBEDO, waterMaterial } from "./city-water";
import type { CityBuilding } from "./citygml";
import { readCityGml } from "./citygml";
import { writeMeshFile } from "./convert-obj";
import { LEAF_CREASE_DEGREES } from "./crown-mesh";
import { triangulateFacet } from "./facet";
import type { Polygon, Projection } from "./nyc-geojson";
import { geoJsonFeatures, projectedPolygons } from "./nyc-geojson";
import { rectAround, rectHas } from "./plateau-city";
import type { Rgb } from "./plateau-mesh";
import {
  buildCitySceneMesh,
  cityMaterial,
  survivesMeshStorage,
} from "./plateau-mesh";
import { bufferSource, openZip, readEntry } from "./plateau-zip";
import type { TiledLayer } from "./roof-tiles";
import { tileRoofPolygon } from "./roof-tiles";

const NAME = "Berlin";
const TILES_URL = "https://gdi.berlin.de/data/a_lod2/atom";
const SRS = "urn:adv:crs:ETRS89_UTM33*DE_DHHN2016_NH";
// EPSG:25833 metres, between Museum Island and Alexanderplatz.
const CENTRE = { x: 391700, y: 5820100 };
const EXTENT_HALF_WIDTH = 1000;
const GROUND_HALF_WIDTH = EXTENT_HALF_WIDTH + 100;
const TILE_METRES = 1000;
const UNITS_PER_METRE = 0.001;
// Cut corners turn by 45°, which must stay a hard edge; the landmarks' curves
// turn by less from face to face, so they shade round at the same angle.
const CREASE_DEGREES = 40;

// LoD2 draws the TV Tower as a column as wide as its sphere, and the cathedral
// as a block with a flat roof (ADR 0007).
const TV_TOWER_ID = "DEBE01YYK0000B8a";
const CATHEDRAL_ID = "DEBE01YYK000000D";

const ROOF_ALBEDO: Rgb = [0.42, 0.27, 0.21];

const MATERIAL = {
  ground: 0,
  wall: 1,
  roof: 2,
  water: 3,
  towerConcrete: 4,
  towerSteel: 5,
  domeCopper: 6,
  gilt: 7,
  tiledRoof: 8,
} as const;
const ALBEDOS: Record<(typeof MATERIAL)[keyof typeof MATERIAL], Rgb> = {
  [MATERIAL.ground]: [0.25, 0.25, 0.24],
  [MATERIAL.wall]: [0.62, 0.57, 0.49],
  [MATERIAL.roof]: ROOF_ALBEDO,
  [MATERIAL.water]: WATER_ALBEDO,
  [MATERIAL.towerConcrete]: [0.55, 0.54, 0.52],
  [MATERIAL.towerSteel]: [0.42, 0.45, 0.49],
  [MATERIAL.domeCopper]: [0.19, 0.33, 0.28],
  [MATERIAL.gilt]: [0.6, 0.45, 0.15],
  [MATERIAL.tiledRoof]: ROOF_ALBEDO,
};

const SMOOTHED = new Set<number>([
  MATERIAL.wall,
  MATERIAL.towerConcrete,
  MATERIAL.towerSteel,
  MATERIAL.domeCopper,
  MATERIAL.gilt,
]);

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

export const groundedLayers = (building: CityBuilding): TiledLayer[] => {
  const { polygons } = building;
  const corners = polygons.flatMap(({ rings }) => rings.flat());
  const base = corners.reduce((low, [, , z]) => Math.min(low, z), Infinity);
  const [x0, y0] = footprintCentre(building);
  const anchor = [x0 - CENTRE.x, y0 - CENTRE.y] as const;
  return polygons.flatMap(({ surface, rings }) => {
    const local = rings.map((ring) =>
      ring.map(([x, y, z]) => [x - CENTRE.x, y - CENTRE.y, z - base] as const),
    );
    if (surface === "wall") return triangulateFacet(local, MATERIAL.wall);
    return tileRoofPolygon(
      triangulateFacet(local, MATERIAL.roof),
      local[0] ?? [],
      anchor,
      MATERIAL.tiledRoof,
    );
  });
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

export const buildingLayers = (building: CityBuilding): TiledLayer[] => {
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
  const [cacheDir, waterPath, outputPath, ...treePaths] = args;
  if (!cacheDir || !waterPath || !outputPath || treePaths.length === 0) {
    throw new Error(
      "Expected a download cache directory, the water GeoJSON path, a WGMB output path and the tree GeoJSON paths",
    );
  }
  const water: unknown = JSON.parse(await readFile(waterPath, "utf8"));
  const waterways = readWater(water);
  const trees = [];
  for (const path of treePaths) {
    const source: unknown = JSON.parse(await readFile(path, "utf8"));
    trees.push(...readTrees(source));
  }
  const style = berlinStyle(Object.keys(MATERIAL).length);

  const extent = rectAround(CENTRE.x, CENTRE.y, EXTENT_HALF_WIDTH);
  let { minX, minY, maxX, maxY } = rectAround(0, 0, GROUND_HALF_WIDTH);
  const ids = new Set<string>();
  const layers: TiledLayer[] = [];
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
      const [fx, fy] = footprintCentre(building);
      const built = style.building(
        buildingLayers(building),
        building.id,
        [fx - CENTRE.x, fy - CENTRE.y],
        { wall: MATERIAL.wall, roof: MATERIAL.roof, tiled: MATERIAL.tiledRoof },
      );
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

  const planted = trees.filter(({ x, y }) => rectHas(extent, x, y));
  planted.forEach((tree, i) => {
    const local = { ...tree, x: tree.x - CENTRE.x, y: tree.y - CENTRE.y };
    layers.push(...treeLayers(local, style.leaf(i)));
  });
  const groundLayers = groundAndWater(
    { minX, minY, maxX, maxY },
    waterways,
    0,
    MATERIAL,
  );
  const placement = {
    originX: 0,
    originY: 0,
    unitsPerMetre: UNITS_PER_METRE,
    groundY: 0.2,
    centreXZ: 0.5,
  };
  const all: TiledLayer[] = [...groundLayers, ...layers];
  const visible = all.filter(({ triangle }) =>
    survivesMeshStorage(triangle, placement),
  );
  console.log(
    JSON.stringify({
      tiles: tiles.length,
      buildings: kept,
      trees: planted.length,
      collapsedTriangles: all.length - visible.length,
      waterTriangles: visible.filter(
        ({ material }) => material === MATERIAL.water,
      ).length,
      triangles: visible.length,
    }),
  );
  assertCityTriangleBudget(NAME, visible.length);
  const plain = Object.values(ALBEDOS).map(cityMaterial);
  plain[MATERIAL.water] = waterMaterial();
  const { materials, texture } = style.paint(plain, visible);
  const mesh = buildCitySceneMesh(
    materials,
    placement,
    visible,
    [
      {
        includes: ({ material }) =>
          SMOOTHED.has(material) || style.isWall(material),
        angleDegrees: CREASE_DEGREES,
      },
      {
        includes: ({ material }) => style.isLeaf(material),
        angleDegrees: LEAF_CREASE_DEGREES,
      },
    ],
    texture,
  );
  await writeMeshFile(mesh, outputPath, MAX_CITY_BYTES);
};
