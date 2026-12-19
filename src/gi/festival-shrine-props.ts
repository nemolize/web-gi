import {
  appendGoods,
  STALL_KINDS,
  type StallKind,
} from "@/gi/festival-shrine-goods";
import {
  LANTERN_FRAME_ID,
  LANTERN_PAPER_ID,
  LANTERN_RED_ID,
  materialId,
  type MaterialName,
  MATERIALS,
} from "@/gi/festival-shrine-materials";
import type {
  Builder,
  Point,
  ShapeSink,
  TriangleRange,
} from "@/gi/festival-shrine-shapes";
import {
  appendBox,
  appendFrustum,
  appendQuadFacing,
  appendShadedMesh,
  jitter,
  part,
} from "@/gi/festival-shrine-shapes";
import {
  type Curve,
  curveOffset,
  curveSlope,
  ESTATE_PADS,
  padPathPoints,
  terrainHeight,
} from "@/gi/festival-shrine-terrain";
import { nearWater } from "@/gi/festival-shrine-water";
import { vec3 } from "@/gi/math";
import { icosphere } from "@/gi/mesh-shapes";

export type Hung = {
  readonly x: number;
  readonly top: number;
  readonly z: number;
  readonly red?: boolean;
  readonly bare?: boolean;
};

const appendLantern = (
  builder: Builder,
  { x, top, z, red, bare }: Hung,
): void => {
  const { sink, random } = builder;
  if (bare === true) {
    appendFrustum(sink, red === true ? LANTERN_RED_ID : LANTERN_PAPER_ID, {
      cx: x,
      cz: z,
      y0: top - 0.5,
      y1: top,
      r0: red === true ? 0.2 : 0.21,
      r1: red === true ? 0.2 : 0.21,
      sides: red === true ? 6 : 4,
      rotation: Math.PI / 4,
    });
    return;
  }
  const frame = LANTERN_FRAME_ID;
  const drop = 0.25 + random() * 0.08;
  const half = 0.15;
  const paperTop = top - drop - 0.04;
  const paperBottom = paperTop - 0.5;
  appendBox(
    sink,
    frame,
    [x - 0.008, top - drop, z - 0.008],
    [x + 0.008, top, z + 0.008],
  );
  appendBox(
    sink,
    frame,
    [x - half - 0.02, paperTop, z - half - 0.02],
    [x + half + 0.02, paperTop + 0.04, z + half + 0.02],
  );
  appendBox(
    sink,
    frame,
    [x - half - 0.02, paperBottom - 0.04, z - half - 0.02],
    [x + half + 0.02, paperBottom, z + half + 0.02],
  );
  if (red === true) {
    appendFrustum(sink, LANTERN_RED_ID, {
      cx: x,
      cz: z,
      y0: paperBottom,
      y1: paperTop,
      r0: 0.17,
      r1: 0.17,
      sides: 8,
      smooth: true,
    });
    return;
  }
  appendFrustum(sink, LANTERN_PAPER_ID, {
    cx: x,
    cz: z,
    y0: paperBottom,
    y1: paperTop,
    r0: half * Math.SQRT2,
    r1: half * Math.SQRT2,
    sides: 4,
    rotation: Math.PI / 4,
  });
};

export const appendLanternRange = (
  builder: Builder,
  hung: Hung,
): TriangleRange =>
  part(builder, () => {
    appendLantern(builder, hung);
  });

const POLE_HEIGHT = 3.2;
const ARM_LENGTH = 0.8;

export const appendLanternPole = (
  builder: Builder,
  x: number,
  z: number,
  armDirection: 1 | -1,
  red = false,
): TriangleRange => {
  const { sink } = builder;
  const wood = materialId("darkWood");
  const tipX = x + armDirection * ARM_LENGTH;
  return part(builder, () => {
    appendBox(
      sink,
      wood,
      [x - 0.07, 0, z - 0.07],
      [x + 0.07, POLE_HEIGHT, z + 0.07],
    );
    appendBox(
      sink,
      wood,
      [Math.min(x, tipX), POLE_HEIGHT - 0.05, z - 0.04],
      [Math.max(x, tipX), POLE_HEIGHT, z + 0.04],
    );
    appendLantern(builder, { x: tipX, top: POLE_HEIGHT - 0.05, z, red });
  });
};

