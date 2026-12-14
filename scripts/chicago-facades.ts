// Textured walls and roofs for buildings the survey gives no appearance for.
import { fileURLToPath } from "node:url";

import { vec3 } from "@/gi/math";
import type { MeshMaterial } from "@/gi/mesh";
import type { SourceImage } from "@/gi/mesh-atlas";
import { buildAtlas } from "@/gi/mesh-atlas";
import type { MeshTexture } from "@/gi/mesh-texture";
import { linearToSrgb, luminanceOf, srgbToLinear } from "@/gi/tone";

import type { Uv } from "./chicago-facade-uvs";
import { roofUv, wallUvs } from "./chicago-facade-uvs";
import type { Imagery } from "./naip-imagery";
import { pixelAt } from "./naip-imagery";
import { extrudeFootprint } from "./nyc-extrusion";
import type { Point, Polygon } from "./nyc-geojson";
import { readPng } from "./obj-textures";
import type { Rect } from "./plateau-city";
import type { Layer, Rgb } from "./plateau-mesh";

// Chosen by eye, as are the other figures here (docs/adr/0009).
const WALLS = {
  glass: {
    widthMetres: 12,
    heightMetres: 15,
    reflectance: 0.2,
    saturation: 0.55,
  },
  bronze: {
    widthMetres: 12,
    heightMetres: 15,
    reflectance: 0.1,
    saturation: 1,
  },
  limestone: {
    widthMetres: 13,
    heightMetres: 14,
    reflectance: 0.45,
    saturation: 1,
  },
  brick: {
    widthMetres: 13,
    heightMetres: 13,
    reflectance: 0.22,
    saturation: 0.85,
  },
};
const ROOF = { widthMetres: 28, heightMetres: 28, saturation: 1 };
type Wall = keyof typeof WALLS;
type Surface = Wall | "roof";
export type FacadeImages = Readonly<Record<Surface, SourceImage>>;

const TALL_WALLS: readonly Wall[] = [
  "glass",
  "glass",
  "limestone",
  "limestone",
  "limestone",
  "bronze",
];
const LOW_WALLS: readonly Wall[] = [
  "limestone",
  "limestone",
  "limestone",
  "brick",
  "brick",
  "glass",
];
const TALL_METRES = 70;
const TINTS: readonly Rgb[] = [
  [1, 1, 1],
  [1.1, 1.02, 0.9],
  [0.92, 0.98, 1.08],
  [0.82, 0.82, 0.82],
];
const BRIGHTEST_TINT = Math.max(...TINTS.flat());
// Rounding roof colours keeps the material table small.
const ROOF_STEP = 36;
// Shadow tints what the imagery sees of a roof, mostly blue.
const ROOF_SATURATION = 0.4;
// The imagery is not calibrated: these place its bytes on a plausible albedo.
const ROOF_GAIN = 1.1;
const ROOF_ALBEDO_CEILING = 0.7;
// A few texels far above the rest would hold the whole surface dark.
const HIGHLIGHT_PERCENTILE = 0.99;
const BRIGHTEST_ALBEDO = 0.9;
const NO_UV: Uv = [0, 0, 0, 0, 0, 0];

const saturated = ([r, g, b]: Rgb, amount: number): Rgb => {
  const grey = luminanceOf(r, g, b);
  const toward = (value: number) => grey + (value - grey) * amount;
  return [toward(r), toward(g), toward(b)];
};

const linearTexels = ({ rgba }: SourceImage): Rgb[] =>
  Array.from({ length: rgba.length / 4 }, (_, i) => {
    const [r = 0, g = 0, b = 0] = rgba.subarray(i * 4, i * 4 + 3);
    return [
      srgbToLinear(r / 255),
      srgbToLinear(g / 255),
      srgbToLinear(b / 255),
    ];
  });

/** Desaturated, and with its highlights held to `HIGHLIGHT_PERCENTILE`. */
const prepared = (image: SourceImage, saturation: number): SourceImage => {
  const values = linearTexels(image)
    .map((rgb) => Math.max(...rgb))
    .sort((a, b) => a - b);
  const limit =
    255 *
    linearToSrgb(values[Math.floor(values.length * HIGHLIGHT_PERCENTILE)] ?? 1);
  const rgba = new Uint8Array(image.rgba);
  for (let at = 0; at < rgba.length; at += 4) {
    const [r = 0, g = 0, b = 0] = rgba.subarray(at, at + 3);
    rgba.set(
      saturated([r, g, b], saturation).map((v) =>
        Math.min(Math.floor(limit), Math.round(v)),
      ),
      at,
    );
  }
  return { ...image, rgba };
};

export const readFacadeImages = async (): Promise<FacadeImages> => {
  const read = async (name: Surface, saturation: number) =>
    prepared(
      await readPng(
        fileURLToPath(
          new URL(`./chicago-textures/${name}.png`, import.meta.url),
        ),
        false,
      ),
      saturation,
    );
  return {
    glass: await read("glass", WALLS.glass.saturation),
    bronze: await read("bronze", WALLS.bronze.saturation),
    limestone: await read("limestone", WALLS.limestone.saturation),
    brick: await read("brick", WALLS.brick.saturation),
    roof: await read("roof", ROOF.saturation),
  };
};

