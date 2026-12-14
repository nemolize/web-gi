import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, expect, it, vi } from "vitest";

import { decodeImagery, readImagery, vegetationIndex } from "./naip-imagery";

afterEach(() => {
  vi.unstubAllGlobals();
});

// Four pixels as red, green, blue, near infrared, then one validity byte.
const BYTES = Uint8Array.from([
  60, 0, 0, 200, 110, 0, 0, 120, 90, 0, 0, 90, 60, 0, 0, 200, 0b11100000,
]);

it("reads the vegetation index of each pixel that has data", () => {
  const imagery = decodeImagery(BYTES, 2, 2);

  expect(vegetationIndex(imagery, 0, 0)).toBeCloseTo(140 / 260);
  expect(vegetationIndex(imagery, 1, 0)).toBeCloseTo(10 / 230);
  expect(vegetationIndex(imagery, 0, 1)).toBe(0);
  expect(vegetationIndex(imagery, 1, 1)).toBeUndefined();
});

it("stops on a response that is not the image asked for, and keeps none", async () => {
  const cacheDir = await mkdtemp(join(tmpdir(), "naip-"));
  vi.stubGlobal("fetch", async () => new Response('{"error":{"code":400}}'));
  const area = { minX: 0, minY: 0, maxX: 3, maxY: 3 };

  await expect(readImagery(cacheDir, area, 2, 2, 2019, "IL")).rejects.toThrow(
    "Expected a 2 by 2 image of 4 bands",
  );
  expect(await readdir(cacheDir)).toEqual([]);
  await rm(cacheDir, { recursive: true });
});
