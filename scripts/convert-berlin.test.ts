import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, expect, it, vi } from "vitest";

import {
  buildingLayers,
  footprintCentre,
  groundedLayers,
  MATERIAL,
  readTile,
  readWater,
  tileNames,
} from "./convert-berlin";

afterEach(() => vi.unstubAllGlobals());

it("names every tile a square touches", () => {
  expect(tileNames(391700, 5820100, 1100)).toEqual(
    [390, 391, 392].flatMap((x) =>
      [5819, 5820, 5821].map((y) => `LoD2_${String(x)}_${String(y)}`),
    ),
  );
});

it("stands a building on the ground and finds its centre", () => {
  const building = {
    id: "B",
    polygons: [
      {
        surface: "wall" as const,
        rings: [
          [
            [391700, 5820100, 35],
            [391710, 5820100, 35],
            [391710, 5820100, 45],
            [391700, 5820100, 45],
          ] as const,
        ],
      },
    ],
  };
  const heights = groundedLayers(building).flatMap(
    ({ triangle: { corners } }) => [corners[2], corners[5], corners[8]],
  );
  expect([Math.min(...heights), Math.max(...heights)]).toEqual([0, 10]);
  expect(footprintCentre(building)).toEqual([391705, 5820100]);
});

it("stops on a tile the server does not have", async () => {
  vi.stubGlobal("fetch", () =>
    Promise.resolve(new Response(null, { status: 404 })),
  );
  const cache = await mkdtemp(join(tmpdir(), "berlin-"));
  await expect(readTile(cache, "LoD2_1_2")).rejects.toThrow(
    /Failed to download/,
  );
  await rm(cache, { recursive: true });
});

const water = (matched: number, type = "Polygon") => ({
  type: "FeatureCollection",
  numberMatched: matched,
  features: [
    {
      type: "Feature",
      properties: {},
      geometry: {
        type,
        coordinates: [
          [
            [13.4, 52.52],
            [13.41, 52.52],
            [13.41, 52.53],
            [13.4, 52.52],
          ],
        ],
      },
    },
  ],
});

it("reads the water polygons in metres from the scene centre", () => {
  const [polygon] = readWater(water(1));
  for (const [x, y] of polygon?.[0] ?? []) {
    expect(Math.hypot(x, y)).toBeLessThan(2000);
  }
  expect(polygon?.[0]).toHaveLength(3);
});

it.each([
  ["a truncated query result", water(2), /1 of 2 features/],
  [
    "another geometry",
    water(1, "LineString"),
    /Expected Polygon or MultiPolygon/,
  ],
])("stops on %s", (_, source, message) => {
  expect(() => readWater(source)).toThrow(message);
});

const block = (id: string) => {
  const at = (x: number, y: number, z: number) =>
    [391600 + x, 5820000 + y, 30 + z] as const;
  return {
    id,
    polygons: [
      {
        surface: "wall" as const,
        rings: [[at(0, 0, 0), at(100, 0, 0), at(100, 0, 40), at(0, 0, 40)]],
      },
      {
        surface: "roof" as const,
        rings: [[at(0, 0, 40), at(100, 0, 40), at(100, 100, 40)]],
      },
    ],
  };
};

const heightsOf = (layers: ReturnType<typeof buildingLayers>, id: number) =>
  layers
    .filter(({ material }) => material === id)
    .flatMap(({ triangle: { corners } }) => [
      corners[2],
      corners[5],
      corners[8],
    ]);

const {
  wall: WALL,
  roof: ROOF,
  towerConcrete: CONCRETE,
  towerSteel: STEEL,
  domeCopper: COPPER,
  gilt: GILT,
} = MATERIAL;

it("replaces the TV Tower's building with the hand-made tower", () => {
  const layers = buildingLayers(block("DEBE01YYK0000B8a"));
  expect(new Set(layers.map(({ material }) => material))).toEqual(
    new Set([CONCRETE, STEEL]),
  );
  expect(Math.max(...heightsOf(layers, CONCRETE))).toBeCloseTo(248.78);
  expect(Math.max(...heightsOf(layers, STEEL))).toBeCloseTo(368.03);
});

it("keeps the cathedral's block and stands the dome on its roof", () => {
  const layers = buildingLayers(block("DEBE01YYK000000D"));
  expect(heightsOf(layers, ROOF)).toEqual([40, 40, 40]);
  // The drum is stone, as the walls are: it runs from the roof to the dome.
  expect(Math.max(...heightsOf(layers, WALL))).toBeCloseTo(55);
  expect(Math.min(...heightsOf(layers, COPPER))).toBeCloseTo(55);
  expect(Math.max(...heightsOf(layers, GILT))).toBeCloseTo(98);
});

it("leaves any other building as the data has it", () => {
  const building = block("B");
  expect(buildingLayers(building)).toEqual(groundedLayers(building));
});
