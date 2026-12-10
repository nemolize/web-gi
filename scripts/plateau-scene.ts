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
  withoutCoincidentTriangles,
} from "./plateau-city";
import type { ConvexOpening } from "./plateau-clip";
import { cutConvexOpening } from "./plateau-clip";
import { drapeTriangles, groundHeightField } from "./plateau-drape";
import {
  followingLoweredGround,
  lowerGroundAtFootings,
} from "./plateau-footing";
import { parseObj } from "./plateau-obj";
import type { ByteSource, ZipEntry } from "./plateau-zip";
import { fileSource, httpSource, openZip, readEntry } from "./plateau-zip";

type Rgb = readonly [number, number, number];

/** A box around the city centre whose buildings get their own wall and roof colours. */
export type Landmark = {
  readonly halfX: number;
  readonly halfY: number;
  /** A building in the box gets the landmark colours only when its bounding box covers at least this many square metres. */
  readonly minBboxM2: number;
  readonly wall: Rgb;
  readonly roof: Rgb;
};

export type PlateauCity = {
  readonly name: string;
  readonly script: string;
  readonly archive: string;
  /** City centre in EPSG:6677 (east, north) metres. */
  readonly centre: { readonly x: number; readonly y: number };
  readonly tiles: readonly string[];
  /** Tiles with bridge OBJs when the archive omits that layer for some tiles. */
  readonly bridgeTiles?: readonly string[];
  /** An opening in the source roads that exposes the terrain and bridges below. */
  readonly roadOpening?: ConvexOpening;
  readonly secondMesh: string;
  readonly landmark?: Landmark;
  /** LOD2 half width in metres when the command gives none; the default is the whole square. */
  readonly detailHalfWidth?: number;
};

const EXTENT_HALF_WIDTH = 500;
const BUILDING_OVERHANG_METRES = 100;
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

export const MAX_TRIANGLES = 350_000;
export const MAX_BYTES = 35 * 1024 * 1024;

const GROUND: Rgb = [0.36, 0.35, 0.32];
const ROAD: Rgb = [0.13, 0.13, 0.14];
const WALL: Rgb = [0.62, 0.6, 0.56];
const ROOF: Rgb = [0.36, 0.37, 0.4];
const BRIDGE: Rgb = [0.5, 0.5, 0.5];

type MaterialSlots = {
  readonly albedos: readonly Rgb[];
  readonly ground: number;
  readonly road: number;
  readonly wall: number;
  readonly roof: number;
  readonly landmarkWall: number;
  readonly landmarkRoof: number;
  readonly bridge: number;
};

/** Slot order is part of the published file's bytes: ground, road, wall, roof, landmark wall and roof, bridge. */
export const materialSlots = (
  landmark: Landmark | undefined,
): MaterialSlots => {
  const albedos: Rgb[] = [GROUND, ROAD, WALL, ROOF];
  const landmarkWall = albedos.length;
  if (landmark !== undefined) albedos.push(landmark.wall, landmark.roof);
  const bridge = albedos.length;
  albedos.push(BRIDGE);
  return {
    albedos,
    ground: 0,
    road: 1,
    wall: 2,
    roof: 3,
    landmarkWall,
    landmarkRoof: landmarkWall + 1,
    bridge,
  };
};

type LandmarkBox = { readonly box: Rect; readonly minBboxM2: number };

type Layer = { readonly material: number; readonly triangle: SoupTriangle };

