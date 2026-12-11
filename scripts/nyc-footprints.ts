import proj4 from "proj4";

export type Point = readonly [number, number];
export type Polygon = readonly (readonly Point[])[];

export type Footprint = {
  readonly id: string;
  readonly polygons: readonly Polygon[];
  readonly centre: Point;
  readonly heightFeet: number | null;
  readonly elevationFeet: number | null;
};

export const METRES_PER_FOOT = 0.3048;
const METRES_PER_SURVEY_FOOT = 1200 / 3937;
const statePlane = proj4(
  "EPSG:4326",
  "+proj=lcc +lat_0=40.1666666666667 +lon_0=-74 +lat_1=41.0333333333333 +lat_2=40.6666666666667 +x_0=300000 +y_0=0 +datum=NAD83 +units=us-ft +no_defs",
);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const object = (value: unknown): Record<string, unknown> => {
  if (!isRecord(value)) throw new Error("Expected a GeoJSON object");
  return value;
};

const entries = (value: unknown): unknown[] => {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error("Expected a non-empty GeoJSON array");
  }
  return value;
};

const feet = (value: unknown): number | null => {
  if (value === null || value === undefined) return null;
  const number =
    typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  if (typeof number !== "number" || !Number.isFinite(number)) {
    throw new Error("Expected a numeric elevation or roof height");
  }
  return number;
};

const project = (position: unknown): Point => {
  const [lon, lat] = entries(position);
  if (
    typeof lon !== "number" ||
    typeof lat !== "number" ||
    !Number.isFinite(lon) ||
    !Number.isFinite(lat) ||
    Math.abs(lon) > 180 ||
    Math.abs(lat) >= 90
  ) {
    throw new Error("Invalid longitude or latitude");
  }
  const [x, y] = statePlane.forward<[number, number]>([lon, lat]);
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    throw new Error("Position could not be projected to State Plane");
  }
  return [x * METRES_PER_SURVEY_FOOT, y * METRES_PER_SURVEY_FOOT];
};

export const signedArea = (ring: readonly Point[]): number => {
  const [ox, oy] = ring[0] ?? [0, 0];
  return (
    ring.reduce((twiceArea, [x, y], i) => {
      const [nextX, nextY] = ring[(i + 1) % ring.length] ?? [x, y];
      return twiceArea + (x - ox) * (nextY - oy) - (y - oy) * (nextX - ox);
    }, 0) * 0.5
  );
};

const parseRing = (value: unknown, isShell: boolean): readonly Point[] => {
  const projected = entries(value).map(project);
  const first = projected[0];
  const last = projected.pop();
  if (first?.[0] !== last?.[0] || first?.[1] !== last?.[1]) {
    throw new Error("Footprint ring is not closed");
  }
  const ring = projected.filter(([x, y], i) => {
    const next = projected[(i + 1) % projected.length];
    return x !== next?.[0] || y !== next[1];
  });
  const area = signedArea(ring);
  if (ring.length < 3 || area === 0) {
    throw new Error(
      "Footprint ring needs three or more corners and non-zero area",
    );
  }
  return area > 0 === isShell ? ring : ring.reverse();
};

const parsePolygon = (value: unknown): Polygon =>
  entries(value).map((ring, i) => parseRing(ring, i === 0));

export const projectedPolygons = (value: unknown): Polygon[] => {
  const { type, coordinates } = object(value);
  switch (type) {
    case "Polygon":
      return [parsePolygon(coordinates)];
    case "MultiPolygon":
      return entries(coordinates).map(parsePolygon);
    default:
      throw new Error("Expected Polygon or MultiPolygon geometry");
  }
};

export const geoJsonFeatures = (source: unknown) => {
  const collection = object(source);
  if (collection["type"] !== "FeatureCollection") {
    throw new Error("Expected a GeoJSON FeatureCollection");
  }
  return entries(collection["features"]).map((entry, i) => {
    const { type, properties, geometry } = object(entry);
    if (type !== "Feature") {
      throw new Error(`Invalid GeoJSON feature at index ${String(i)}`);
    }
    return { properties: object(properties), geometry };
  });
};

const boundsCentre = (polygons: readonly Polygon[]): Point => {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [shell] of polygons) {
    for (const [x, y] of shell ?? []) {
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }
  return [(minX + maxX) / 2, (minY + maxY) / 2];
};

export const readFootprints = (source: unknown): Footprint[] => {
  return geoJsonFeatures(source).map(({ properties: props, geometry }, i) => {
    const id = String(props["doitt_id"]);
    if (!/^\d+$/.test(id)) {
      throw new Error(`Invalid or missing DOITT_ID at index ${String(i)}`);
    }
    try {
      const polygons = projectedPolygons(geometry);
      const heightFeet = feet(props["height_roof"]);
      if (heightFeet !== null && heightFeet < 0) {
        throw new Error("Roof height cannot be negative");
      }
      return {
        id,
        polygons,
        centre: boundsCentre(polygons),
        heightFeet,
        elevationFeet: feet(props["ground_elevation"]),
      };
    } catch (cause) {
      throw new Error(`Invalid footprint DOITT_ID ${id}`, { cause });
    }
  });
};
