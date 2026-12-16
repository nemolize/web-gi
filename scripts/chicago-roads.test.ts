import polygonClipping from "polygon-clipping";
import { expect, it } from "vitest";

import { vec3 } from "@/gi/math";

import { groundReturns } from "./chicago-quays";
import { chainRoads } from "./chicago-road-chains";
import { roadMarkings } from "./chicago-road-markings";
import type { Road } from "./chicago-road-network";
import {
  markDivided,
  parseRoads,
  ROAD_CLASS,
  roadWidth,
} from "./chicago-road-network";
import { laneImage, PAINT_ALBEDO } from "./chicago-road-paint";
import { paveRoads, roadSurfaces } from "./chicago-roads";
import { polygonHas } from "./lidar-outline";
import type { Point, Polygon } from "./nyc-geojson";
import { signedArea } from "./nyc-geojson";

const road = (name: string, line: readonly Point[]): Road => ({
  name,
  street: name,
  roadClass: ROAD_CLASS.local,
  line,
});
const east = road("East", [
  [-100, 0],
  [100, 0],
]);
const north = road("North", [
  [0, -100],
  [0, 100],
]);
const paved: Polygon[] = [
  [
    [
      [-100, -100],
      [100, -100],
      [100, 100],
      [-100, 100],
    ],
  ],
];
const extent = { minX: -100, minY: -100, maxX: 100, maxY: 100 };

const area = (polygons: readonly Polygon[]) =>
  polygons.reduce(
    (total, polygon) =>
      total +
      polygon.reduce(
        (sum, ring, i) => sum + (i === 0 ? 1 : -1) * Math.abs(signedArea(ring)),
        0,
      ),
    0,
  );

const marked = (markings: readonly { polygon: Polygon }[], point: Point) =>
  markings.some(({ polygon }) => polygonHas(polygon, point));

it("drops the lower decks and keeps a street's halves together", () => {
  const feature = (name: string) => ({
    type: "Feature",
    properties: { name },
    geometry: {
      type: "LineString",
      coordinates: [
        [1, 2],
        [3, 4],
      ],
    },
  });
  const source = {
    type: "FeatureCollection",
    features: [
      "N State St",
      "Lower W Wacker Dr",
      "E Lower Wacker Dr",
      "Upper E Wacker Dr",
    ].map(feature),
  };

  const roads = parseRoads(source, ROAD_CLASS.local, (x, y) => [x, y]);

  expect(roads.map(({ street }) => street)).toEqual(["State St", "Wacker Dr"]);
});

it("refuses a truncated answer", () => {
  expect(() =>
    parseRoads(
      { exceededTransferLimit: true, features: [] },
      ROAD_CLASS.local,
      (x, y) => [x, y],
    ),
  ).toThrow("truncated");
});

it("puts a crosswalk on each arm of a crossing and no lane line inside", () => {
  const markings = roadMarkings([east, north]);
  const walks = markings.filter(({ lanes }) => lanes === 0);
  const lanes = markings.filter(({ lanes }) => lanes > 0);

  expect(walks).toHaveLength(4);
  for (const point of [
    [8.5, 0],
    [-8.5, 0],
    [0, 8.5],
    [0, -8.5],
  ] as const) {
    expect(marked(walks, point)).toBe(true);
    expect(marked(lanes, point)).toBe(false);
  }
  expect(marked(lanes, [1, 1])).toBe(false);
  expect(marked(lanes, [50, 1])).toBe(true);
});

it("puts no crosswalk past the end of a street", () => {
  const stub = road("North", [
    [0, -100],
    [0, 0],
  ]);

  const walks = roadMarkings([east, stub]).filter(({ lanes }) => lanes === 0);

  expect(walks).toHaveLength(3);
});

it("splits the paving without losing or doubling any of it", () => {
  const { sidewalk, asphalt, markings } = paveRoads(
    paved,
    [east, north],
    extent,
  );
  const painted = markings.map(({ polygon }) => polygon);

  expect(area(sidewalk) + area(asphalt) + area(painted)).toBeCloseTo(40000, 0);
  // Two 13 m streets, 200 m long, crossing once.
  expect(area(asphalt) + area(painted)).toBeCloseTo(2 * 13 * 200 - 13 * 13, 0);
});

