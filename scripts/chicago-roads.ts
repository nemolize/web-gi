// Splits Chicago's paving into sidewalk, asphalt and road markings.
import type { MultiPolygon, Polygon as Shape } from "polygon-clipping";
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
// Chosen: a quay's kerb, enough to keep its road clear of the water's plane.
const QUAY_HEIGHT_METRES = 0.1;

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
  /** Road on a quay the shoreline data calls water; drawn above the water. */
  readonly quayAsphalt: Polygon[];
  readonly quayMarkings: Marking[];
  readonly quaySidewalk: Polygon[];
};

type Paint = { readonly asphalt: Polygon[]; readonly markings: Marking[] };

/** Where the survey found ground, and the water outline that hides it. */
export type Quay = {
  readonly cells: readonly Polygon[];
  readonly water: readonly Polygon[];
};

const paintOver = (
  area: MultiPolygon,
  marked: readonly { marking: Marking; shape: Shape }[],
): Paint => {
  const markings: Marking[] = [];
  const cuts: Shape[] = [];
  for (const { marking, shape } of marked) {
    const inside = polygonClipping.intersection(area, shape);
    for (const polygon of openRings(inside)) {
      markings.push({ ...marking, polygon });
    }
    if (inside.length > 0) cuts.push(shape);
  }
  return {
    markings,
    asphalt: openRings(cuts.length ? difference(area, cuts) : area),
  };
};

/** `paved` is cut into tiles, which keeps each surface small to triangulate. */
export const paveRoads = (
  paved: readonly Polygon[],
  roads: readonly Road[],
  extent: Rect,
  quay: Quay = { cells: [], water: [] },
): PavedRoads => {
  const surfaces = paved.map((polygon) => {
    const shape = toShape(polygon);
    return boxed(shape, shape);
  });
  const shapes = (polygons: readonly Polygon[]) =>
    polygons.map((polygon) => {
      const shape = toShape(polygon);
      return boxed(shape, shape);
    });
  const quayShapes = shapes(quay.cells);
  const waterShapes = shapes(quay.water);
  const chains = chainRoads(roads);
  const asphaltShapes = roadShapes(chains.flatMap(segmentsOf)).map((shape) =>
    boxed(shape, shape),
  );
  const markings = roadMarkings(chains).map((marking) => {
    const shape = toShape(marking.polygon);
    return boxed({ marking, shape }, shape);
  });
  const found: PavedRoads = {
    sidewalk: [],
    asphalt: [],
    markings: [],
    quayAsphalt: [],
    quayMarkings: [],
    quaySidewalk: [],
  };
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
      const ground = first
        ? polygonClipping.intersection(
            tile,
            polygonClipping.union(first, ...rest),
          )
        : [];
      const roadsHere = near(asphaltShapes, bounds);
      const marked = near(markings, bounds);
      const quaysHere = near(quayShapes, bounds);
      const waterHere = near(waterShapes, bounds);
      if (
        quaysHere.length > 0 &&
        waterHere.length > 0 &&
        roadsHere.length > 0
      ) {
        const onWater = polygonClipping.intersection(
          polygonClipping.intersection(tile, quaysHere),
          waterHere,
        );
        const onQuay = difference(onWater, [difference(onWater, roadsHere)]);
        const painted = paintOver(onQuay, marked);
        found.quayAsphalt.push(...painted.asphalt);
        found.quayMarkings.push(...painted.markings);
        found.quaySidewalk.push(...openRings(difference(onWater, [onQuay])));
      }
      if (ground.length === 0) continue;
      const sidewalk = difference(ground, roadsHere);
      found.sidewalk.push(...openRings(sidewalk));
      const asphalt = sidewalk.length ? difference(ground, [sidewalk]) : ground;
      if (asphalt.length === 0) continue;
      const painted = paintOver(asphalt, marked);
      found.asphalt.push(...painted.asphalt);
      found.markings.push(...painted.markings);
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
  {
    sidewalk,
    asphalt,
    markings,
    quayAsphalt,
    quayMarkings,
    quaySidewalk,
  }: PavedRoads,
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
  const surface = (
    polygon: Polygon,
    material: number,
    height: number,
  ): Layer[] => {
    try {
      return triangulateSurface(polygon, height, material);
    } catch (error) {
      if (!(error instanceof Error && error.message === UNCOVERED)) throw error;
      return triangulateSurface(polygon.map(despiked), height, material);
    }
  };
  const flat = (polygons: readonly Polygon[], material: number, height = 0) =>
    polygons.flatMap((polygon) => surface(polygon, material, height));
  const layers = [
    ...flat(sidewalk, sidewalkMaterial),
    ...flat(asphalt, asphaltMaterial),
    ...flat(quaySidewalk, sidewalkMaterial, QUAY_HEIGHT_METRES),
    ...flat(quayAsphalt, asphaltMaterial, QUAY_HEIGHT_METRES),
  ];
  const marks = [
    ...markings.map((marking) => ({ marking, height: 0 })),
    ...quayMarkings.map((marking) => ({ marking, height: QUAY_HEIGHT_METRES })),
  ];
  for (const { marking, height } of marks) {
    const { polygon, lanes, uvAt } = marking;
    for (const layer of flat([polygon], paint(lanes), height)) {
      const { corners } = layer.triangle;
      const at = (i: number) => uvAt([corners[i] ?? 0, corners[i + 1] ?? 0]);
      uvs.set(layer, [...at(0), ...at(3), ...at(6)]);
      layers.push(layer);
    }
  }
  return { layers, images, uvs };
};
