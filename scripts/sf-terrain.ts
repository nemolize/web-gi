import type { Point, Polygon } from "./nyc-geojson";
import type { Rect } from "./plateau-city";
import { rectHas, soupTriangle } from "./plateau-city";
import type { Layer } from "./plateau-mesh";

export type Terrain = {
  readonly west: number;
  readonly south: number;
  readonly spacing: number;
  readonly size: number;
  readonly heights: Float32Array;
};

export const flattenSeaBed = (terrain: Terrain, dry: Rect): Terrain => {
  const { west, south, spacing, size } = terrain;
  const heights = terrain.heights.map((height, index) => {
    if (height >= 0) return height;
    const x = west + (index % size) * spacing;
    const y = south + Math.floor(index / size) * spacing;
    if (rectHas(dry, x, y)) throw new Error("Terrain below sea level in crop");
    return 0;
  });
  return { ...terrain, heights };
};

const vertexHeight = (terrain: Terrain, i: number, j: number): number => {
  const height = terrain.heights[j * terrain.size + i];
  if (height === undefined) throw new Error("Outside the terrain");
  return height;
};

export const heightAt = (terrain: Terrain, x: number, y: number): number => {
  const u = (x - terrain.west) / terrain.spacing;
  const v = (y - terrain.south) / terrain.spacing;
  const last = terrain.size - 1;
  if (!(u >= 0 && v >= 0 && u <= last && v <= last)) {
    throw new Error("Outside the terrain");
  }
  const i = Math.min(Math.floor(u), last - 1);
  const j = Math.min(Math.floor(v), last - 1);
  const [du, dv] = [u - i, v - j];
  const sw = vertexHeight(terrain, i, j);
  const ne = vertexHeight(terrain, i + 1, j + 1);
  if (du >= dv) {
    const se = vertexHeight(terrain, i + 1, j);
    return sw + du * (se - sw) + dv * (ne - se);
  }
  const nw = vertexHeight(terrain, i, j + 1);
  return sw + dv * (nw - sw) + du * (ne - nw);
};

export const terrainLayers = (terrain: Terrain, material: number): Layer[] => {
  const { west, south, spacing, size } = terrain;
  const vertices: number[] = [];
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      vertices.push(
        west + i * spacing,
        south + j * spacing,
        vertexHeight(terrain, i, j),
      );
    }
  }
  const layers: Layer[] = [];
  for (let j = 0; j + 1 < size; j++) {
    for (let i = 0; i + 1 < size; i++) {
      const sw = j * size + i;
      const nw = sw + size;
      layers.push(
        { material, triangle: soupTriangle(vertices, sw, sw + 1, nw + 1) },
        { material, triangle: soupTriangle(vertices, sw, nw + 1, nw) },
      );
    }
  }
  return layers;
};

const insideRings = ([x, y]: Point, polygon: Polygon): boolean => {
  let inside = false;
  for (const ring of polygon) {
    ring.forEach(([ax, ay], k) => {
      const [bx, by] = ring[(k + 1) % ring.length] ?? [ax, ay];
      if (ay > y !== by > y && x < ax + ((y - ay) / (by - ay)) * (bx - ax)) {
        inside = !inside;
      }
    });
  }
  return inside;
};

const creaseCrossings = (terrain: Terrain, a: Point, b: Point): number[] => {
  const grid = ([x, y]: Point): readonly [number, number] => [
    (x - terrain.west) / terrain.spacing,
    (y - terrain.south) / terrain.spacing,
  ];
  const [au, av] = grid(a);
  const [bu, bv] = grid(b);
  return [
    [au, bu],
    [av, bv],
    [au - av, bu - bv],
  ].flatMap(([from = 0, to = 0]) => {
    const fractions: number[] = [];
    for (
      let line = Math.ceil(Math.min(from, to));
      line <= Math.max(from, to) && from !== to;
      line++
    ) {
      fractions.push((line - from) / (to - from));
    }
    return fractions;
  });
};

export type HeightRange = { readonly low: number; readonly high: number };

// The surface is linear inside each triangle, so these samples give the exact extremes.
export const heightRangeUnder = (
  terrain: Terrain,
  polygons: readonly Polygon[],
): HeightRange => {
  let low = Infinity;
  let high = -Infinity;
  const sample = (x: number, y: number): void => {
    const height = heightAt(terrain, x, y);
    low = Math.min(low, height);
    high = Math.max(high, height);
  };
  const { west, south, spacing } = terrain;
  for (const polygon of polygons) {
    for (const ring of polygon) {
      ring.forEach((a, k) => {
        const b = ring[(k + 1) % ring.length] ?? a;
        sample(...a);
        for (const t of creaseCrossings(terrain, a, b)) {
          sample(a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]));
        }
      });
    }
    const shell = polygon[0] ?? [];
    const xs = shell.map(([x]) => (x - west) / spacing);
    const ys = shell.map(([, y]) => (y - south) / spacing);
    for (let j = Math.ceil(Math.min(...ys)); j <= Math.max(...ys); j++) {
      for (let i = Math.ceil(Math.min(...xs)); i <= Math.max(...xs); i++) {
        const point: Point = [west + i * spacing, south + j * spacing];
        if (insideRings(point, polygon)) sample(...point);
      }
    }
  }
  return { low, high };
};
