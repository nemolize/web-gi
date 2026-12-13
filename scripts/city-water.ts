import type { MeshMaterial } from "@/gi/mesh";

import { triangulateSurface } from "./nyc-extrusion";
import type { Polygon } from "./nyc-geojson";
import { partitionGround } from "./nyc-water";
import type { Rect } from "./plateau-city";
import type { Layer, Rgb } from "./plateau-mesh";
import { cityMaterial } from "./plateau-mesh";

export const WATER_ALBEDO: Rgb = [0.0336, 0.0462, 0.0399];

export const waterMaterial = (): MeshMaterial => ({
  ...cityMaterial(WATER_ALBEDO),
  surface: "water",
});

export const groundAndWater = (
  extent: Rect,
  waterways: readonly Polygon[],
  elevation: number,
  materials: { readonly ground: number; readonly water: number },
): Layer[] => {
  const { land, water } = partitionGround(extent, waterways);
  return [
    ...land.flatMap((polygon) =>
      triangulateSurface(polygon, elevation, materials.ground),
    ),
    ...water.flatMap((polygon) =>
      triangulateSurface(polygon, elevation, materials.water),
    ),
  ];
};