export type StallLook = {
  readonly yaw: number;
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  readonly lift: number;
  readonly valence: number;
  readonly wall: MaterialName;
  readonly signs: 1 | 2 | 3;
  readonly shelf: boolean;
  readonly banner: 0 | 1 | -1;
};

export type StallSite = {
  readonly cx: number;
  readonly cz: number;
  readonly axis: "x" | "z";
  readonly front: 1 | -1;
  readonly lit: boolean;
  readonly far: boolean;
  readonly red: boolean;
  readonly kind: StallKind;
  readonly awning: readonly [MaterialName, MaterialName];
  readonly look: StallLook;
  readonly ground: number;
};

const AWNINGS: readonly (readonly [MaterialName, MaterialName])[] = [
  ["clothRed", "clothWhite"],
  ["indigo", "clothWhite"],
  ["goodsGold", "clothWhite"],
  ["bamboo", "clothWhite"],
];

type StallRow = {
  readonly axis: "x" | "z";
  readonly fixed: number;
  readonly front: 1 | -1;
  readonly from: number;
  readonly to: number;
  readonly curve?: Curve;
};

const STALL_STEP = 3.3;

export const NEAR_LANES: readonly (readonly [
  number,
  number,
  number,
  number,
])[] = [
  [-42, -5.4, -1.7, 1.7],
  [5.4, 42, 12.3, 15.7],
  [-42, -5.4, 6.3, 9.7],
  [5.4, 42, 20.3, 23.7],
];

const onNearLane = (x: number, z: number): boolean =>
  NEAR_LANES.some(([x0, x1, z0, z1]) => x > x0 && x < x1 && z > z0 && z < z1);

const onPadPath = (x: number, z: number): boolean =>
  ESTATE_PADS.some((pad) =>
    padPathPoints(pad).some(([px, pz]) => Math.hypot(px - x, pz - z) < 2.8),
  );

const NEAR_CURVES: readonly Curve[] = [
  { amplitude: 0.9, wavelength: 9, phase: 0.3 },
  { amplitude: 1.2, wavelength: 11, phase: 1.9 },
  { amplitude: 1, wavelength: 8, phase: 3.2 },
  { amplitude: 1.3, wavelength: 12, phase: 4.4 },
] as const;

const nearCurve = (index: number): Curve =>
  NEAR_CURVES[index % NEAR_CURVES.length] ??
  NEAR_CURVES[0] ?? {
    amplitude: 0,
    wavelength: 1,
    phase: 0,
  };

const STALL_ROWS: readonly StallRow[] = [
  {
    axis: "x",
    fixed: -8.5,
    front: 1,
    from: 25.5,
    to: -10.8,
    curve: nearCurve(0),
  },
  {
    axis: "x",
    fixed: 8.5,
    front: -1,
    from: 25.5,
    to: 15.6,
    curve: nearCurve(1),
  },
  { axis: "x", fixed: 10, front: -1, from: -20, to: -34, curve: nearCurve(2) },
  {
    axis: "z",
    fixed: 2.5,
    front: -1,
    from: -12.5,
    to: -34,
    curve: nearCurve(3),
  },
  {
    axis: "z",
    fixed: -2.5,
    front: 1,
    from: -12.5,
    to: -34,
    curve: nearCurve(3),
  },
  {
    axis: "z",
    fixed: 16.5,
    front: -1,
    from: 12.5,
    to: 34,
    curve: nearCurve(0),
  },
  { axis: "z", fixed: 11.5, front: 1, from: 12.5, to: 34, curve: nearCurve(0) },
  {
    axis: "z",
    fixed: 10.5,
    front: -1,
    from: -12.5,
    to: -34,
    curve: nearCurve(1),
  },
  {
    axis: "z",
    fixed: 5.5,
    front: 1,
    from: -12.5,
    to: -34,
    curve: nearCurve(1),
  },
  {
    axis: "z",
    fixed: 24.5,
    front: -1,
    from: 12.5,
    to: 34,
    curve: nearCurve(2),
  },
  { axis: "z", fixed: 19.5, front: 1, from: 12.5, to: 34, curve: nearCurve(2) },
];

