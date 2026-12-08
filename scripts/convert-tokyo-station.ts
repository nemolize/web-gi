import { vec3 } from "@/gi/math";
import type { SceneMesh } from "@/gi/mesh";
import { makeSceneMesh } from "@/gi/mesh";
import { buildMeshScene, meshSceneFitsDevice } from "@/gi/scene";

import { writeMeshFile } from "./convert-obj";
import type {
  ChosenBuilding,
  Piece,
  Placement,
  Rect,
  SoupTriangle,
} from "./plateau-city";
import {
  chooseBuildings,
  connectedPieces,
  isLargeInBox,
  pieceTriangles,
  placePoint,
  rectAround,
  trianglesWithin,
} from "./plateau-city";
import { drapeTriangles, groundHeightField } from "./plateau-drape";
import {
  followingLoweredGround,
  lowerGroundAtFootings,
} from "./plateau-footing";
import { parseObj } from "./plateau-obj";
import type { ByteSource, ZipEntry } from "./plateau-zip";
import { fileSource, httpSource, openZip, readEntry } from "./plateau-zip";

// Marunouchi building centre in EPSG:6677 (east, north) metres.
const STATION_X = -6091;
const STATION_Y = -35369;
const EXTENT_HALF_WIDTH = 500;
const BUILDING_OVERHANG_METRES = 100;
const STATION_BOX_HALF_X = 70;
const STATION_BOX_HALF_Y = 175;
// Chosen empirically, no fixed source: of 15 pieces in the box, 3 have a bounding
// box over 7,000 m2 and the rest under 2,500 m2.
const STATION_MIN_BBOX_M2 = 5_000;
const DEFAULT_DETAIL_HALF_WIDTH = EXTENT_HALF_WIDTH;
const ROOF_UP_THRESHOLD = 0.35;
const ROAD_LIFT_METRES = 0.15;
const ROAD_MIN_EDGE_METRES = 3;
// Chosen empirically, no fixed source.
const FOOTING_MARGIN_METRES = 6;
const FOOTING_MAX_DROP_METRES = 2;
const DECK_CLEARANCE_METRES = 1;
const MODEL_SPAN = 2;
const MODEL_CENTRE_XZ = 0.5;
const GROUND_Y = 0.2;

const USAGE = `Convert the area around Tokyo Station from PLATEAU into the mesh file the renderer loads.

  node scripts/run-ts.mjs scripts/convert-tokyo-station.ts <13100_tokyo23-ku_2020_obj_3_op.zip path or URL> <out.wgmb> [detailHalfWidthMetres=${String(EXTENT_HALF_WIDTH)}]

Only the entries this scene needs are read from the archive (range requests when it is a URL).
Prints the manifest fields (bytes, sha256) to record next to the published URL.
3D city model of Tokyo 23 wards (Project PLATEAU), Ministry of Land, Infrastructure, Transport and Tourism.`;

const MAX_TRIANGLES = 350_000;
const MAX_BYTES = 35 * 1024 * 1024;

const TILES = ["53394610", "53394611", "53394620", "53394621"] as const;
const SECOND_MESH = "533946";

const MATERIALS = [
  { name: "ground", albedo: [0.36, 0.35, 0.32] },
  { name: "road", albedo: [0.13, 0.13, 0.14] },
  { name: "wall", albedo: [0.62, 0.6, 0.56] },
  { name: "roof", albedo: [0.36, 0.37, 0.4] },
  { name: "station wall", albedo: [0.55, 0.24, 0.18] },
  { name: "station roof", albedo: [0.27, 0.3, 0.32] },
  { name: "bridge", albedo: [0.5, 0.5, 0.5] },
] as const;
const [GROUND, ROAD, WALL, ROOF, STATION_WALL, STATION_ROOF, BRIDGE] = [
  0, 1, 2, 3, 4, 5, 6,
] as const;

const PLACEMENT: Placement = {
  originX: STATION_X,
  originY: STATION_Y,
  unitsPerMetre: MODEL_SPAN / (2 * EXTENT_HALF_WIDTH),
  groundY: GROUND_Y,
  centreXZ: MODEL_CENTRE_XZ,
};

type Layer = { readonly material: number; readonly triangle: SoupTriangle };

const openSource = (location: string): Promise<ByteSource> =>
  /^https?:\/\//.test(location) ? httpSource(location) : fileSource(location);

const entryNamed = (entries: readonly ZipEntry[], suffix: string): ZipEntry => {
  const matches = entries.filter(({ name }) => name.endsWith(`/${suffix}`));
  const [only] = matches;
  if (only === undefined || matches.length !== 1) {
    throw new Error(
      `Expected one archive entry ending in ${suffix}, found ${String(matches.length)}`,
    );
  }
  return only;
};

const readObjEntry = async (
  source: ByteSource,
  entries: readonly ZipEntry[],
  suffix: string,
): Promise<ReturnType<typeof parseObj>> =>
  parseObj(
    (await readEntry(source, entryNamed(entries, suffix))).toString("latin1"),
  );

const readPieces = async (
  source: ByteSource,
  entries: readonly ZipEntry[],
  lod: 1 | 2,
): Promise<Piece[]> => {
  const pieces: Piece[] = [];
  for (const tile of TILES) {
    const mesh = await readObjEntry(
      source,
      entries,
      `bldg/lod${String(lod)}/${tile}_bldg_6677_obj/${tile}_bldg_6677.obj`,
    );
    pieces.push(...connectedPieces(mesh));
  }
  return pieces;
};

