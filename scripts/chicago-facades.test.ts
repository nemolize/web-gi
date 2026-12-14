import { expect, it } from "vitest";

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

const facades = async () => cityFacades(await readFacadeImages(), 10);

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
  const look = city.look(BUILDING, [0.5, 0.5, 0.5]);
  const layers = city.extrude(SQUARE, 30, look);
  const walls = uvsOf(layers, city.texture(layers), look.wall);
  const across = walls.flatMap((uv) => [uv[0], uv[2], uv[4]]);
  const up = walls.flatMap((uv) => [uv[1], uv[3], uv[5]]);

  // Four 26 m edges of 12 m bronze tiles, and 30 m of 15 m storey tiles.
  expect(Math.min(...across.map((u) => u ?? 0))).toBeCloseTo(0);
  expect(Math.max(...across.map((u) => u ?? 0))).toBeCloseTo(104 / 12);
  expect(Math.max(...up.map((v) => v ?? 0))).toBeCloseTo(2);
  expect(city.isWall(look.wall)).toBe(true);
  expect(city.isWall(look.roof)).toBe(false);
});

it("gives a tile to its own materials only", async () => {
  const city = await facades();
  const look = city.look(BUILDING, [0.5, 0.5, 0.5]);
  const layers = city.extrude(SQUARE, 30, look);
  const other: Layer = {
    material: 0,
    triangle: { up: 1, corners: [0, 0, 0, 1, 0, 0, 0, 1, 0] },
  };
  const texture = city.texture([other, ...layers]);

  expect(Array.from(texture.uvs.subarray(0, 6))).toEqual([0, 0, 0, 0, 0, 0]);
  expect(texture.tiles.slice(0, 10).every((tile) => tile === undefined)).toBe(
    true,
  );
  expect(texture.tiles[look.wall]).toBeDefined();
  expect(texture.tiles[look.roof]).toBeDefined();
});

it("keeps one material per colour and style", async () => {
  const city = await facades();
  const first = city.look(BUILDING, [0.5, 0.5, 0.5]);

  expect(city.look(BUILDING, [0.5, 0.5, 0.5])).toEqual(first);
  expect(city.materials).toHaveLength(2);
});

it("takes a roof's colour from its lit samples, not its shadow", () => {
  // Two pixels side by side: one in shadow, one lit.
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
    // Toward its own grey, from 180, 144 and 108.
    [180, 144, 108].map((value) => {
      const grey = (0.2126 * 180 + 0.7152 * 144 + 0.0722 * 108) / 255;
      return expect.closeTo(grey + (value / 255 - grey) * 0.4);
    }),
  );
});
