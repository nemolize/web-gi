import { describe, expect, it } from "vitest";

import { srgbToLinear } from "@/gi/tone";

import type { Vertex } from "./citygml";
import { triangulateFacet } from "./facet";
import { cityMaterial } from "./plateau-mesh";
import {
  ROOF_TILE_METRES,
  roofTileAtlas,
  roofTileTexture,
  tileRoofPolygon,
} from "./roof-tiles";

const ROOF = 1;
const TILED = 2;
const repeat = 8 * ROOF_TILE_METRES;

const tile = (ring: Vertex[]) =>
  tileRoofPolygon(triangulateFacet([ring], ROOF), ring, [0, 0], TILED);

// Ten metres of eave along x, and ten metres up a 30 degree slope towards y.
const run = 10 * Math.cos(Math.PI / 6);
const eave: Vertex[] = [
  [0, 0, 0],
  [10, 0, 0],
  [10, run, 5],
  [0, run, 5],
];

const uvsByCorner = (layers: ReturnType<typeof tile>) => {
  const seen = new Map<string, Set<string>>();
  for (const { triangle, uv } of layers) {
    for (let k = 0; k < 3; k++) {
      const key = triangle.corners.slice(k * 3, k * 3 + 3).join();
      const value = [uv?.[k * 2], uv?.[k * 2 + 1]]
        .map((v) => (v ?? NaN).toFixed(5).replace("-0.00000", "0.00000"))
        .join();
      seen.set(key, (seen.get(key) ?? new Set()).add(value));
    }
  }
  return seen;
};

const at = (layers: ReturnType<typeof tile>, corner: Vertex) =>
  [...(uvsByCorner(layers).get(corner.join()) ?? [])].map((value) =>
    value.split(",").map(Number),
  );

describe("tileRoofPolygon", () => {
  it.each([
    ["wound one way", eave],
    ["wound the other way", [...eave].reverse()],
  ])("lays the pattern along the eave and up the slope, %s", (_, ring) => {
    const layers = tile(ring);
    expect(layers.every(({ material }) => material === TILED)).toBe(true);
    const [[u0 = 0, v0 = 0] = []] = at(layers, [0, 0, 0]);
    const [[u1 = 0, v1 = 0] = []] = at(layers, [10, 0, 0]);
    const [[u2 = 0, v2 = 0] = []] = at(layers, [0, run, 5]);
    expect([Math.abs(u1 - u0), v1 - v0]).toEqual([
      expect.closeTo(10 / repeat, 4),
      expect.closeTo(0, 4),
    ]);
    expect([u2 - u0, v2 - v0]).toEqual([
      expect.closeTo(0, 4),
      expect.closeTo(10 / repeat, 4),
    ]);
  });

  it("has no seam in a roof far from the origin that is not quite flat", () => {
    const ring = eave.map(([x, y, z], i): Vertex => [
      x + 900,
      y + 700,
      i === 2 ? z + 0.005 : z,
    ]);
    for (const values of uvsByCorner(tile(ring)).values()) {
      expect(values.size).toBe(1);
    }
  });

  it.each([
    ["a flat roof", 0],
    ["a face steeper than a roof", 100],
  ])("leaves %s as it is", (_, rise) => {
    const ring: Vertex[] = [
      [0, 0, 0],
      [10, 0, 0],
      [10, 10, rise],
      [0, 10, rise],
    ];
    expect(tile(ring)).toEqual(triangulateFacet([ring], ROOF));
  });
});

describe("roofTileTexture", () => {
  it("keeps the roof's mean colour once the pattern has darkened it", () => {
    const plain = [0, 1, 2].map(() => cityMaterial([0.42, 0.27, 0.21]));
    const { materials, texture } = roofTileTexture(
      tile(eave),
      plain,
      TILED,
      [0.42, 0.27, 0.21],
    );
    const { atlas } = roofTileAtlas();
    let sum = 0;
    for (let i = 0; i < atlas.length; i += 4) {
      sum += srgbToLinear((atlas[i] ?? 0) / 255);
    }
    const red = materials[TILED]?.albedo.x ?? 0;
    expect((red * sum) / (atlas.length / 4)).toBeCloseTo(0.42);
    expect(red).toBeLessThanOrEqual(1);
    expect(materials.slice(0, TILED)).toEqual(plain.slice(0, TILED));
    expect(texture.tiles.map(Boolean)).toEqual([false, false, true]);
    expect(texture.uvs.some((v) => v !== 0)).toBe(true);
  });
});