it("gives every marking triangle coordinates across its road", () => {
  const materials: Parameters<typeof roadSurfaces>[1] = [];
  const { layers, images, uvs } = roadSurfaces(
    paveRoads(paved, [east], extent),
    materials,
    7,
  );
  const textured = layers.filter(({ material }) => images.has(material));

  expect(textured.length).toBeGreaterThan(0);
  for (const layer of textured) {
    expect(materials[layer.material]?.albedo).toEqual(
      vec3(PAINT_ALBEDO, PAINT_ALBEDO, PAINT_ALBEDO),
    );
    const uv = uvs.get(layer) ?? [];
    for (const u of [uv[0], uv[2], uv[4]]) {
      expect(u).toBeGreaterThanOrEqual(-0.001);
      expect(u).toBeLessThanOrEqual(1.001);
    }
  }
});

it("draws one line between each pair of lanes, dashed", () => {
  const { width, rgba } = laneImage(3);
  const bright = (x: number, y: number) => rgba[(y * width + x) * 4] === 255;
  const lines = Array.from({ length: width }, (_, x) => x).filter(
    (x) => bright(x, 0) && !bright(x - 1, 0),
  );

  expect(lines).toHaveLength(2);
  expect(lines.some((x) => bright(x, width - 1))).toBe(false);
});

it("joins a street's pieces end to end and straightens them", () => {
  const pieces = [
    road("East", [
      [0, 0],
      [50, 0.5],
    ]),
    road("East", [
      [100, 0],
      [50, 0.5],
    ]),
    road("North", [
      [100, 0],
      [100, 50],
      [130, 80],
    ]),
  ];

  // Which end comes first does not matter to the surfaces.
  const lines = chainRoads(pieces).map(({ line }) =>
    [...line].sort(([ax, ay], [bx, by]) => ax - bx || ay - by),
  );
  expect(lines).toEqual([
    [
      [0, 0],
      [100, 0],
    ],
    [
      [100, 0],
      [100, 50],
      [130, 80],
    ],
  ]);
});

it("widens the named park drives past their class", () => {
  expect(roadWidth(east)).toBe(13);
  expect(roadWidth({ ...east, name: "S Columbus Dr" })).toBe(28);
});

it("keeps the paving's edge where its neighbours have it", () => {
  const off = 99.9;
  const square: Polygon = [
    [
      [-off, -off],
      [off, -off],
      [off, off],
      [-off, off],
    ],
  ];

  const { sidewalk } = paveRoads([square], [east, north], extent);
  const reach = Math.max(...sidewalk.flat(3).map((value) => Math.abs(value)));

  expect(reach).toBeCloseTo(off, 2);
});

it("keeps all four crosswalks where streets cross at a slant", () => {
  const slant = road("North", [
    [-36.4, -100],
    [36.4, 100],
  ]);

  const walks = roadMarkings([east, slant]).filter(({ lanes }) => lanes === 0);

  expect(walks).toHaveLength(4);
});

it("never lays one crosswalk over another", () => {
  const second = road("Other", [
    [19.95, -100],
    [19.95, 100],
  ]);
  const walks = roadMarkings([east, north, second]).filter(
    ({ lanes }) => lanes === 0,
  );
  const shared = walks.flatMap(({ polygon }, i) =>
    walks.slice(i + 1).flatMap((walk) =>
      polygonClipping.intersection(
        polygon.map((ring) => ring.map(([x, y]): [number, number] => [x, y])),
        walk.polygon.map((ring) =>
          ring.map(([x, y]): [number, number] => [x, y]),
        ),
      ),
    ),
  );

  expect(walks.length).toBeGreaterThan(4);
  expect(shared).toEqual([]);
});

it("keeps the far point of a road that turns back on itself", () => {
  const hairpin = road("East", [
    [0, 0],
    [30, 1],
    [10, 0],
  ]);

  expect(chainRoads([hairpin])[0]?.line).toHaveLength(3);
});

it("shares a drive's width only where it is drawn as two lines", () => {
  const drive = (x: number, from: number, to: number) =>
    road("S Columbus Dr", [
      [x, from],
      [x, to],
    ]);
  const roads = markDivided([
    drive(0, -100, 0),
    drive(0, 0, 100),
    drive(16, 0, 100),
  ]);

  expect(roads.map(roadWidth)).toEqual([28, 13, 13]);
});

it("widens a drive listed without its direction", () => {
  expect(roadWidth({ ...east, name: "Jackson Dr" })).toBe(21);
  expect(roadWidth({ ...east, name: "Balbo Ave" })).toBe(22);
});

it("does not join a divided piece to a single one", () => {
  const single = road("East", [
    [0, 0],
    [50, 0],
  ]);
  const half = {
    ...road("East", [
      [50, 0],
      [100, 0],
    ]),
    divided: true,
  };

  expect(chainRoads([single, half])).toHaveLength(2);
});

