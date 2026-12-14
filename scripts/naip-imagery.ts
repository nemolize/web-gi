// Reads red and near infrared from the USGS NAIP Plus image service.
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { download } from "./ept";
import type { Rect } from "./plateau-city";

const SERVICE =
  "https://imagery.nationalmap.gov/arcgis/rest/services/USGSNAIPPlus/ImageServer/exportImage";
const BANDS = 4;
const RED = 0;
const NEAR_INFRARED = 3;

export type Imagery = {
  readonly width: number;
  readonly height: number;
  /** Rows from north to south, as red, green, blue and near infrared. */
  readonly pixels: Uint8Array;
  readonly valid: Uint8Array;
};

export const decodeImagery = (
  data: Uint8Array,
  width: number,
  height: number,
): Imagery => {
  const pixelBytes = width * height * BANDS;
  const maskBytes = Math.ceil((width * height) / 8);
  if (data.length !== pixelBytes + maskBytes) {
    throw new Error(
      `Expected a ${String(width)} by ${String(height)} image of ${String(BANDS)} bands, got ${String(data.length)} bytes`,
    );
  }
  return {
    width,
    height,
    pixels: data.subarray(0, pixelBytes),
    valid: data.subarray(pixelBytes),
  };
};

export const vegetationIndex = (
  { width, pixels, valid }: Imagery,
  column: number,
  row: number,
): number | undefined => {
  const at = row * width + column;
  if (((valid[at >> 3] ?? 0) & (0x80 >> (at % 8))) === 0) return undefined;
  const red = pixels[at * BANDS + RED] ?? 0;
  const infrared = pixels[at * BANDS + NEAR_INFRARED] ?? 0;
  return red + infrared === 0 ? undefined : (infrared - red) / (infrared + red);
};

export const readImagery = async (
  cacheDir: string,
  area: Rect,
  width: number,
  height: number,
  year: number,
  state: string,
): Promise<Imagery> => {
  const query = new URLSearchParams({
    bbox: [area.minX, area.minY, area.maxX, area.maxY].join(","),
    bboxSR: "3857",
    imageSR: "3857",
    size: `${String(width)},${String(height)}`,
    format: "bip",
    pixelType: "U8",
    interpolation: "RSP_BilinearInterpolation",
    // The service otherwise applies a display rendering to the bands.
    renderingRule: JSON.stringify({ rasterFunction: "None" }),
    mosaicRule: JSON.stringify({
      mosaicMethod: "esriMosaicNorthwest",
      where: `Year=${String(year)} AND State='${state}'`,
    }),
    f: "image",
  });
  const url = `${SERVICE}?${query.toString()}`;
  const local = join(
    cacheDir,
    `naip_${createHash("sha256").update(url).digest("hex").slice(0, 16)}.bip`,
  );
  try {
    return decodeImagery(await readFile(local), width, height);
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "ENOENT"))
      throw error;
  }
  const data = await download(url);
  // The service reports errors with status 200, so check before caching.
  const imagery = decodeImagery(data, width, height);
  await mkdir(cacheDir, { recursive: true });
  await writeFile(`${local}.part`, data);
  await rename(`${local}.part`, local);
  return imagery;
};
