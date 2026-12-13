import proj4 from "proj4";

export type Point = readonly [number, number];
export type Polygon = readonly (readonly Point[])[];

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

export type Projection = (lon: number, lat: number) => Point;

const toStatePlane: Projection = (lon, lat) => {
  const [x, y] = statePlane.forward<[number, number]>([lon, lat]);
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    throw new Error("Position could not be projected to State Plane");
  }
  return [x * METRES_PER_SURVEY_FOOT, y * METRES_PER_SURVEY_FOOT];
};

const project = (position: unknown, projection: Projection): Point => {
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
  return projection(lon, lat);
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

const parseRing = (
  value: unknown,
  isShell: boolean,
  projection: Projection,
): readonly Point[] => {
  const projected = entries(value).map((position) =>
    project(position, projection),
  );
  const first = projected[0];
  const last = projected.pop();
  if (first?.[0] !== last?.[0] || first?.[1] !== last?.[1]) {
    throw new Error("Polygon ring is not closed");
  }
  const ring = projected.filter(([x, y], i) => {
    const next = projected[(i + 1) % projected.length];
    return x !== next?.[0] || y !== next[1];
  });
  const area = signedArea(ring);
  if (ring.length < 3 || area === 0) {
    throw new Error(
      "Polygon ring needs three or more corners and non-zero area",
    );
  }
  return area > 0 === isShell ? ring : ring.reverse();
};

const parsePolygon = (value: unknown, projection: Projection): Polygon =>
  entries(value).map((ring, i) => parseRing(ring, i === 0, projection));

export const projectedPolygons = (
  value: unknown,
  projection: Projection = toStatePlane,
): Polygon[] => {
  const { type, coordinates } = object(value);
  switch (type) {
    case "Polygon":
      return [parsePolygon(coordinates, projection)];
    case "MultiPolygon":
      return entries(coordinates).map((polygon) =>
        parsePolygon(polygon, projection),
      );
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
