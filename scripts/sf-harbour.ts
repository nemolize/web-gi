import { vec3 } from "@/gi/math";

import type { Point } from "./nyc-geojson";
import type { Layer } from "./plateau-mesh";
import type { Materials } from "./sf-paint";
import { pyramidLayers } from "./sf-pyramid";
import { beam, box, quad } from "./sf-solids";

// Everything here juts out to sea from the drawn shore.

const toward = (
  [x, y]: Point,
  [dx, dy]: Point,
): ((along: number, across: number) => Point) => {
  const size = Math.hypot(dx, dy);
  const [ux, uy] = [dx / size, dy / size];
  return (along, across) => [
    x + ux * along - uy * across,
    y + uy * along + ux * across,
  ];
};

const bar = (
  at: (along: number, across: number) => Point,
  [from, to]: Point,
  across: number,
  [wide, high]: Point,
  z: number,
  material: number,
): Layer[] =>
  beam(
    vec3(...at(from, across), z),
    vec3(...at(to, across), z),
    wide,
    high,
    material,
  );

export const boatLayers = (
  centre: Point,
  heading: Point,
  length: number,
  material: {
    readonly hull: number;
    readonly cabin: number;
    readonly mast?: number;
  },
  waterline = 0,
): Layer[] => {
  const at = toward(centre, heading);
  const half = length / 2;
  const layers = [
    ...bar(
      at,
      [-half, half],
      0,
      [length * 0.3, length * 0.13],
      waterline + length * 0.07,
      material.hull,
    ),
    ...bar(
      at,
      [-half * 0.55, half * 0.2],
      0,
      [length * 0.22, length * 0.14],
      waterline + length * 0.2,
      material.cabin,
    ),
  ];
  if (material.mast !== undefined) {
    const [x, y] = at(half * 0.45, 0);
    layers.push(
      ...box(
        [x, y, waterline + length * 0.1],
        [3, 3, length * 1.1],
        material.mast,
      ),
    );
  }
  return layers;
};

/** A plank pier; with `shed`, a gabled warehouse runs along it. */
export const pierLayers = (
  root: Point,
  heading: Point,
  length: number,
  materials: Materials,
  shed?: { readonly wall: number; readonly roof: number },
): Layer[] => {
  const at = toward(root, heading);
  const layers = bar(
    at,
    [-10, length],
    0,
    [shed ? 62 : 22, 5],
    5,
    materials.wood,
  );
  if (shed === undefined) return layers;
  const [from, to, half, eaves, ridge] = [14, length - 20, 22, 30, 50];
  layers.push(
    ...bar(
      at,
      [from, to],
      0,
      [half * 2, eaves - 7],
      (eaves + 7) / 2,
      shed.wall,
    ),
  );
  const corner = (along: number, across: number, z: number) =>
    vec3(...at(along, across), z);
  const [l0, l1] = [corner(from, half + 2, eaves), corner(to, half + 2, eaves)];
  const [r0, r1] = [
    corner(from, -half - 2, eaves),
    corner(to, -half - 2, eaves),
  ];
  const [m0, m1] = [corner(from, 0, ridge), corner(to, 0, ridge)];
  layers.push(
    ...quad([l0, m0, m1, l1], shed.roof),
    ...quad([m0, r0, r1, m1], shed.roof),
    ...quad([r1, l1, m1, m1], materials.white).slice(0, 1),
    ...quad([l0, r0, m0, m0], materials.white).slice(0, 1),
    ...bar(at, [to, to + 1], 0, [14, 16], 15, materials.brown),
  );
  return layers;
};

const crane = (root: Point, heading: Point, materials: Materials): Layer[] => {
  const at = toward(root, heading);
  const [x0, y0] = at(0, -24);
  const [x1, y1] = at(0, 24);
  return [
    ...box([x0, y0, 0], [8, 8, 105], materials.bridge),
    ...box([x1, y1, 0], [8, 8, 105], materials.bridge),
    ...bar(at, [-4, 4], 0, [64, 14], 112, materials.bridge),
    ...bar(at, [-20, 90], 0, [8, 7], 122, materials.bridge),
    ...bar(at, [70, 86], 0, [3, 44], 98, materials.dark),
  ];
};

