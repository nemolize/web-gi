import type { Point, Polygon } from "./nyc-geojson";
import { geoJsonFeatures, projectedPolygons } from "./nyc-geojson";

export type Footprint = {
  readonly id: string;
  readonly polygons: readonly Polygon[];
  readonly centre: Point;
  readonly heightFeet: number | null;
  readonly elevationFeet: number | null;
};

export const METRES_PER_FOOT = 0.3048;

const feet = (value: unknown): number | null => {
  if (value === null || value === undefined) return null;
  const number =
    typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  if (typeof number !== "number" || !Number.isFinite(number)) {
    throw new Error("Expected a numeric elevation or roof height");
  }
  return number;
};

export const boundsCentre = (polygons: readonly Polygon[]): Point => {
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