const tone = (image: SourceImage) => {
  const texels = linearTexels(image);
  return {
    mean:
      texels.reduce((sum, [r, g, b]) => sum + luminanceOf(r, g, b), 0) /
      texels.length,
    // No albedo above this keeps every texel within `BRIGHTEST_ALBEDO`.
    ceiling: BRIGHTEST_ALBEDO / Math.max(...texels.map((t) => Math.max(...t))),
  };
};

/** The colour of the brighter half of the samples, so shadows do not count. */
export const roofColour = (
  imagery: Imagery,
  { minX, maxX, minY, maxY }: Rect,
  points: readonly Point[],
): Rgb => {
  const samples = points.flatMap(([x, y]) => {
    const pixel = pixelAt(
      imagery,
      Math.floor(((x - minX) / (maxX - minX)) * imagery.width),
      Math.floor(((maxY - y) / (maxY - minY)) * imagery.height),
    );
    return pixel ? [pixel] : [];
  });
  if (samples.length === 0) throw new Error("A roof has no imagery over it");
  samples.sort((a, b) => a[0] + a[1] + a[2] - (b[0] + b[1] + b[2]));
  const lit = samples.slice(Math.floor(samples.length / 2));
  const channel = (c: 0 | 1 | 2) => {
    const mean = lit.reduce((sum, rgb) => sum + rgb[c], 0) / lit.length;
    return (Math.round(mean / ROOF_STEP) * ROOF_STEP) / 255;
  };
  return saturated([channel(0), channel(1), channel(2)], ROOF_SATURATION);
};

export type Paint = { readonly wall: number; readonly roof: number };

export type FacadeInput = {
  readonly seed: number;
  readonly height: number;
  readonly dark: boolean;
};

/** `materials` starts as `base`, and grows by one per new colour painted. */
export const cityFacades = (
  images: FacadeImages,
  base: readonly MeshMaterial[],
) => {
  const materials = [...base];
  const surfaces = new Map<number, Surface>();
  const ids = new Map<string, number>();
  const uvs = new Map<Layer, Uv>();
  // Read off every texel, so once an image and not once a roof.
  const roofTone = tone(images.roof);
  const wallTones: Record<Wall, ReturnType<typeof tone>> = {
    glass: tone(images.glass),
    bronze: tone(images.bronze),
    limestone: tone(images.limestone),
    brick: tone(images.brick),
  };

  const material = (surface: Surface, [r, g, b]: Rgb): number => {
    const id = `${surface}:${r.toFixed(3)},${g.toFixed(3)},${b.toFixed(3)}`;
    let found = ids.get(id);
    if (found === undefined) {
      found = materials.length;
      ids.set(id, found);
      surfaces.set(found, surface);
      materials.push({ albedo: vec3(r, g, b), emission: vec3(0, 0, 0) });
    }
    return found;
  };

  const roofAlbedo = (value: number) =>
    Math.min(
      roofTone.ceiling,
      Math.min(ROOF_ALBEDO_CEILING, srgbToLinear(value) * ROOF_GAIN) /
        roofTone.mean,
    );

  return {
    materials,
    isWall: (id: number): boolean => {
      const surface = surfaces.get(id);
      return surface !== undefined && surface !== "roof";
    },
    paintOf: ({ seed, height, dark }: FacadeInput, roof: Rgb): Paint => {
      const hash = Math.imul(seed + 1, 2654435761) >>> 0;
      const choices = height > TALL_METRES ? TALL_WALLS : LOW_WALLS;
      const wall = dark
        ? "bronze"
        : (choices[hash % choices.length] ?? "glass");
      const tint = TINTS[(hash >>> 8) % TINTS.length] ?? [1, 1, 1];
      const { mean, ceiling } = wallTones[wall];
      const level = Math.min(
        WALLS[wall].reflectance / mean,
        ceiling / BRIGHTEST_TINT,
      );
      return {
        wall: material(wall, [
          tint[0] * level,
          tint[1] * level,
          tint[2] * level,
        ]),
        roof: material("roof", [
          roofAlbedo(roof[0]),
          roofAlbedo(roof[1]),
          roofAlbedo(roof[2]),
        ]),
      };
    },
    extrude: (polygon: Polygon, height: number, paint: Paint): Layer[] => {
      const layers = extrudeFootprint(
        polygon,
        0,
        height,
        paint.wall,
        paint.roof,
      );
      const wall = surfaces.get(paint.wall);
      if (wall === undefined || wall === "roof") {
        throw new Error("A wall was not painted here");
      }
      const onWall = wallUvs(polygon, WALLS[wall]);
      for (const layer of layers) {
        uvs.set(
          layer,
          layer.material === paint.roof ? roofUv(layer, ROOF) : onWall(layer),
        );
      }
      return layers;
    },
    /** For `layers` in mesh order. */
    texture: (layers: readonly Layer[]): MeshTexture => {
      const names = Object.keys(images);
      const atlas = buildAtlas(
        Object.values(images).map((colour: SourceImage) => ({ colour })),
      );
      return {
        atlasSide: atlas.atlasSide,
        atlas: atlas.atlas,
        tiles: materials.map((_, id) => {
          const surface = surfaces.get(id);
          return surface && atlas.tiles[names.indexOf(surface)];
        }),
        uvs: Float32Array.from(
          layers.flatMap((layer) => {
            const uv = uvs.get(layer);
            if (!uv && surfaces.has(layer.material)) {
              throw new Error("A painted triangle lost its coordinates");
            }
            return uv ?? NO_UV;
          }),
        ),
      };
    },
  };
};