const stack = (
  at: (along: number, across: number) => Point,
  [rows, columns]: Point,
  [along0, across0]: Point,
  z: number,
  colours: readonly number[],
): Layer[] =>
  Array.from({ length: rows * columns }, (_, i) => {
    const [row, column] = [Math.floor(i / columns), i % columns];
    const along = along0 + row * 24;
    const across = across0 + column * 17;
    const high = 1 + ((row * 5 + column * 3) % 3);
    return Array.from({ length: high }, (__, level) =>
      bar(
        at,
        [along, along + 21],
        across,
        [14, 11],
        z + 6 + level * 12,
        colours[(i + level * 2) % colours.length] ?? 0,
      ),
    ).flat();
  }).flat();

export const SHED_PIERS: readonly Point[] = [
  [790, -250],
  [802, -130],
  [806, -20],
  [790, 90],
];
export const MARINA_PIER: Point = [755, -365];
export const WHARF: { readonly root: Point; readonly from: number } = {
  root: [700, -500],
  from: -30,
};

export const harbourLayers = (materials: Materials): Layer[] => {
  const cargo = [
    materials.red,
    materials.blue,
    materials.cream,
    materials.mint,
    materials.pink,
    materials.white,
  ];
  const hulls = [
    materials.red,
    materials.blue,
    materials.teal,
    materials.cream,
  ];
  const east: Point = [1, 0];
  const sheds = [
    [materials.coral, materials.roof],
    [materials.white, materials.teal],
    [materials.peach, materials.roof],
    [materials.pink, materials.roof],
  ] as const;
  const wharf = toward(WHARF.root, [1, -0.55]);
  const ship = toward([955, -520], [0.3, 1]);
  const layers: Layer[] = [
    ...sheds.flatMap(([wall, roof], i) =>
      pierLayers(SHED_PIERS[i] ?? MARINA_PIER, east, 180, materials, {
        wall,
        roof,
      }),
    ),
    ...bar(wharf, [WHARF.from, 170], 0, [150, 7], 4, materials.rock),
    ...stack(wharf, [3, 6], [30, -52], 6, cargo),
    ...crane(wharf(150, -55), [1, -0.55], materials),
    ...crane(wharf(150, 45), [1, -0.55], materials),
    ...bar(ship, [-110, 110], 0, [56, 24], 12, materials.slate),
    ...bar(ship, [-112, 112], 0, [58, 7], 3, materials.red),
    ...bar(ship, [-100, -72], 0, [44, 46], 46, materials.white),
    ...stack(ship, [6, 3], [-60, -17], 24, cargo),
    ...pierLayers(MARINA_PIER, east, 165, materials),
  ];
  for (const [finger, along] of [30, 62, 94, 126].entries()) {
    layers.push(
      ...bar(
        toward([790, -365], east),
        [along, along + 6],
        0,
        [86, 4],
        5,
        materials.wood,
      ),
    );
    for (const [berth, across] of [-37, -20, 20, 37].entries()) {
      layers.push(
        ...boatLayers([790 + along + 14, -365 + across], [0.2, 1], 16, {
          hull: hulls[(finger + berth) % hulls.length] ?? 0,
          cabin: materials.white,
          mast: materials.white,
        }),
      );
    }
  }
  layers.push(...pierLayers([760, 345], [1, 0.45], 120, materials));
  const [cx, cy] = toward([760, 345], [1, 0.45])(108, 0);
  layers.push(
    ...box([cx, cy, 6], [46, 46, 20], materials.white),
    ...pyramidLayers(
      Array.from({ length: 8 }, (_, i): Point => [
        cx + 34 * Math.cos((Math.PI * i) / 4),
        cy + 34 * Math.sin((Math.PI * i) / 4),
      ]),
      26,
      54,
      materials.red,
    ),
  );
  for (const [raft, [x, y]] of [
    [890, 350],
    [915, 385],
    [860, 455],
    [925, 440],
  ].entries()) {
    layers.push(...box([x ?? 0, y ?? 0, 0], [30, 22, 4], materials.wood));
    for (let n = 0; n < 4; n++) {
      layers.push(
        ...boatLayers(
          [(x ?? 0) - 9 + n * 6, (y ?? 0) - 5 + ((raft + n) % 3) * 5],
          [1, (n % 3) - 1],
          13,
          { hull: materials.brown, cabin: materials.brown },
          4,
        ),
      );
    }
  }
  for (const [n, y] of [-195, -75, 35, 150, 290].entries()) {
    layers.push(
      ...boatLayers([848, y], [0.25, 1], 34, {
        hull: hulls[n % hulls.length] ?? 0,
        cabin: materials.white,
      }),
    );
  }
  layers.push(
    ...boatLayers([935, 215], [0.15, 1], 120, {
      hull: materials.white,
      cabin: materials.white,
      mast: materials.red,
    }),
  );
  return layers;
};
