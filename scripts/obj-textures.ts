import { readFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

import { PNG } from "pngjs";

import type { AtlasSource, SourceImage } from "@/gi/mesh-atlas";

export type Triplet = readonly [number, number, number];

export type MaterialDef = {
  name: string;
  diffuse?: Triplet;
  colourMap?: string;
  maskMap?: string;
};

const WHITE_PIXEL: SourceImage = {
  width: 1,
  height: 1,
  rgba: Uint8Array.of(255, 255, 255, 255),
};

/** A mask is the PNG's alpha, else its grey level; a coloured image with no alpha is no mask, so it stays opaque. */
export const applyMask = (rgba: Uint8Array, hasAlpha: boolean): void => {
  const texels = rgba.length / 4;
  const grey = Array.from({ length: texels }).every(
    (_, i) =>
      rgba[i * 4] === rgba[i * 4 + 1] && rgba[i * 4] === rgba[i * 4 + 2],
  );
  for (let i = 0; i < texels; i++) {
    if (hasAlpha) continue;
    rgba[i * 4 + 3] = grey ? (rgba[i * 4] ?? 0) : 255;
  }
};

export const readPng = async (
  path: string,
  asMask: boolean,
): Promise<SourceImage> => {
  const png = PNG.sync.read(await readFile(path));
  const rgba = new Uint8Array(png.data);
  if (asMask) applyMask(rgba, png.alpha);
  return { width: png.width, height: png.height, rgba };
};

export const loadAtlasSources = async (
  defs: readonly MaterialDef[],
  mtlPath: string,
): Promise<(AtlasSource | undefined)[]> => {
  const root = dirname(resolve(mtlPath));
  const sources: (AtlasSource | undefined)[] = [];
  for (const def of defs) {
    if (def.colourMap === undefined && def.maskMap === undefined) {
      sources.push(undefined);
      continue;
    }
    const colour =
      def.colourMap === undefined
        ? WHITE_PIXEL
        : await readPng(resolve(root, def.colourMap), false);
    const mask =
      def.maskMap === undefined
        ? undefined
        : await readPng(resolve(root, def.maskMap), true);
    sources.push({ colour, ...(mask ? { mask } : {}) });
  }
  return sources;
};

export const materialAlbedo = (
  def: MaterialDef,
  hasTile: boolean,
  colourFor: ((name: string) => Triplet) | undefined,
): Triplet => {
  const albedo = hasTile
    ? (def.diffuse ?? [1, 1, 1])
    : (colourFor?.(def.name) ?? def.diffuse);
  if (albedo === undefined || albedo.some((value) => !Number.isFinite(value))) {
    throw new Error(`Missing or invalid diffuse colour for ${def.name}`);
  }
  return albedo;
};