export const buildingLayers = (
  chosen: readonly ChosenBuilding[],
  station: Rect,
): Layer[] =>
  chosen.flatMap(({ piece }) => {
    const isStation = isLargeInBox(piece, station, STATION_MIN_BBOX_M2);
    return pieceTriangles(piece).map((triangle): Layer => {
      const roof = triangle.up > ROOF_UP_THRESHOLD;
      return {
        material: isStation
          ? roof
            ? STATION_ROOF
            : STATION_WALL
          : roof
            ? ROOF
            : WALL,
        triangle,
      };
    });
  });

const buildSceneMesh = (layers: readonly Layer[]): SceneMesh => {
  const positions = new Float32Array(layers.length * 9);
  const materialIds = new Uint32Array(layers.length);
  layers.forEach(({ material, triangle }, t) => {
    materialIds[t] = material;
    for (let corner = 0; corner < 3; corner++) {
      const [x, y, z] = placePoint(
        PLACEMENT,
        triangle.corners[corner * 3] ?? 0,
        triangle.corners[corner * 3 + 1] ?? 0,
        triangle.corners[corner * 3 + 2] ?? 0,
      );
      positions.set([x, y, z], t * 9 + corner * 3);
    }
  });
  const sceneMesh = makeSceneMesh({
    positions,
    materialIds,
    materials: MATERIALS.map(({ albedo: [r, g, b] }) => ({
      albedo: vec3(r, g, b),
      emission: vec3(0, 0, 0),
    })),
  });
  const MiB = 1024 * 1024;
  const limitError = meshSceneFitsDevice(buildMeshScene(sceneMesh), {
    maxStorageBufferBindingSize: 128 * MiB,
    maxBufferSize: 256 * MiB,
  });
  if (limitError !== null) throw new Error(limitError);
  return sceneMesh;
};

export const main = async (args: readonly string[]): Promise<void> => {
  const [location, outPath, detail] = args;
  if (location === undefined || outPath === undefined) {
    console.info(USAGE);
    return;
  }
  const detailHalfWidth =
    detail === undefined ? DEFAULT_DETAIL_HALF_WIDTH : Number(detail);
  if (!Number.isFinite(detailHalfWidth) || detailHalfWidth < 0) {
    throw new Error(
      `Detail half width must be a number of metres, got ${String(detail)}`,
    );
  }
  const source = await openSource(location);
  const entries = await openZip(source);
  const extent = rectAround(STATION_X, STATION_Y, EXTENT_HALF_WIDTH);
  const groundExtent = rectAround(
    STATION_X,
    STATION_Y,
    EXTENT_HALF_WIDTH + BUILDING_OVERHANG_METRES,
  );
  const detailRect = rectAround(STATION_X, STATION_Y, detailHalfWidth);
  const station = rectAround(
    STATION_X,
    STATION_Y,
    STATION_BOX_HALF_X,
    STATION_BOX_HALF_Y,
  );

  const lod1 = await readPieces(source, entries, 1);
  const lod2 = await readPieces(source, entries, 2);
  const chosen = chooseBuildings(lod1, lod2, extent, detailRect);
  const buildings = buildingLayers(chosen, station);

  const dem: SoupTriangle[] = [];
  for (const tile of TILES) {
    const mesh = await readObjEntry(
      source,
      entries,
      `dem/${tile}_dem_6677.obj`,
    );
    dem.push(...trianglesWithin(mesh, groundExtent));
  }
  const loweredDem = lowerGroundAtFootings(
    dem,
    chosen.map(({ piece }) => piece),
    FOOTING_MARGIN_METRES,
    FOOTING_MAX_DROP_METRES,
  );
  const ground = loweredDem.map((triangle): Layer => ({
    material: GROUND,
    triangle,
  }));
  const loweredHeight = groundHeightField(loweredDem);
  const roads = drapeTriangles(
    trianglesWithin(
      await readObjEntry(source, entries, `tran/${SECOND_MESH}_tran_6677.obj`),
      groundExtent,
    ),
    loweredHeight,
    ROAD_LIFT_METRES,
    ROAD_MIN_EDGE_METRES,
    followingLoweredGround(
      groundHeightField(dem),
      loweredHeight,
      DECK_CLEARANCE_METRES,
    ),
  ).map((triangle): Layer => ({ material: ROAD, triangle }));
  const bridges: Layer[] = [];
  for (const tile of TILES) {
    const mesh = await readObjEntry(
      source,
      entries,
      `brid/${tile}_brid_6677_obj/${tile}_brid_6677.obj`,
    );
    for (const triangle of trianglesWithin(mesh, groundExtent)) {
      bridges.push({ material: BRIDGE, triangle });
    }
  }
  console.info(
    `buildings ${String(buildings.length)}, ground ${String(ground.length)}, roads ${String(roads.length)}, bridges ${String(bridges.length)}`,
  );

  const layers = [...ground, ...roads, ...buildings, ...bridges];
  if (layers.length > MAX_TRIANGLES) {
    throw new Error(
      `Tokyo Station has ${String(layers.length)} triangles, over the ${String(MAX_TRIANGLES)} budget`,
    );
  }
  await writeMeshFile(buildSceneMesh(layers), outPath, MAX_BYTES);
};
