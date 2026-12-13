import { boundsCentre } from "./nyc-footprints";
import type { Point, Polygon, Projection } from "./nyc-geojson";
import { geoJsonFeatures, projectedPolygons } from "./nyc-geojson";
import { soupTriangle } from "./plateau-city";
import type { Layer } from "./plateau-mesh";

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

type Line = readonly [Point, Point];

const crossing = ([a, b]: Line, [c, d]: Line): Point => {
  const [rx, ry] = [b[0] - a[0], b[1] - a[1]];
  const [sx, sy] = [d[0] - c[0], d[1] - c[1]];
  const denominator = rx * sy - ry * sx;
  if (denominator === 0) throw new Error("Pyramid sides do not meet");
  const t = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / denominator;
  return [a[0] + t * rx, a[1] + t * ry];
};

// Extending the four longest edges drops the notches in a near-square footprint.
export const fourSides = (ring: readonly Point[]): Point[] => {
  if (ring.length < 4) throw new Error("A pyramid needs four sides");
  const sides = ring
    .map((from, order) => {
      const to = ring[(order + 1) % ring.length] ?? from;
      const line: Line = [from, to];
      return {
        line,
        order,
        size: Math.hypot(to[0] - from[0], to[1] - from[1]),
      };
    })
    .sort((a, b) => b.size - a.size)
    .slice(0, 4)
    .sort((a, b) => a.order - b.order);
  return sides.map(({ line }, i) =>
    crossing(sides[(i + 3) % 4]?.line ?? line, line),
  );
};

export const pyramidLayers = (
  corners: readonly Point[],
  base: number,
  apex: number,
  material: number,
): Layer[] => {
  const x = corners.reduce((sum, [px]) => sum + px, 0) / corners.length;
  const y = corners.reduce((sum, [, py]) => sum + py, 0) / corners.length;
  const vertices = [
    ...corners.flatMap(([px, py]) => [px, py, base]),
    x,
    y,
    apex,
  ];
  return corners.map((_, i) => ({
    material,
    triangle: soupTriangle(
      vertices,
      i,
      (i + 1) % corners.length,
      corners.length,
    ),
  }));
};
