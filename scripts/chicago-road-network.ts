// Chicago's road centrelines, from the transportation service of The National Map.
import { createHash } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

import { tracedRoads } from "./chicago-traced-roads";
import { cachedDownload } from "./download-cache";
import type { Point, Projection } from "./nyc-geojson";
import { geoJsonFeatures } from "./nyc-geojson";
import type { Rect } from "./plateau-city";

const SERVICE =
  "https://carto.nationalmap.gov/arcgis/rest/services/transportation/MapServer";

export const ROAD_CLASS = {
  controlledAccess: 29,
  secondaryHighway: 30,
  connecting: 31,
  local: 32,
  ramp: 33,
} as const;
export type RoadClass = (typeof ROAD_CLASS)[keyof typeof ROAD_CLASS];

export type Road = {
  readonly street: string;
  readonly name: string;
  readonly roadClass: RoadClass;
  readonly line: readonly Point[];
  /** One of two carriageways drawn as separate lines. */
  readonly divided?: boolean;
};

// Curb to curb, in metres (docs/adr/0013).
const CLASS_WIDTHS = {
  [ROAD_CLASS.controlledAccess]: 16,
  [ROAD_CLASS.secondaryHighway]: 16,
  [ROAD_CLASS.connecting]: 14,
  [ROAD_CLASS.local]: 13,
  // Not measured: one lane and its shoulders.
  [ROAD_CLASS.ramp]: 7,
};
const STREET_WIDTHS: Readonly<Record<string, number>> = {
  "E Monroe St": 18,
  "E Jackson Dr": 21,
  "Jackson Dr": 21,
  "E Balbo Ave": 22,
  "Balbo Ave": 22,
  "S Columbus Dr": 28,
};
// A named width is the whole road's, so one carriageway of two keeps its class's.
export const roadWidth = ({ name, roadClass, divided }: Road): number =>
  (divided ? undefined : STREET_WIDTHS[name]) ?? CLASS_WIDTHS[roadClass];

const runsBeside = (road: Road, other: Road, within: number): boolean => {
  const half = Math.floor((road.line.length - 1) / 2);
  const [ax, ay] = road.line[half] ?? [0, 0];
  const [bx, by] = road.line[half + 1] ?? [ax, ay];
  const x = (ax + bx) / 2;
  const y = (ay + by) / 2;
  return other.line.slice(1).some(([dx, dy], i) => {
    const [cx, cy] = other.line[i] ?? [dx, dy];
    const length = Math.hypot(dx - cx, dy - cy);
    if (length === 0) return false;
    const along = ((x - cx) * (dx - cx) + (y - cy) * (dy - cy)) / length;
    const across =
      Math.abs((y - cy) * (dx - cx) - (x - cx) * (dy - cy)) / length;
    // A metre apart at least, so that a line's own next piece does not count.
    return along > 0 && along < length && across > 1 && across < within;
  });
};

export const markDivided = (roads: readonly Road[]): Road[] =>
  roads.map((road) => {
    const within = STREET_WIDTHS[road.name];
    return within !== undefined &&
      roads.some(
        (other) =>
          other !== road &&
          other.name === road.name &&
          runsBeside(road, other, within),
      )
      ? { ...road, divided: true }
      : road;
  });

export const streetOf = (name: string): string =>
  name.replace(/^(Upper )?([NSEW] )?/, "");

const linesOf = (geometry: unknown): unknown[] => {
  if (typeof geometry === "object" && geometry && "coordinates" in geometry) {
    const { coordinates } = geometry;
    if ("type" in geometry && Array.isArray(coordinates)) {
      if (geometry.type === "LineString") return [coordinates];
      if (geometry.type === "MultiLineString") return coordinates;
    }
  }
  throw new Error("A road is not a line");
};

const pointsOf = (line: unknown): (readonly [number, number])[] => {
  if (!Array.isArray(line)) throw new Error("A road is not a line");
  return line.map((point: unknown) => {
    const [x, y]: unknown[] = Array.isArray(point) ? point : [];
    if (typeof x !== "number" || typeof y !== "number") {
      throw new Error("A road point is not a pair of numbers");
    }
    return [x, y];
  });
};

export const parseRoads = (
  source: unknown,
  roadClass: RoadClass,
  project: Projection,
): Road[] => {
  if (
    typeof source === "object" &&
    source &&
    "exceededTransferLimit" in source
  ) {
    throw new Error("The road service truncated its answer");
  }
  return geoJsonFeatures(source).flatMap(({ properties, geometry }) => {
    const name = String(properties["name"] ?? "");
    // The lower decks run under the streets that are drawn.
    if (/\bLower\b/.test(name)) return [];
    return linesOf(geometry).map((line) => ({
      name,
      street: streetOf(name),
      roadClass,
      line: pointsOf(line).map(([lon, lat]) => project(lon, lat)),
    }));
  });
};

export const readRoads = async (
  cacheDir: string,
  { minX, minY, maxX, maxY }: Rect,
  project: Projection,
): Promise<Road[]> => {
  await mkdir(cacheDir, { recursive: true });
  const roads: Road[] = [];
  for (const roadClass of Object.values(ROAD_CLASS)) {
    const query = new URLSearchParams({
      where: "1=1",
      geometry: [minX, minY, maxX, maxY].join(","),
      geometryType: "esriGeometryEnvelope",
      inSR: "3857",
      spatialRel: "esriSpatialRelIntersects",
      outFields: "name",
      outSR: "4326",
      f: "geojson",
    });
    const url = `${SERVICE}/${String(roadClass)}/query?${query.toString()}`;
    const local = join(
      cacheDir,
      `roads_${createHash("sha256").update(url).digest("hex").slice(0, 16)}.json`,
    );
    const parse = (data: Uint8Array) =>
      parseRoads(
        JSON.parse(new TextDecoder().decode(data)),
        roadClass,
        project,
      );
    // The service reports errors with status 200, so check before caching.
    roads.push(...parse(await cachedDownload(url, local, parse)));
  }
  if (roads.length === 0) throw new Error("No roads found in the crop");
  return markDivided([...roads, ...tracedRoads(roads, project)]);
};