const FAR_KEEP_CLEAR: readonly (readonly [number, number, number, number])[] = [
  [26, 34, -42, -26],
];
const FAR_STEP = 4.5;
export const FAR_LANES = [
  { x: 40, from: 112 },
  { x: 54, from: 112 },
  { x: 68, from: 112 },
  { x: 82, from: 112 },
] as const;
export const LANE_GAP = 5;
export const LANE_WIDTH = 1.9;
export const FAR_END = -96;
export const AVENUE_FAR_FROM = 190;

export const laneCurve = (side: 1 | -1): Curve => ({
  amplitude: 5,
  wavelength: 50,
  phase: side < 0 ? 2.4 : 0,
});

export const onFarLane = (x: number, z: number, margin: number): boolean =>
  FAR_LANES.some(({ x: laneX, from }) =>
    ([-1, 1] as const).some(
      (side) =>
        z < from &&
        z > FAR_END &&
        Math.abs(
          x - (side * (laneX + LANE_GAP / 2) + curveOffset(laneCurve(side), z)),
        ) <
          LANE_WIDTH + margin,
    ),
  );

export const CONNECTOR_Z = 112;
const ROAD_JOIN_Z = 117;
const ROAD_JOIN_X = 6;
const CONNECTOR_STEPS = 8;

export const connectorPoints = (
  side: 1 | -1,
): (readonly [number, number])[] => {
  const heads: (readonly [number, number])[] = FAR_LANES.map(({ x }) => [
    side * (x + LANE_GAP / 2) + curveOffset(laneCurve(side), CONNECTOR_Z),
    CONNECTOR_Z,
  ]);
  const stops = [
    ...heads.reverse(),
    [side * ROAD_JOIN_X, ROAD_JOIN_Z] as const,
  ];
  const points: (readonly [number, number])[] = [];
  stops.forEach((from, i) => {
    const to = stops[i + 1];
    if (to === undefined) return;
    for (let step = 0; step < CONNECTOR_STEPS; step++) {
      const t = step / CONNECTOR_STEPS;
      points.push([
        from[0] + (to[0] - from[0]) * t,
        from[1] + (to[1] - from[1]) * t + 1.8 * Math.sin(Math.PI * t),
      ]);
    }
  });
  const last = stops[stops.length - 1];
  if (last !== undefined) points.push(last);
  return points;
};

const CONNECTORS = [1, -1].flatMap((side) =>
  connectorPoints(side === 1 ? 1 : -1),
);

const onConnector = (x: number, z: number): boolean =>
  CONNECTORS.some(([px, pz]) => Math.hypot(px - x, pz - z) < 3.4);

const FAR_ROWS: readonly StallRow[] = [
  ...FAR_LANES.flatMap(({ x, from }) =>
    (
      [
        [1, -1],
        [-1, 1],
      ] as const
    ).flatMap(([side, inward]): StallRow[] => {
      const curve = laneCurve(side);
      return [
        { axis: "x", fixed: side * x, front: side, from, to: FAR_END, curve },
        {
          axis: "x",
          fixed: side * (x + LANE_GAP),
          front: inward,
          from,
          to: FAR_END,
          curve,
        },
      ];
    }),
  ),
  {
    axis: "x",
    fixed: -8.5,
    front: 1,
    from: AVENUE_FAR_FROM,
    to: 29,
    curve: { amplitude: 0.7, wavelength: 18, phase: 0.4 },
  },
  {
    axis: "x",
    fixed: 8.5,
    front: -1,
    from: AVENUE_FAR_FROM,
    to: 29,
    curve: { amplitude: 0.7, wavelength: 21, phase: 2.1 },
  },
];

const rowPositions = ({ from, to }: StallRow, step: number): number[] => {
  const direction = to < from ? -1 : 1;
  const count = Math.floor(Math.abs(to - from) / step) + 1;
  return Array.from({ length: count }, (_, i) => from + direction * i * step);
};

const FAR_CLEARANCE = 2.2;