const usage = (city: PlateauCity): string =>
  `Convert the area around ${city.name} from PLATEAU into the mesh file the renderer loads.

  node scripts/run-ts.mjs ${city.script} <${city.archive} path or URL> <out.wgmb> [detailHalfWidthMetres=${String(city.detailHalfWidth ?? DEFAULT_DETAIL_HALF_WIDTH)}]

Only the entries this scene needs are read from the archive (range requests when it is a URL).
Prints the manifest fields (bytes, sha256) to record next to the published URL.
3D city model of Tokyo 23 wards (Project PLATEAU), Ministry of Land, Infrastructure, Transport and Tourism.`;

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
  tiles: readonly string[],
  lod: 1 | 2,
): Promise<Piece[]> => {
  const pieces: Piece[] = [];
  for (const tile of tiles) {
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
  slots: MaterialSlots,
  chosen: readonly ChosenBuilding[],
  landmark: LandmarkBox | undefined,
): Layer[] =>
  chosen.flatMap(({ piece }) => {
    const isLandmark =
      landmark !== undefined &&
      isLargeInBox(piece, landmark.box, landmark.minBboxM2);
    return pieceTriangles(piece).map((triangle): Layer => {
      const roof = triangle.up > ROOF_UP_THRESHOLD;
      return {
        material: isLandmark
          ? roof
            ? slots.landmarkRoof
            : slots.landmarkWall
          : roof
            ? slots.roof
            : slots.wall,
        triangle,
      };
    });
  });

const buildSceneMesh = (
  slots: MaterialSlots,
  placement: Placement,
  layers: readonly Layer[],
): SceneMesh => {
  const positions = new Float32Array(layers.length * 9);
  const materialIds = new Uint32Array(layers.length);
  layers.forEach(({ material, triangle }, t) => {
    materialIds[t] = material;
    for (let corner = 0; corner < 3; corner++) {
      const [x, y, z] = placePoint(
        placement,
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
    materials: slots.albedos.map(([r, g, b]) => ({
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

export const convertPlateauCity = async (
  city: PlateauCity,
  args: readonly string[],
): Promise<void> => {
  const [location, outPath, detail] = args;
  if (location === undefined || outPath === undefined) {
    console.info(usage(city));
    return;
  }
  const detailHalfWidth =
    detail === undefined
      ? (city.detailHalfWidth ?? DEFAULT_DETAIL_HALF_WIDTH)
      : Number(detail);
  if (!Number.isFinite(detailHalfWidth) || detailHalfWidth < 0) {
    throw new Error(
      `Detail half width must be a number of metres, got ${String(detail)}`,
    );
  }
  const { x: centreX, y: centreY } = city.centre;
  const slots = materialSlots(city.landmark);
  const placement: Placement = {
    originX: centreX,
    originY: centreY,
    unitsPerMetre: MODEL_SPAN / (2 * EXTENT_HALF_WIDTH),
    groundY: GROUND_Y,
    centreXZ: MODEL_CENTRE_XZ,
  };
  const source = await openSource(location);
  const entries = await openZip(source);
  const extent = rectAround(centreX, centreY, EXTENT_HALF_WIDTH);
  const groundExtent = rectAround(
    centreX,
    centreY,
    EXTENT_HALF_WIDTH + BUILDING_OVERHANG_METRES,
  );
  const detailRect = rectAround(centreX, centreY, detailHalfWidth);
  const landmark: LandmarkBox | undefined =
    city.landmark === undefined
      ? undefined
      : {
          box: rectAround(
            centreX,
            centreY,
            city.landmark.halfX,
            city.landmark.halfY,
          ),
          minBboxM2: city.landmark.minBboxM2,
        };

  const lod1 = await readPieces(source, entries, city.tiles, 1);
  const lod2 = await readPieces(source, entries, city.tiles, 2);
  const chosen = chooseBuildings(lod1, lod2, extent, detailRect);
  const buildings = buildingLayers(slots, chosen, landmark);

  const dem: SoupTriangle[] = [];
  for (const tile of city.tiles) {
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
    material: slots.ground,
    triangle,
  }));
  const loweredHeight = groundHeightField(loweredDem);
  const drapedRoads = drapeTriangles(
    trianglesWithin(
      await readObjEntry(
        source,
        entries,
        `tran/${city.secondMesh}_tran_6677.obj`,
      ),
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
  );
  const opening = city.roadOpening;
  const roads = (
    opening === undefined
      ? drapedRoads
      : drapedRoads.flatMap((triangle) => cutConvexOpening(triangle, opening))
  ).map((triangle): Layer => ({ material: slots.road, triangle }));
  const bridges: Layer[] = [];
  for (const tile of city.bridgeTiles ?? city.tiles) {
    const mesh = await readObjEntry(
      source,
      entries,
      `brid/${tile}_brid_6677_obj/${tile}_brid_6677.obj`,
    );
    const deck = withoutCoincidentTriangles(
      trianglesWithin(mesh, groundExtent),
      buildings.map(({ triangle }) => triangle),
    );
    for (const triangle of deck) {
      bridges.push({ material: slots.bridge, triangle });
    }
  }
  console.info(
    `buildings ${String(buildings.length)}, ground ${String(ground.length)}, roads ${String(roads.length)}, bridges ${String(bridges.length)}`,
  );

  const layers = [...ground, ...roads, ...buildings, ...bridges];
  if (layers.length > MAX_TRIANGLES) {
    throw new Error(
      `${city.name} has ${String(layers.length)} triangles, over the ${String(MAX_TRIANGLES)} budget`,
    );
  }
  await writeMeshFile(
    buildSceneMesh(slots, placement, layers),
    outPath,
    MAX_BYTES,
  );
};
