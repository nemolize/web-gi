// Reads an Entwine Point Tile survey: https://entwine.io/entwine-point-tile.html
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";

import { createLazPerf } from "laz-perf";

import type { PointVisitor } from "./las";
import { readLas } from "./las";

export type Bounds = {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
};

const ATTEMPTS = 5;

export const download = async (url: string): Promise<Uint8Array> => {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`HTTP ${String(response.status)}`);
      }
      return new Uint8Array(await response.arrayBuffer());
    } catch (cause) {
      if (attempt === ATTEMPTS) {
        throw new Error(`Failed to download ${url}`, { cause });
      }
      await setTimeout(attempt * 1000);
    }
  }
};

const cached = async (
  base: string,
  cacheDir: string,
  path: string,
): Promise<Uint8Array> => {
  const local = join(cacheDir, path.replaceAll("/", "_"));
  try {
    return await readFile(local);
  } catch (error) {
    if (!isRecord(error) || error["code"] !== "ENOENT") throw error;
  }
  const data = await download(`${base}/${path}`);
  await writeFile(`${local}.part`, data);
  await rename(`${local}.part`, local);
  return data;
};

const json = (data: Uint8Array): Record<string, unknown> => {
  const value: unknown = JSON.parse(new TextDecoder().decode(data));
  if (!isRecord(value)) throw new Error("Expected a JSON object");
  return value;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const cubeOf = ({ bounds, dataType, srs }: Record<string, unknown>) => {
  if (dataType !== "laszip" || !isRecord(srs) || srs["horizontal"] !== "3857") {
    throw new Error("Expected a LAZ survey in EPSG:3857");
  }
  if (!Array.isArray(bounds)) throw new Error("Survey bounds are missing");
  return bounds.map(Number);
};

export const nodeTouches = (
  key: string,
  cube: readonly number[],
  area: Bounds,
): boolean => {
  const [depth = 0, x = 0, y = 0] = key.split("-").map(Number);
  const [minX = 0, minY = 0, , maxX = 0] = cube;
  const size = (maxX - minX) / 2 ** depth;
  return (
    minX + x * size < area.maxX &&
    minX + (x + 1) * size > area.minX &&
    minY + y * size < area.maxY &&
    minY + (y + 1) * size > area.minY
  );
};

const BATCH = 8;

/**
 * Visits every point of the nodes down to `maxDepth` that touch `area`, in the
 * survey's own coordinates. Downloads are kept in `cacheDir`.
 */
export const readPoints = async (
  base: string,
  cacheDir: string,
  area: Bounds,
  maxDepth: number,
  visit: PointVisitor,
): Promise<{ nodes: number; points: number }> => {
  await mkdir(cacheDir, { recursive: true });
  const cube = cubeOf(json(await cached(base, cacheDir, "ept.json")));

  const nodes: string[] = [];
  const pages = ["0-0-0-0"];
  for (let page = pages.pop(); page !== undefined; page = pages.pop()) {
    const hierarchy = json(
      await cached(base, cacheDir, `ept-hierarchy/${page}.json`),
    );
    for (const [key, count] of Object.entries(hierarchy)) {
      if (Number(key.split("-")[0]) > maxDepth) continue;
      if (!nodeTouches(key, cube, area)) continue;
      if (count === -1) pages.push(key);
      else if (Number(count) > 0) nodes.push(key);
    }
  }

  const laz = await createLazPerf();
  let points = 0;
  for (let start = 0; start < nodes.length; start += BATCH) {
    const files = await Promise.all(
      nodes
        .slice(start, start + BATCH)
        .map((key) => cached(base, cacheDir, `ept-data/${key}.laz`)),
    );
    for (const file of files) points += readLas(laz, file, visit);
  }
  return { nodes: nodes.length, points };
};
