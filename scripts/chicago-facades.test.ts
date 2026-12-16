import { expect, it } from "vitest";

import { vec3 } from "@/gi/math";
import { srgbToLinear } from "@/gi/tone";

import { sceneTexture } from "./chicago-atlas";
import { cityFacades, readFacadeImages, roofColour } from "./chicago-facades";
import type { Polygon } from "./nyc-geojson";
import type { Layer } from "./plateau-mesh";

const SQUARE: Polygon = [
  [
    [0, 0],
    [26, 0],
    [26, 26],
    [0, 26],
  ],
];
const BUILDING = { seed: 1, height: 28, dark: true };

const BASE = Array.from({ length: 10 }, () => ({
  albedo: vec3(0, 0, 0),
  emission: vec3(0, 0, 0),
}));
const facades = async () => cityFacades(await readFacadeImages(), BASE);

const textured = (
  city: Awaited<ReturnType<typeof facades>>,
  layers: readonly Layer[],
) => sceneTexture(city.materials.length, layers, [city.textureSource()]);

const uvsOf = (
  layers: readonly Layer[],
  texture: { readonly uvs: Float32Array },
  wanted: number,
) =>
  layers.flatMap(({ material }, t) =>
    material === wanted
      ? [Array.from(texture.uvs.subarray(t * 6, t * 6 + 6))]
      : [],
  );

it("runs a wall's texture along its edge and up its storeys", async () => {
  const city = await facades();
  const paint = city.paintOf(BUILDING, [0.5, 0.5, 0.5]);
  const layers = city.extrude(SQUARE, 30, paint);
  const walls = uvsOf(layers, textured(city, layers), paint.wall);
  const across = walls.flatMap((uv) => [uv[0], uv[2], uv[4]]);
  const up = walls.flatMap((uv) => [uv[1], uv[3], uv[5]]);

  // 104 m round in 12 m bronze tiles closes on 9, and 30 m is two of 15 m.
  expect(Math.min(...across.map((u) => u ?? 0))).toBeCloseTo(0);
  expect(Math.max(...across.map((u) => u ?? 0))).toBeCloseTo(9);
  expect(Math.max(...up.map((v) => v ?? 0))).toBeCloseTo(2);
  expect(city.isWall(paint.wall)).toBe(true);
  expect(city.isWall(paint.roof)).toBe(false);
});

it("gives a tile to its own materials only", async () => {
  const city = await facades();
  const paint = city.paintOf(BUILDING, [0.5, 0.5, 0.5]);
  const layers = city.extrude(SQUARE, 30, paint);
  const other: Layer = {
    material: 0,
    triangle: { up: 1, corners: [0, 0, 0, 1, 0, 0, 0, 1, 0] },
  };
  const texture = textured(city, [other, ...layers]);

  expect(Array.from(texture.uvs.subarray(0, 6))).toEqual([0, 0, 0, 0, 0, 0]);
  expect(texture.tiles.slice(0, 10).every((tile) => tile === undefined)).toBe(
    true,
  );
  expect(texture.tiles[paint.wall]).toBeDefined();
  expect(texture.tiles[paint.roof]).toBeDefined();
});

it("keeps one material per colour and style", async () => {
  const city = await facades();
  const first = city.paintOf(BUILDING, [0.5, 0.5, 0.5]);

  expect(city.paintOf(BUILDING, [0.5, 0.5, 0.5])).toEqual(first);
  expect(city.materials).toHaveLength(12);
});

it("takes a roof's colour from its lit samples, not its shadow", () => {
  const imagery = {
    width: 2,
    height: 1,
    pixels: Uint8Array.from([10, 10, 10, 0, 180, 144, 108, 0]),
    valid: Uint8Array.of(0xc0),
  };
  const area = { minX: 0, maxX: 2, minY: 0, maxY: 1 };

  expect(
    roofColour(imagery, area, [
      [0.5, 0.5],
      [1.5, 0.5],
    ]),
  ).toEqual(
    [180, 144, 108].map((value) => {
      const grey = (0.2126 * 180 + 0.7152 * 144 + 0.0722 * 108) / 255;
      return expect.closeTo(grey + (value / 255 - grey) * 0.4);
    }),
  );
});

it("never paints a texel that reflects more than it receives", async () => {
  const city = await facades();
  for (let seed = 0; seed < 200; seed++) {
    const input = { seed, height: seed % 2 ? 100 : 20, dark: seed % 7 === 0 };
    city.paintOf(input, [1, 1, 1]);
  }
  const { atlas, atlasSide, tiles } = textured(city, []);

  city.materials.forEach(({ albedo }, id) => {
    const tile = tiles[id];
    if (!tile) return;
    let brightest = 0;
    for (let y = tile.y; y < tile.y + tile.height; y++) {
      for (let x = tile.x; x < tile.x + tile.width; x++) {
        for (const [c, channel] of [albedo.x, albedo.y, albedo.z].entries()) {
          const byte = atlas[(y * atlasSide + x) * 4 + c] ?? 0;
          brightest = Math.max(brightest, channel * srgbToLinear(byte / 255));
        }
      }
    }
    expect(brightest).toBeLessThanOrEqual(1);
  });
});