it("covers a surface that snapping folded back on itself", () => {
  // Cut from the real network: its second edge runs back along its first.
  const folded: Polygon = [
    [
      [-225, -1028.3388671875],
      [-224.580078125, -1028.3876953125],
      [-224.8330078125, -1028.3583984375],
      [-224.537109375, -1027.6435546875],
      [-224.7958984375, -1027.01953125],
      [-225, -1027.0400390625],
    ],
  ];

  const { layers } = roadSurfaces(
    {
      sidewalk: [folded],
      asphalt: [],
      markings: [],
      quayAsphalt: [],
      quayMarkings: [],
      quaySidewalk: [],
    },
    [],
    0,
  );

  expect(layers.length).toBeGreaterThan(0);
});

const lake: Polygon[] = [
  [
    [
      [-100, -100],
      [100, -100],
      [100, 100],
      [-100, 100],
    ],
  ],
];
const groundAlong = (below: (x: number) => boolean = () => false) => {
  const returns = groundReturns(100);
  for (let x = -90; x < 90; x += 1) {
    for (const y of [-2, 0, 2]) returns.add(x, y);
  }
  return returns.besideRoads([east], (x) => below(x));
};
const lifted = (cells: Polygon[], water: Polygon[], paved: Polygon[] = []) => {
  const { quayAsphalt, quayMarkings } = paveRoads(paved, [east], extent, {
    cells,
    water,
  });
  return area(quayAsphalt) + area(quayMarkings.map((m) => m.polygon));
};

it("draws a road over water only where the survey found ground", () => {
  expect(lifted(groundAlong(), lake)).toBeGreaterThan(500);
  expect(
    lifted(
      groundReturns(100).besideRoads([east], () => false),
      lake,
    ),
  ).toBe(0);
});

it("also lifts the ground the survey found beside the lanes", () => {
  const returns = groundReturns(100);
  for (let x = -90; x < 90; x += 1) {
    for (const y of [-2, 0, 2, 8]) returns.add(x, y);
  }
  const cells = returns.besideRoads([east], () => false);
  const { quayAsphalt, quayMarkings, quaySidewalk } = paveRoads(
    [],
    [east],
    extent,
    { cells, water: lake },
  );
  const drawn =
    area(quaySidewalk) +
    area(quayAsphalt) +
    area(quayMarkings.map((m) => m.polygon));

  expect(area(quaySidewalk)).toBeGreaterThan(0);
  expect(Math.abs(drawn - area(cells))).toBeLessThan(1);
  expect(
    area(
      paveRoads([], [east], extent, { cells: [], water: lake }).quaySidewalk,
    ),
  ).toBe(0);
});

it("leaves a road on dry ground that is not paving to the ground", () => {
  const lawnOnly: Polygon[] = [];

  expect(lifted(groundAlong(), lawnOnly)).toBe(0);
});

it("lifts a road only over the water, not the dry ground beside it", () => {
  const east100: Polygon[] = [
    [
      [
        [0, -100],
        [100, -100],
        [100, 100],
        [0, 100],
      ],
    ],
  ];
  const whole = lifted(groundAlong(), lake);

  const half = lifted(groundAlong(), east100);

  expect(half).toBeGreaterThan(whole * 0.45);
  expect(half).toBeLessThan(whole * 0.55);
});

it("draws no road on the water below a bridge", () => {
  expect(
    lifted(
      groundAlong((x) => x > 0),
      lake,
    ),
  ).toBeLessThan(lifted(groundAlong(), lake) / 2 + 1);
});

it("lifts the ground beside a quay road above the water, in the sidewalk material", () => {
  const square: Polygon = [
    [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ],
  ];
  const { layers } = roadSurfaces(
    {
      sidewalk: [],
      asphalt: [],
      markings: [],
      quayAsphalt: [],
      quayMarkings: [],
      quaySidewalk: [square],
    },
    [],
    7,
  );

  expect(layers.length).toBeGreaterThan(0);
  expect(layers.every(({ triangle }) => triangle.corners[2] === 0.1)).toBe(
    true,
  );
  expect(layers.every(({ material }) => material === 7)).toBe(true);
});

it("lifts the road on a quay above the water", () => {
  const { layers } = roadSurfaces(
    {
      sidewalk: [],
      asphalt: [],
      markings: [],
      quayAsphalt: [
        [
          [
            [0, 0],
            [10, 0],
            [10, 10],
            [0, 10],
          ],
        ],
      ],
      quayMarkings: [],
      quaySidewalk: [],
    },
    [],
    0,
  );

  expect(layers.length).toBeGreaterThan(0);
  expect(layers.every(({ triangle }) => triangle.corners[2] === 0.1)).toBe(
    true,
  );
});
