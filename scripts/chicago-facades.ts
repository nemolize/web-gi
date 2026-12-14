// Textured walls and roofs for buildings the survey gives no appearance for.
import { fileURLToPath } from "node:url";

import { vec3 } from "@/gi/math";
import type { MeshMaterial } from "@/gi/mesh";
import { buildAtlas } from "@/gi/mesh-atlas";
import type { MeshTexture } from "@/gi/mesh-texture";
import { srgbToLinear } from "@/gi/tone";

import type { Imagery } from "./naip-imagery";
import { extrudeFootprint } from "./nyc-extrusion";
import type { Point, Polygon } from "./nyc-geojson";
import { readPng } from "./obj-textures";
import type { Rect } from "./plateau-city";
import type { Layer, Rgb } from "./plateau-mesh";

// `width` and `height` are the metres one image covers, four bays by four
// floors for a wall. `reflectance` is a rough figure for the surface.
const STYLES = [
  { name: "glass", width: 12, height: 15, reflectance: 0.2, saturation: 0.55 },
  { name: "bronze", width: 12, height: 15, reflectance: 0.1, saturation: 1 },
  {
    name: "limestone",
    width: 13,
    height: 14,
    reflectance: 0.45,
    saturation: 1,
  },
  { name: "brick", width: 13, height: 13, reflectance: 0.22, saturation: 0.85 },
  {
    name: "roof",
    width: 28,
    height: 28,
    reflectance: undefined,
    saturation: 1,
  },
] as const;
const [GLASS, BRONZE, LIMESTONE, BRICK, ROOF] = [0, 1, 2, 3, 4] as const;
const TALL_STYLES: readonly number[] = [
  GLASS,
  GLASS,
  LIMESTONE,
  LIMESTONE,
  LIMESTONE,
  BRONZE,
];
const LOW_STYLES: readonly number[] = [
  LIMESTONE,
  LIMESTONE,
  LIMESTONE,
  BRICK,
  BRICK,
  GLASS,
];
const TALL_METRES = 70;
const TINTS: readonly Rgb[] = [
  [1, 1, 1],
  [1.1, 1.02, 0.9],
  [0.92, 0.98, 1.08],
  [0.82, 0.82, 0.82],
];
// Rounding roof colours keeps the material table small.
const ROOF_STEP = 36;
// Shadow tints what the imagery sees of a roof, mostly blue.
const ROOF_SATURATION = 0.4;
const ROOF_GAIN = 1.1;
const ROOF_LIMIT = 0.7;
const BRIGHTEST = 0.9;

type Uv = readonly [number, number, number, number, number, number];
const NO_UV: Uv = [0, 0, 0, 0, 0, 0];

const uvOf = ([a = 0, b = 0, c = 0, d = 0, e = 0, f = 0]: number[]): Uv => [
  a,
  b,
  c,
  d,
  e,
  f,
];

type Tile = Awaited<ReturnType<typeof readPng>>;

export const readFacadeImages = (): Promise<Tile[]> =>
  Promise.all(
    STYLES.map(async ({ name, saturation }) =>
      washed(
        await readPng(
          fileURLToPath(
            new URL(`./chicago-textures/${name}.png`, import.meta.url),
          ),
          false,
        ),
        saturation,
      ),
    ),
  );

const luminances = ({ rgba }: Tile): number[] =>
  Array.from({ length: rgba.length / 4 }, (_, i) => {
    const [r = 0, g = 0, b = 0] = rgba.subarray(i * 4, i * 4 + 3);
    return (
      0.2126 * srgbToLinear(r / 255) +
      0.7152 * srgbToLinear(g / 255) +
      0.0722 * srgbToLinear(b / 255)
    );
  }).sort((a, b) => a - b);

/** Brings an image's mean to `reflectance` without its highlights passing 1. */
const gain = (image: Tile, reflectance: number): number => {
  const values = luminances(image);
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const bright = values[Math.floor(values.length * 0.99)] ?? 1;
  return Math.min(reflectance / mean, BRIGHTEST / bright);
};

const saturated = ([r, g, b]: Rgb, amount: number): Rgb => {
  const grey = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const toward = (value: number) => grey + (value - grey) * amount;
  return [toward(r), toward(g), toward(b)];
};

const washed = (image: Tile, amount: number): Tile => {
  const rgba = new Uint8Array(image.rgba);
  for (let at = 0; at < rgba.length; at += 4) {
    const [r = 0, g = 0, b = 0] = rgba.subarray(at, at + 3);
    rgba.set(saturated([r, g, b], amount).map(Math.round), at);
  }
  return { ...image, rgba };
};

export const roofColour = (
  { width, height, pixels }: Imagery,
  { minX, maxX, minY, maxY }: Rect,
  points: readonly Point[],
): Rgb => {
  const samples = points.map(([x, y]) => {
    const column = Math.floor(((x - minX) / (maxX - minX)) * width);
    const row = Math.floor(((maxY - y) / (maxY - minY)) * height);
    const at = (row * width + column) * 4;
    return [pixels[at] ?? 0, pixels[at + 1] ?? 0, pixels[at + 2] ?? 0] as const;
  });
  samples.sort((a, b) => a[0] + a[1] + a[2] - (b[0] + b[1] + b[2]));
  const lit = samples.slice(Math.floor(samples.length / 2));
  const channel = (c: 0 | 1 | 2) => {
    const mean = lit.reduce((sum, rgb) => sum + rgb[c], 0) / lit.length;
    return (Math.round(mean / ROOF_STEP) * ROOF_STEP) / 255;
  };
  return saturated([channel(0), channel(1), channel(2)], ROOF_SATURATION);
};

