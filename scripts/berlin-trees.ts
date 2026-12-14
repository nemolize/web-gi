import { soupTriangle } from "./plateau-city";
import type { Layer } from "./plateau-mesh";

/** A tree of the city's register, in the coordinates of the query. */
export type Tree = {
  readonly x: number;
  readonly y: number;
  readonly height: number;
  readonly crown: number;
};

const record = (value: unknown): Record<string, unknown> => {
  if (typeof value !== "object" || value === null) {
    throw new Error("Expected a tree GeoJSON object");
  }
  return Object.fromEntries(Object.entries(value));
};

/**
 * The trees of one WFS answer. A tree recorded without a height or a crown
 * width is left out rather than given one.
 */
export const readTrees = (source: unknown): Tree[] => {
  const { features, numberMatched } = record(source);
  if (!Array.isArray(features) || numberMatched !== features.length) {
    throw new Error(
      `The tree query was truncated: ${String(numberMatched)} trees matched`,
    );
  }
  return features.flatMap((feature: unknown) => {
    const { geometry, properties } = record(feature);
    const { type, coordinates } = record(geometry);
    if (type !== "Point" || !Array.isArray(coordinates)) {
      throw new Error("Expected a Point tree");
    }
    const { baumhoehe, kronedurch } = record(properties);
    const [x, y, height, crown] = [
      coordinates[0],
      coordinates[1],
      baumhoehe,
      kronedurch,
    ].map(Number);
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      throw new Error("A tree has no position");
    }
    return x !== undefined && y !== undefined && height && crown
      ? [{ x, y, height, crown }]
      : [];
  });
};

// Crowns are drawn wider than recorded, for looks (ADR 0008).
const CROWN_SCALE = 1.3;

/** An eight-triangle crown without a trunk, standing on ground at height 0. */
export const treeLayers = (
  { x, y, height, crown }: Tree,
  material: number,
): Layer[] => {
  const r = (crown / 2) * CROWN_SCALE;
  const bottom = Math.min(2, height * 0.2);
  const middle = (bottom + height) / 2;
  const vertices = [
    [x + r, y, middle],
    [x, y + r, middle],
    [x - r, y, middle],
    [x, y - r, middle],
    [x, y, height],
    [x, y, bottom],
  ].flat();
  return [0, 1, 2, 3].flatMap((i) => [
    { material, triangle: soupTriangle(vertices, i, (i + 1) % 4, 4) },
    { material, triangle: soupTriangle(vertices, (i + 1) % 4, i, 5) },
  ]);
};
