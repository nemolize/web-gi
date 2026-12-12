import type {
  MultiPolygon,
  Polygon as ClippingPolygon,
} from "polygon-clipping";
import polygonClipping from "polygon-clipping";

import type { Polygon } from "./nyc-geojson";
import { geoJsonFeatures, projectedPolygons } from "./nyc-geojson";
import type { Rect } from "./plateau-city";

const WATERWAYS = [
  "EAST CHANNEL",
  "EAST RIVER",
  "HUDSON RIVER",
  "NEWTOWN CREEK",
];

export const readWaterways = (source: unknown): Polygon[] => {
  const features = geoJsonFeatures(source);
  return WATERWAYS.flatMap((name) => {
    const parts = features.filter(
      ({ properties }) => properties["name"] === name,
    );
    if (parts.length === 0) throw new Error(`Missing waterway ${name}`);
    return parts.flatMap(({ properties, geometry }) => {
      try {
        return projectedPolygons(geometry);
      } catch (cause) {
        const sourceId = String(properties["source_id"] ?? "unknown");
        throw new Error(
          `Invalid Hydrography polygon for ${name} (source ID ${sourceId})`,
          {
            cause,
          },
        );
      }
    });
  });
};

export const partitionGround = (
  { minX, minY, maxX, maxY }: Rect,
  waterways: readonly Polygon[],
): { land: Polygon[]; water: Polygon[] } => {
  const width = maxX - minX;
  const height = maxY - minY;
  const ground: ClippingPolygon = [
    [
      [0, 0],
      [width, 0],
      [width, height],
      [0, height],
    ],
  ];
  const localWaterways: MultiPolygon = waterways.map((polygon) =>
    polygon.map((ring) => ring.map(([x, y]) => [x - minX, y - minY])),
  );
  const water = polygonClipping.intersection(ground, localWaterways);
  const land = polygonClipping.difference(ground, water);
  if (water.length === 0 || land.length === 0) {
    throw new Error(
      "Expected both land and water inside the New York ground extent",
    );
  }
  const toStatePlane = (polygons: MultiPolygon): Polygon[] =>
    polygons.map((polygon) =>
      polygon.map((ring) =>
        ring.slice(0, -1).map(([x, y]) => [x + minX, y + minY]),
      ),
    );
  return { land: toStatePlane(land), water: toStatePlane(water) };
};