const unitHash = (a: number, b: number, k: number): number => {
  let h =
    Math.imul(Math.round(a * 13), 374761393) ^
    Math.imul(Math.round(b * 13), 668265263) ^
    Math.imul(k, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

const WALLS: readonly MaterialName[] = [
  "darkWood",
  "darkWood",
  "indigo",
  "clothRed",
  "straw",
];

const spread = (h: number, half: number): number => (h * 2 - 1) * half;

const gapAt = (x: number, z: number): boolean => unitHash(x, z, 1) < 0.04;

const siteOf = (row: StallRow, along: number, far: boolean): StallSite => {
  const slide = spread(unitHash(row.fixed, along, 2), 0.5);
  const depth = spread(unitHash(row.fixed, along, 3), 0.3);
  const bend = row.curve === undefined ? 0 : curveOffset(row.curve, along);
  const heading =
    row.curve === undefined
      ? 0
      : row.front * Math.atan(curveSlope(row.curve, along));
  const fixed = row.fixed + bend + depth * row.front;
  const x = row.axis === "x" ? fixed : along + slide;
  const z = row.axis === "x" ? along + slide : fixed;
  const h = (k: number): number => unitHash(x, z, 10 + k);
  const banner = h(8) < 0.25 ? (h(9) < 0.5 ? 1 : -1) : 0;
  return {
    cx: x,
    cz: z,
    ground: terrainHeight(x, z),
    axis: row.axis,
    front: row.front,
    lit: true,
    far,
    red: h(0) < 0.34,
    kind: STALL_KINDS[Math.floor(h(1) * STALL_KINDS.length)] ?? "goldfish",
    awning: AWNINGS[Math.floor(h(2) * AWNINGS.length)] ??
      AWNINGS[0] ?? ["clothRed", "clothWhite"],
    look: {
      yaw: spread(h(3), 0.13) + heading,
      width: 0.78 + h(4) * 0.34,
      height: 0.88 + h(5) * 0.28,
      depth: 0.85 + h(6) * 0.3,
      lift: spread(h(7), 0.16),
      valence: h(10),
      wall: WALLS[Math.floor(h(11) * WALLS.length)] ?? "darkWood",
      signs: h(12) < 0.3 ? 1 : h(12) < 0.65 ? 2 : 3,
      shelf: h(13) < 0.3,
      banner,
    },
  };
};

export const STALLS: readonly StallSite[] = [
  ...STALL_ROWS.flatMap((row) =>
    rowPositions(row, STALL_STEP)
      .map((along) => siteOf(row, along, false))
      .filter(
        ({ cx, cz }) =>
          !nearWater(cx, cz, 1.8) &&
          !gapAt(cx, cz) &&
          !onNearLane(cx, cz) &&
          !onPadPath(cx, cz),
      ),
  ),
  ...FAR_ROWS.flatMap((row) =>
    rowPositions(row, FAR_STEP)
      .map((along) => siteOf(row, along, true))
      .filter(
        ({ cx, cz }) =>
          !gapAt(cx, cz) &&
          !onConnector(cx, cz) &&
          !onNearLane(cx, cz) &&
          !onPadPath(cx, cz) &&
          !nearWater(cx, cz, FAR_CLEARANCE) &&
          !FAR_KEEP_CLEAR.some(
            ([x0, x1, z0, z1]) => cx > x0 && cx < x1 && cz > z0 && cz < z1,
          ),
      ),
  ),
];

const STALL_HALF_WIDTH = 1.5;
const AWNING_STRIPS = 6;

const appendOrientedBox = (
  sink: ShapeSink,
  material: number,
  corner: (lx: number, y: number, lz: number) => Point,
  lo: Point,
  hi: Point,
  withBottom: boolean,
): void => {
  const at = (ix: 0 | 1, iy: 0 | 1, iz: 0 | 1): Point =>
    corner(
      ix === 0 ? lo[0] : hi[0],
      iy === 0 ? lo[1] : hi[1],
      iz === 0 ? lo[2] : hi[2],
    );
  const centre = corner(
    (lo[0] + hi[0]) / 2,
    (lo[1] + hi[1]) / 2,
    (lo[2] + hi[2]) / 2,
  );
  const face = (a: Point, b: Point, c: Point, d: Point): void => {
    const mid: Point = [
      (a[0] + b[0] + c[0] + d[0]) / 4 - centre[0],
      (a[1] + b[1] + c[1] + d[1]) / 4 - centre[1],
      (a[2] + b[2] + c[2] + d[2]) / 4 - centre[2],
    ];
    appendQuadFacing(sink, material, a, b, c, d, mid);
  };
  face(at(0, 1, 0), at(0, 1, 1), at(1, 1, 1), at(1, 1, 0));
  face(at(1, 0, 0), at(1, 1, 0), at(1, 1, 1), at(1, 0, 1));
  face(at(0, 0, 0), at(0, 1, 0), at(0, 1, 1), at(0, 0, 1));
  face(at(0, 0, 1), at(0, 1, 1), at(1, 1, 1), at(1, 0, 1));
  face(at(0, 0, 0), at(0, 1, 0), at(1, 1, 0), at(1, 0, 0));
  if (withBottom) face(at(0, 0, 0), at(1, 0, 0), at(1, 0, 1), at(0, 0, 1));
};

export const appendStall = (
  { sink, random }: Builder,
  { cx, cz, ground, axis, front, lit, far, red, kind, awning, look }: StallSite,
): Hung[] => {
  const cos = Math.cos(look.yaw);
  const sin = Math.sin(look.yaw);
  const world = (lx: number, y: number, lz: number): Point => {
    const a = lx * look.width;
    const b = lz * look.depth;
    const along = a * cos - b * sin;
    const out = a * sin + b * cos;
    const lifted = ground + y * look.height;
    return axis === "x"
      ? [cx + front * out, lifted, cz + along]
      : [cx + along, lifted, cz + front * out];
  };
  const box = (material: MaterialName, lo: Point, hi: Point): void => {
    appendOrientedBox(sink, materialId(material), world, lo, hi, true);
  };
  const flat = (material: MaterialName, lo: Point, hi: Point): void => {
    appendOrientedBox(sink, materialId(material), world, lo, hi, false);
  };
  const towardFront: Point = axis === "x" ? [front, 0, 0] : [0, 0, front];
  const rear = 2.6 + look.lift;
  const eave = 2.3 + look.lift;
  const hem = eave - 0.15 - 0.2 * look.valence;
  if (far) {
    flat("darkWood", [-STALL_HALF_WIDTH, 0, 0.1], [STALL_HALF_WIDTH, 1, 0.8]);
    appendQuadFacing(
      sink,
      materialId(look.wall === "straw" ? "indigo" : look.wall),
      world(-STALL_HALF_WIDTH, 0, -0.75),
      world(STALL_HALF_WIDTH, 0, -0.75),
      world(STALL_HALF_WIDTH, 2.4, -0.75),
      world(-STALL_HALF_WIDTH, 2.4, -0.75),
      towardFront,
    );
    for (const [index, half] of [-1, 1].entries())
      appendQuadFacing(
        sink,
        materialId(awning[index] ?? awning[0]),
        world(half === -1 ? -STALL_HALF_WIDTH : 0, rear, -0.9),
        world(half === -1 ? 0 : STALL_HALF_WIDTH, rear, -0.9),
        world(half === -1 ? 0 : STALL_HALF_WIDTH, hem, 1),
        world(half === -1 ? -STALL_HALF_WIDTH : 0, hem, 1),
        [0, 1, 0],
      );
    const [lx, top, lz] = world(0, hem, 0.95);
    return [{ x: lx, top, z: lz, red, bare: true }];
  }
  box("darkWood", [-STALL_HALF_WIDTH, 0, 0.1], [STALL_HALF_WIDTH, 1, 0.8]);
  box(look.wall, [-STALL_HALF_WIDTH, 0, -0.8], [STALL_HALF_WIDTH, 2.4, -0.7]);
  if (look.shelf) box("darkWood", [-1.3, 1.7, -0.7], [1.3, 1.78, -0.35]);
  for (const lx of [-1, 1])
    for (const [lz, height] of [
      [-0.75, rear],
      [0.85, eave],
    ] as const)
      box(
        "darkWood",
        [lx * 1.45 - 0.05, 0, lz - 0.05],
        [lx * 1.45 + 0.05, height, lz + 0.05],
      );
  if (look.banner !== 0) {
    const side = look.banner * 1.75;
    box("darkWood", [side - 0.03, 0, 0.85], [side + 0.03, 3.4, 0.91]);
    appendQuadFacing(
      sink,
      materialId(awning[0]),
      world(side, 3.3, 0.88),
      world(side - look.banner * 0.5, 3.3, 0.88),
      world(side - look.banner * 0.5, 2.5, 0.88),
      world(side, 2.5, 0.88),
      towardFront,
    );
  }
  const strip = (STALL_HALF_WIDTH * 2) / AWNING_STRIPS;
  for (let i = 0; i < AWNING_STRIPS; i++) {
    const material = materialId(i % 2 === 0 ? awning[0] : awning[1]);
    const lx0 = -STALL_HALF_WIDTH + i * strip;
    const lx1 = lx0 + strip;
    appendQuadFacing(
      sink,
      material,
      world(lx0, rear, -0.9),
      world(lx1, rear, -0.9),
      world(lx1, eave, 1),
      world(lx0, eave, 1),
      [0, 1, 0],
    );
    appendQuadFacing(
      sink,
      material,
      world(lx0, eave, 1),
      world(lx1, eave, 1),
      world(lx1, hem, 1),
      world(lx0, hem, 1),
      towardFront,
    );
  }
  appendQuadFacing(
    sink,
    materialId("clothWhite"),
    world(-STALL_HALF_WIDTH, rear - 0.02, -0.9),
    world(STALL_HALF_WIDTH, rear - 0.02, -0.9),
    world(STALL_HALF_WIDTH, eave - 0.02, 1),
    world(-STALL_HALF_WIDTH, eave - 0.02, 1),
    [0, -1, 0],
  );
  appendGoods(kind, { sink, random, at: world, box, front });
  const signs: readonly number[] =
    look.signs === 1 ? [0] : look.signs === 2 ? [-0.6, 0.6] : [-0.9, 0, 0.9];
  for (const lx of signs)
    box("indigo", [lx - 0.35, hem - 0.55, 0.98], [lx + 0.35, hem, 1.02]);
  if (!lit) {
    for (const side of [-1, 1]) {
      const [x, , z] = world(side * 1.3, 0, 0.95);
      appendBox(
        sink,
        LANTERN_FRAME_ID,
        [x - 0.17, 1.55, z - 0.17],
        [x + 0.17, 1.59, z + 0.17],
        false,
      );
      appendFrustum(sink, materialId("paperDim"), {
        cx: x,
        cz: z,
        y0: 1.1,
        y1: 1.55,
        r0: 0.17,
        r1: 0.19,
        sides: 6,
        smooth: true,
      });
    }
    return [];
  }
  return [-1, 1].map((side) => {
    const [x, top, z] = world(side * 1.3, eave - 0.25, 0.95);
    return { x, top, z, red };
  });
};

export const TREES: readonly (readonly [number, number])[] = [
  [-6.5, -27],
  [5, -32],
  [13, -29],
  [-24, -22],
  [24, -38],
  [-12, 14],
];

const BLOB_SUBDIVISIONS = 2;
const BLOBS_PER_TREE = 6;
const BLOSSOM_TINTS: readonly MaterialName[] = [
  "blossom",
  "blossomB",
  "blossomC",
];

export const appendTree = (
  { sink, random }: Builder,
  [tx, tz]: readonly [number, number],
  detailed = true,
): void => {
  const x = tx + jitter(random, 0.6);
  const z = tz + jitter(random, 0.6);
  const trunkHeight = 3 + random() * 1.2;
  appendFrustum(sink, materialId("trunk"), {
    cx: x,
    cz: z,
    y0: 0,
    y1: trunkHeight,
    r0: 0.4,
    r1: 0.22,
    sides: 8,
    smooth: true,
  });
  for (let blob = 0; blob < BLOBS_PER_TREE; blob++) {
    const radius = 1.3 + random() * 0.7;
    const angle = (2 * Math.PI * blob) / BLOBS_PER_TREE + random();
    const spread = blob === 0 ? 0 : 1 + random() * 0.7;
    const centre = vec3(
      x + spread * Math.cos(angle),
      trunkHeight + 0.2 + random() * 0.9,
      z + spread * Math.sin(angle),
    );
    const tint =
      BLOSSOM_TINTS[Math.floor(random() * BLOSSOM_TINTS.length)] ?? "blossom";
    appendShadedMesh(
      sink,
      materialId(tint),
      icosphere(
        vec3(0, 0, 0),
        radius,
        detailed ? BLOB_SUBDIVISIONS : 1,
        MATERIALS[tint],
        true,
      ),
      [centre.x, centre.y, centre.z],
    );
  }
};