const corners = ({ triangle: { corners: c } }: Layer) =>
  [0, 3, 6].map((i) => [c[i] ?? 0, c[i + 1] ?? 0, c[i + 2] ?? 0] as const);

const key = ([x, y]: Point): string => `${String(x)},${String(y)}`;

const edgeStarts = (polygon: Polygon): Map<string, number> => {
  const starts = new Map<string, number>();
  for (const ring of polygon) {
    let along = 0;
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length] ?? a;
      starts.set(`${key(a)}|${key(b)}`, along);
      along += Math.hypot(b[0] - a[0], b[1] - a[1]);
    });
  }
  return starts;
};

export type Look = { readonly wall: number; readonly roof: number };

export type Building = {
  readonly seed: number;
  readonly height: number;
  readonly dark: boolean;
};

/** Materials are numbered from `firstId`, which the caller's table ends before. */
export const cityFacades = (images: readonly Tile[], firstId: number) => {
  const materials: MeshMaterial[] = [];
  const styleOf: number[] = [];
  const ids = new Map<string, number>();
  const uvs = new Map<Layer, Uv>();
  const gains = STYLES.map(({ reflectance }, style) => {
    const image = images[style];
    if (!image) throw new Error("A facade image is missing");
    return reflectance === undefined ? 1 : gain(image, reflectance);
  });

  const roofImage = images[ROOF];
  if (!roofImage) throw new Error("The roof image is missing");
  const roofValues = luminances(roofImage);
  const roofMean =
    roofValues.reduce((sum, value) => sum + value, 0) / roofValues.length;

  const material = (style: number, [r, g, b]: Rgb): number => {
    const id = `${String(style)}:${r.toFixed(3)},${g.toFixed(3)},${b.toFixed(3)}`;
    let found = ids.get(id);
    if (found === undefined) {
      found = firstId + materials.length;
      ids.set(id, found);
      materials.push({ albedo: vec3(r, g, b), emission: vec3(0, 0, 0) });
      styleOf.push(style);
    }
    return found;
  };

  return {
    materials,
    isWall: (id: number): boolean => {
      const style = styleOf[id - firstId];
      return style !== undefined && style !== ROOF;
    },
    look: ({ seed, height, dark }: Building, roof: Rgb): Look => {
      const hash = Math.imul(seed + 1, 2654435761) >>> 0;
      const choices = height > TALL_METRES ? TALL_STYLES : LOW_STYLES;
      const style = dark ? BRONZE : (choices[hash % choices.length] ?? GLASS);
      const tint = TINTS[(hash >>> 8) % TINTS.length] ?? [1, 1, 1];
      const level = gains[style] ?? 1;
      const roofAlbedo = (value: number) =>
        Math.min(ROOF_LIMIT, srgbToLinear(value) * ROOF_GAIN) / roofMean;
      return {
        wall: material(style, [
          tint[0] * level,
          tint[1] * level,
          tint[2] * level,
        ]),
        roof: material(ROOF, [
          roofAlbedo(roof[0]),
          roofAlbedo(roof[1]),
          roofAlbedo(roof[2]),
        ]),
      };
    },
    extrude: (polygon: Polygon, height: number, look: Look): Layer[] => {
      const layers = extrudeFootprint(polygon, 0, height, look.wall, look.roof);
      const starts = edgeStarts(polygon);
      for (const layer of layers) {
        const points = corners(layer);
        if (layer.material === look.roof) {
          const { width, height: depth } = STYLES[ROOF];
          uvs.set(
            layer,
            uvOf(points.flatMap(([x, y]) => [x / width, y / depth])),
          );
          continue;
        }
        const style = STYLES[styleOf[look.wall - firstId] ?? GLASS];
        if (!style) continue;
        const edge = points.flatMap(([ax, ay]) =>
          points.flatMap(([bx, by]) => {
            const along = starts.get(`${key([ax, ay])}|${key([bx, by])}`);
            return along === undefined ? [] : [{ along, ax, ay, bx, by }];
          }),
        )[0];
        if (!edge) throw new Error("A wall does not stand on the footprint");
        const { along, ax, ay, bx, by } = edge;
        const length = Math.hypot(bx - ax, by - ay) || 1;
        uvs.set(
          layer,
          uvOf(
            points.flatMap(([x, y, z]) => [
              (along + ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / length) /
                style.width,
              z / style.height,
            ]),
          ),
        );
      }
      return layers;
    },
    /** For `layers` in mesh order; a layer not extruded here has no tile. */
    texture: (layers: readonly Layer[]): MeshTexture => {
      const atlas = buildAtlas(images.map((colour) => ({ colour })));
      return {
        atlasSide: atlas.atlasSide,
        atlas: atlas.atlas,
        tiles: [
          ...Array.from({ length: firstId }, () => undefined),
          ...styleOf.map((style) => atlas.tiles[style]),
        ],
        uvs: Float32Array.from(layers.flatMap((l) => uvs.get(l) ?? NO_UV)),
      };
    },
  };
};
