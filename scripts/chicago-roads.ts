// Splits Chicago's paving into sidewalk, asphalt and road markings.
import type { Polygon as Shape } from "polygon-clipping";
import polygonClipping from "polygon-clipping";

import { vec3 } from "@/gi/math";
import type { MeshMaterial } from "@/gi/mesh";
import type { SourceImage } from "@/gi/mesh-atlas";

import type { TextureSource, Uv } from "./chicago-atlas";
import { chainRoads } from "./chicago-road-chains";
import type { Segment } from "./chicago-road-geometry";
import {
  boxed,
  despiked,
  difference,
  disc,
  near,
  openRings,
  segmentsOf,
  snapped,
  strip,
  toShape,
} from "./chicago-road-geometry";
import type { Marking } from "./chicago-road-markings";
import { CROSSWALK, roadMarkings } from "./chicago-road-markings";
import type { Road } from "./chicago-road-network";
import {
  ASPHALT_ALBEDO,
  crosswalkImage,
  laneImage,
  PAINT_ALBEDO,
} from "./chicago-road-paint";
import { triangulateSurface, UNCOVERED } from "./nyc-extrusion";
import type { Polygon } from "./nyc-geojson";
import type { Rect } from "./plateau-city";
import type { Layer } from "./plateau-mesh";

const BEND = Math.cos((10 * Math.PI) / 180);
const TILE_METRES = 500;

// A turn sharper than 10° leaves a notch outside the two strips.
const roadShapes = (segments: readonly Segment[]): Shape[] => [
  ...segments.map((s) => strip(s, 0, s.length, s.width)),
  ...segments.flatMap(({ road, a, unit: [ux, uy], width }, i) => {
    const previous = segments[i - 1];
    return previous?.road === road &&
      previous.unit[0] * ux + previous.unit[1] * uy < BEND
      ? [disc(a, width / 2)]
      : [];
  }),
];

export type PavedRoads = {
  readonly sidewalk: Polygon[];
  readonly asphalt: Polygon[];
  readonly markings: Marking[];
};

/** `paved` is cut into tiles, which keeps each surface small to triangulate. */
export const paveRoads = (
  paved: readonly Polygon[],
  roads: readonly Road[],
  extent: Rect,
): PavedRoads => {
  const surfaces = paved.map((polygon) => {
    const shape = toShape(polygon);
    return boxed(shape, shape);
  });
  const chains = chainRoads(roads);
  const asphaltShapes = roadShapes(chains.flatMap(segmentsOf)).map((shape) =>
    boxed(shape, shape),
  );
  const markings = roadMarkings(chains).map((marking) => {
    const shape = toShape(marking.polygon);
    return boxed({ marking, shape }, shape);
  });
  const found: PavedRoads = { sidewalk: [], asphalt: [], markings: [] };
  for (let minY = extent.minY; minY < extent.maxY; minY += TILE_METRES) {
    for (let minX = extent.minX; minX < extent.maxX; minX += TILE_METRES) {
      const maxX = Math.min(extent.maxX, minX + TILE_METRES);
      const maxY = Math.min(extent.maxY, minY + TILE_METRES);
      const bounds = { minX, minY, maxX, maxY };
      const tile: Shape = [
        [
          snapped(minX, minY),
          snapped(maxX, minY),
          snapped(maxX, maxY),
          snapped(minX, maxY),
        ],
      ];
      const [first, ...rest] = near(surfaces, bounds);
      if (!first) continue;
      const ground = polygonClipping.intersection(
        tile,
        polygonClipping.union(first, ...rest),
      );
      if (ground.length === 0) continue;
      const sidewalk = difference(ground, near(asphaltShapes, bounds));
      found.sidewalk.push(...openRings(sidewalk));
      const asphalt = sidewalk.length ? difference(ground, [sidewalk]) : ground;
      if (asphalt.length === 0) continue;
      const cuts: Shape[] = [];
      for (const { marking, shape } of near(markings, bounds)) {
        const inside = polygonClipping.intersection(asphalt, shape);
        for (const polygon of openRings(inside)) {
          found.markings.push({ ...marking, polygon });
        }
        if (inside.length > 0) cuts.push(shape);
      }
      found.asphalt.push(
        ...openRings(cuts.length ? difference(asphalt, cuts) : asphalt),
      );
    }
  }
  return found;
};

const grey = (albedo: number): MeshMaterial => ({
  albedo: vec3(albedo, albedo, albedo),
  emission: vec3(0, 0, 0),
});

/**
 * Appends the road materials to `materials`.
 */
export const roadSurfaces = (
  { sidewalk, asphalt, markings }: PavedRoads,
  materials: MeshMaterial[],
  sidewalkMaterial: number,
): TextureSource & { readonly layers: Layer[] } => {
  const images = new Map<number, SourceImage>();
  const uvs = new Map<Layer, Uv>();
  const asphaltMaterial = materials.push(grey(ASPHALT_ALBEDO)) - 1;
  const painted = new Map<number, number>();
  const paint = (lanes: number) => {
    let id = painted.get(lanes);
    if (id === undefined) {
      id = materials.push(grey(PAINT_ALBEDO)) - 1;
      painted.set(lanes, id);
      images.set(id, lanes === CROSSWALK ? crosswalkImage() : laneImage(lanes));
    }
    return id;
  };
  // Snapping can fold an edge back on itself, which earcut cannot cover.
  const surface = (polygon: Polygon, material: number): Layer[] => {
    try {
      return triangulateSurface(polygon, 0, material);
    } catch (error) {
      if (!(error instanceof Error && error.message === UNCOVERED)) throw error;
      return triangulateSurface(polygon.map(despiked), 0, material);
    }
  };
  const flat = (polygons: readonly Polygon[], material: number) =>
    polygons.flatMap((polygon) => surface(polygon, material));
  const layers = [
    ...flat(sidewalk, sidewalkMaterial),
    ...flat(asphalt, asphaltMaterial),
  ];
  for (const { polygon, lanes, uvAt } of markings) {
    for (const layer of flat([polygon], paint(lanes))) {
      const { corners } = layer.triangle;
      const at = (i: number) => uvAt([corners[i] ?? 0, corners[i + 1] ?? 0]);
      uvs.set(layer, [...at(0), ...at(3), ...at(6)]);
      layers.push(layer);
    }
  }
  return { layers, images, uvs };
};
