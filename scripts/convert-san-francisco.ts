import { readFile } from "node:fs/promises";

import proj4 from "proj4";

import { assertCityTriangleBudget, MAX_CITY_BYTES } from "./city-mesh-budget";
import { writeMeshFile } from "./convert-obj";
import { extrudeFootprint } from "./nyc-extrusion";
import type { Point, Projection } from "./nyc-geojson";
import type { SoupTriangle } from "./plateau-city";
import { rectAround, rectHas } from "./plateau-city";
import type { Layer } from "./plateau-mesh";
import {
  buildCitySceneMesh,
  cityMaterial,
  survivesMeshStorage,
} from "./plateau-mesh";
import { hasHippedRoof, paintOf } from "./sf-appearance";
import { readBuildings, roofElevation } from "./sf-buildings";
import { dressingLayers } from "./sf-dressing";
import { readElevation } from "./sf-elevation-tiff";
import {
  ground,
  isBuildable,
  isClearOutline,
  SHORE_METRES,
} from "./sf-geography";
import { ALBEDOS, MATERIALS as M, PALETTE } from "./sf-paint";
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
          isClearOutline(
            (polygons[0]?.[0] ?? []).map(([px, py]): Point => [px - x, py - y]),
          ) &&
          (polygons[0]?.[0] ?? []).every(
            ([px, py]) => ground(raster, origin, [px - x, py - y]).height > 0,
          ))),
  );
  if (!buildings.some(({ id }) => id === TRANSAMERICA)) {
    throw new Error("The Transamerica Pyramid footprint is missing");
  }

  const layers: Layer[] = terrainLayers(terrain, M.ground)
    .filter(({ triangle: { corners: k } }) => Math.max(k[2], k[5], k[8]) > 0)
    .map((layer) => {
      const { corners: k } = layer.triangle;
      const i = Math.round((k[0] - terrain.west) / TERRAIN_SPACING);
      const j = Math.round((k[1] - terrain.south) / TERRAIN_SPACING);
      return parks.has(j * SCENE.size + i)
        ? { ...layer, material: M.park }
        : layer;
    });
  let raisedRoofs = 0;
  let largestRaise = 0;
  let lowest = Infinity;
  let highest = -Infinity;
  for (const { id, centre, polygons, roofElevationMetres } of buildings) {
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
            M.pyramid,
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
      const paint = paintOf(id, [centre[0] - x, centre[1] - y], roof - low);
      for (const polygon of polygons) {
        layers.push(
          ...extrudeFootprint(polygon, low, roof, paint.wall, paint.roof),
        );
        if (hasHippedRoof(id, roof - low, polygon)) {
          layers.push(
            ...pyramidLayers(polygon[0] ?? [], roof, roof + 9, paint.roof),
          );
        }
      }
    } catch (cause) {
      throw new Error(`Failed to build sf16_bldgid ${id}`, { cause });
    }
  }

  const surface = ([px, py]: Point) =>
    Math.max(SHORE_METRES, heightAt(terrain, x + px, y + py));
  layers.push(
    ...dressingLayers(surface, M).map((layer) => ({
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
  const materials = ALBEDOS.map(cityMaterial);
  materials[M.water] = {
    ...cityMaterial(PALETTE.water),
    surface: "water",
  };
  const mesh = buildCitySceneMesh(materials, placement, visibleLayers, [
    {
      includes: ({ material }) => material === M.ground || material === M.park,
    },
    { includes: (layer) => "rounded" in layer, angleDegrees: 60 },
  ]);
  await writeMeshFile(mesh, outputPath, MAX_CITY_BYTES);
};
