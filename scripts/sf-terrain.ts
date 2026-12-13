import type { Point, Polygon } from "./nyc-geojson";
import { soupTriangle } from "./plateau-city";
import type { Layer } from "./plateau-mesh";

export type Terrain = {
  readonly west: number;
  readonly south: number;
  readonly spacing: number;
  readonly size: number;
  readonly heights: Float32Array;
};

export type RasterExtent = {
  readonly pixelWest: number;
  readonly pixelNorth: number;
  readonly spacing: number;
  readonly size: number;
};

const TAG = {
  width: 256,
  height: 257,
  bits: 258,
  compression: 259,
  samples: 277,
  tileWidth: 322,
  tileHeight: 323,
  tileOffsets: 324,
  sampleFormat: 339,
  pixelScale: 33550,
  tiepoint: 33922,
} as const;
const SHORT = 3;
const LONG = 4;
const DOUBLE = 12;
const NO_DATA_BELOW = -100;
const NO_DATA_ABOVE = 1000;

const readTags = (view: DataView): Map<number, number[]> => {
  if (view.getUint16(0) !== 0x4949 || view.getUint16(2, true) !== 42) {
    throw new Error("Expected a little-endian TIFF");
  }
  const directory = view.getUint32(4, true);
  const tags = new Map<number, number[]>();
  for (let i = 0; i < view.getUint16(directory, true); i++) {
    const entry = directory + 2 + i * 12;
    const type = view.getUint16(entry + 2, true);
    const size =
      type === SHORT ? 2 : type === LONG ? 4 : type === DOUBLE ? 8 : 0;
    if (size === 0) continue;
    const count = view.getUint32(entry + 4, true);
    const start =
      size * count <= 4 ? entry + 8 : view.getUint32(entry + 8, true);
    tags.set(
      view.getUint16(entry, true),
      Array.from({ length: count }, (_, n) => {
        const at = start + n * size;
        if (type === SHORT) return view.getUint16(at, true);
        if (type === LONG) return view.getUint32(at, true);
        return view.getFloat64(at, true);
      }),
    );
  }
  return tags;
};

export const readElevation = (
  bytes: Uint8Array,
  expected: RasterExtent,
): Terrain => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tags = readTags(view);
  const require = (tag: number, value: number, what: string): void => {
    if (tags.get(tag)?.[0] !== value) {
      throw new Error(`Unexpected elevation raster ${what}`);
    }
  };
  const { pixelWest, pixelNorth, spacing, size } = expected;
  require(TAG.width, size, "width");
  require(TAG.height, size, "height");
  require(TAG.bits, 32, "bit depth");
  require(TAG.sampleFormat, 3, "sample format");
  require(TAG.compression, 1, "compression");
  require(TAG.samples, 1, "band count");
  const [scaleX, scaleY] = tags.get(TAG.pixelScale) ?? [];
  const [, , , x, y] = tags.get(TAG.tiepoint) ?? [];
  if (
    scaleX !== spacing ||
    scaleY !== spacing ||
    x !== pixelWest ||
    y !== pixelNorth
  ) {
    throw new Error("Unexpected elevation raster position or spacing");
  }
  const tileWidth = tags.get(TAG.tileWidth)?.[0] ?? 0;
  const tileHeight = tags.get(TAG.tileHeight)?.[0] ?? 0;
  const offsets = tags.get(TAG.tileOffsets) ?? [];
  const columns = Math.ceil(size / tileWidth);
  if (offsets.length !== columns * Math.ceil(size / tileHeight)) {
    throw new Error("Unexpected elevation raster tiles");
  }

  const heights = new Float32Array(size * size);
  for (let row = 0; row < size; row++) {
    for (let column = 0; column < size; column++) {
      const tile =
        Math.floor(row / tileHeight) * columns + Math.floor(column / tileWidth);
      const at =
        (offsets[tile] ?? 0) +
        ((row % tileHeight) * tileWidth + (column % tileWidth)) * 4;
      const height = view.getFloat32(at, true);
      if (!(height > NO_DATA_BELOW && height < NO_DATA_ABOVE)) {
        throw new Error("Elevation raster has a no-data cell");
      }
      heights[(size - 1 - row) * size + column] = height;
    }
  }
  return {
    west: pixelWest + spacing / 2,
    south: pixelNorth - spacing * (size - 0.5),
    spacing,
    size,
    heights,
  };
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
