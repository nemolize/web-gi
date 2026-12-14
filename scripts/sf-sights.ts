import type { Point } from "./nyc-geojson";
import type { Layer } from "./plateau-mesh";
import { SIGHTS } from "./sf-geography";
import { houseLayers } from "./sf-houses";
import type { Materials } from "./sf-paint";
import { pyramidLayers } from "./sf-pyramid";
import { ribbon } from "./sf-roads";
import type { Height } from "./sf-solids";
import { around, box, rounded } from "./sf-solids";

const paintedLadies = (height: Height, materials: Materials): Layer[] => {
  const [x, y] = SIGHTS.lawn;
  const lawn = ribbon(
    [
      [x + 45, y - 100],
      [x + 45, y + 100],
    ],
    height,
    { width: 80, lift: 2 },
    materials.park,
  );
  const walls = [
    materials.pink,
    materials.blue,
    materials.cream,
    materials.sage,
    materials.lavender,
    materials.coral,
  ];
  return [
    ...lawn,
    ...walls.flatMap((wall, i) =>
      houseLayers("gabled", [x - 14, y - 85 + i * 34], [1, 0], height, {
        wall,
        roof: i % 2 === 0 ? materials.slate : materials.brown,
        trim: materials.white,
        window: materials.window,
        door: materials.brown,
        stone: materials.rock,
      }),
    ),
  ];
};

export const lombardPlan = (): {
  readonly path: readonly Point[];
  readonly beds: readonly Point[];
} => {
  const [x, y] = SIGHTS.lombard;
  const path = Array.from({ length: 10 }, (_, i): Point => [
    x - 110 + i * 25,
    y + (i % 2 === 0 ? 38 : -38),
  ]);
  const beds = path.slice(1, -1).flatMap(([px, py]) => {
    const open = py > y ? -1 : 1;
    return [22, 35].map((reach): Point => [px, y + open * reach]);
  });
  return { path, beds };
};

const lombard = (height: Height, materials: Materials): Layer[] => {
  const [x, y] = SIGHTS.lombard;
  const { path, beds } = lombardPlan();
  const blooms = [
    materials.pink,
    materials.lavender,
    materials.coral,
    materials.cream,
    materials.green,
  ];
  const flowers = beds.flatMap((at, i) =>
    box([...at, height(at) - 1], [9, 9, 12], blooms[i % blooms.length] ?? 0),
  );
  const lawn = ribbon(
    [
      [x - 122, y],
      [x + 127, y],
    ],
    height,
    { width: 108, lift: 3 },
    materials.park,
  );
  return [
    ...lawn,
    ...ribbon(path, height, { width: 24, lift: 6 }, materials.trim),
    ...ribbon(path, height, { width: 18, lift: 7 }, materials.roof),
    ...flowers,
  ];
};

const palace = (height: Height, materials: Materials): Layer[] => {
  const [x, y] = SIGHTS.palace;
  const base = height(SIGHTS.palace);
  const column = (cx: number, cy: number, high: number) =>
    box([cx, cy, height([cx, cy]) - 2], [6, 6, high], materials.trim);
  const lagoon: Point = [x + 62, y + 30];
  const dome = rounded(
    [0, 1, 2].flatMap((n) =>
      pyramidLayers(
        around([x, y], 34 - n * 4, 12),
        base + 54 + n * 7,
        base + 74 + n * 9,
        materials.coral,
      ),
    ),
  );
  return [
    ...ribbon(
      [
        [lagoon[0], lagoon[1] - 26],
        [lagoon[0], lagoon[1] + 26],
      ],
      () => height(lagoon) + 3,
      { width: 46, lift: 0 },
      materials.blue,
    ),
    ...around([x, y], 30, 8).flatMap(([cx, cy]) => column(cx, cy, 44)),
    ...box([x, y, base + 42], [74, 74, 12], materials.cream),
    ...dome,
    ...Array.from({ length: 7 }, (_, i) => i).flatMap((i) => [
      ...column(x - 50 - i * 12, y + 8 + i * 4, 30),
      ...column(x + 10 + i * 4, y - 50 - i * 12, 30),
    ]),
    ...box([x - 86, y + 20, base + 28], [80, 8, 6], materials.cream),
    ...box([x + 22, y - 86, base + 28], [8, 80, 6], materials.cream),
    ...pyramidLayers(
      around([x, y], 6, 6),
      base + 90,
      base + 104,
      materials.white,
    ),
  ];
};

export const sightLayers = (height: Height, materials: Materials): Layer[] => [
  ...paintedLadies(height, materials),
  ...lombard(height, materials),
  ...palace(height, materials),
];
