import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

import { vec3 } from "@/gi/math";
import { makeSceneMesh } from "@/gi/mesh";
import { encodeMesh } from "@/gi/mesh-file";
import { buildMeshScene, meshSceneFitsDevice } from "@/gi/scene";

import type { Piece, Placement, Rect, SoupTriangle } from "./plateau-city";
import {
  chooseBuildings,
  connectedPieces,
  parseObj,
  pieceTriangles,
  placePoint,
  rectAround,
  rectHas,
  trianglesWithin,
} from "./plateau-city";
import type { ByteSource, ZipEntry } from "./plateau-zip";
import { fileSource, httpSource, openZip, readEntry } from "./plateau-zip";

// Marunouchi building centre in EPSG:6677 (east, north) metres.
const STATION_X = -6091;
const STATION_Y = -35369;
const EXTENT_HALF_WIDTH = 500;
const STATION_BOX_HALF_X = 70;
const STATION_BOX_HALF_Y = 175;
const DEFAULT_DETAIL_HALF_WIDTH = EXTENT_HALF_WIDTH;
const ROOF_UP_THRESHOLD = 0.35;
const ROAD_LIFT_METRES = 0.15;
const MODEL_SPAN = 2;
const CENTRE = 0.5;
const GROUND_Y = 0.2;

const USAGE = `Convert the area around Tokyo Station from PLATEAU into the mesh file the renderer loads.

  node scripts/run-ts.mjs scripts/convert-tokyo-station.ts <13100_tokyo23-ku_2020_obj_3_op.zip path or URL> <out.wgmb> [detailHalfWidthMetres=${String(EXTENT_HALF_WIDTH)}]

Only the entries this scene needs are read from the archive (range requests when it is a URL).
Prints the manifest fields (bytes, sha256) to record next to the published URL.
3D city model of Tokyo 23 wards (Project PLATEAU), Ministry of Land, Infrastructure, Transport and Tourism.`;

export const MAX_TRIANGLES = 350_000;
export const MAX_BYTES = 35 * 1024 * 1024;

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
  centreXZ: CENTRE,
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

const buildingLayers = (
  lod1: readonly Piece[],
  lod2: readonly Piece[],
  extent: Rect,
  detail: Rect,
  station: Rect,
): Layer[] =>
  chooseBuildings(lod1, lod2, extent, detail).flatMap(({ piece }) => {
    const [cx, cy] = [
      (piece.min[0] + piece.max[0]) / 2,
      (piece.min[1] + piece.max[1]) / 2,
    ];
    const isStation = rectHas(station, cx, cy);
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

const lifted = (triangle: SoupTriangle, metres: number): SoupTriangle => {
  const [ax, ay, az, bx, by, bz, cx, cy, cz] = triangle.corners;
  return {
    corners: [ax, ay, az + metres, bx, by, bz + metres, cx, cy, cz + metres],
    up: triangle.up,
  };
};

const meshBytes = (layers: readonly Layer[]): Uint8Array => {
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
  console.info(
    `${String(layers.length)} triangles, BVH ${String(sceneMesh.bvh.nodeCount)} nodes in ${(sceneMesh.buildMs ?? 0).toFixed(0)} ms`,
  );
  return new Uint8Array(encodeMesh(sceneMesh));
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
  const detailRect = rectAround(STATION_X, STATION_Y, detailHalfWidth);
  const station = rectAround(
    STATION_X,
    STATION_Y,
    STATION_BOX_HALF_X,
    STATION_BOX_HALF_Y,
  );

  const lod1 = await readPieces(source, entries, 1);
  const lod2 = await readPieces(source, entries, 2);
  const buildings = buildingLayers(lod1, lod2, extent, detailRect, station);

  const ground: Layer[] = [];
  for (const tile of TILES) {
    const mesh = await readObjEntry(
      source,
      entries,
      `dem/${tile}_dem_6677.obj`,
    );
    for (const triangle of trianglesWithin(mesh, extent)) {
      ground.push({ material: GROUND, triangle });
    }
  }
  const roads = trianglesWithin(
    await readObjEntry(source, entries, `tran/${SECOND_MESH}_tran_6677.obj`),
    extent,
  ).map((triangle): Layer => ({
    material: ROAD,
    triangle: lifted(triangle, ROAD_LIFT_METRES),
  }));
  const bridges: Layer[] = [];
  for (const tile of TILES) {
    const mesh = await readObjEntry(
      source,
      entries,
      `brid/${tile}_brid_6677_obj/${tile}_brid_6677.obj`,
    );
    for (const triangle of trianglesWithin(mesh, extent)) {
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
  const bytes = meshBytes(layers);
  if (bytes.length > MAX_BYTES) {
    throw new Error(
      `Tokyo Station is ${String(bytes.length)} bytes, over the ${String(MAX_BYTES)} budget`,
    );
  }
  await mkdir(dirname(resolve(outPath)), { recursive: true });
  await writeFile(outPath, bytes);
  console.info(
    JSON.stringify(
      {
        bytes: bytes.length,
        sha256: createHash("sha256").update(bytes).digest("hex"),
        triangles: layers.length,
      },
      null,
      2,
    ),
  );
};
