import { boundsCentre } from "./nyc-footprints";
import type { Point, Polygon, Projection } from "./nyc-geojson";
import { geoJsonFeatures, projectedPolygons } from "./nyc-geojson";

export type Building = {
  readonly id: string;
  readonly polygons: readonly Polygon[];
  readonly centre: Point;
  readonly roofElevationMetres: number;
};

const elevation = (value: unknown): number => {
  const number =
    typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  if (typeof number !== "number" || !Number.isFinite(number)) {
    throw new Error("Expected a numeric median_1st_m");
  }
  return number;
};

export const readBuildings = (
  source: unknown,
  projection: Projection,
): Building[] => {
  const ids = new Set<string>();
  return geoJsonFeatures(source).map(({ properties, geometry }, i) => {
    const id = properties["sf16_bldgid"];
    if (typeof id !== "string" || id === "") {
      throw new Error(`Missing sf16_bldgid at index ${String(i)}`);
    }
    if (ids.has(id)) throw new Error(`Duplicate sf16_bldgid ${id}`);
    ids.add(id);
    try {
      const polygons = projectedPolygons(geometry, projection);
      return {
        id,
        polygons,
        centre: boundsCentre(polygons),
        roofElevationMetres: elevation(properties["median_1st_m"]),
      };
    } catch (cause) {
      throw new Error(`Invalid footprint sf16_bldgid ${id}`, { cause });
    }
  });
};

// Chosen empirically; see ADR 0006.
const LEAST_METRES = 8;
const STRETCH_OVER_METRES = 40;
const TALL_STRETCH = 1.45;
const CLEARANCE_METRES = 2;

/** Where a flat roof goes on drawn ground that differs from the surveyed one. */
export const roofElevation = ({
  lidarRoof,
  surveyedLow,
  low,
  high,
}: {
  readonly lidarRoof: number;
  readonly surveyedLow: number;
  readonly low: number;
  readonly high: number;
}): { readonly roof: number; readonly raised: number } => {
  const above = Math.max(LEAST_METRES, lidarRoof - surveyedLow);
  const wanted =
    low + (above > STRETCH_OVER_METRES ? above * TALL_STRETCH : above);
  const roof = Math.max(wanted, high + CLEARANCE_METRES);
  return { roof, raised: roof - wanted };
};
