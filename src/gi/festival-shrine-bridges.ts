import { appendHipRoof } from "@/gi/festival-shrine-extras";
import { materialId, type MaterialName } from "@/gi/festival-shrine-materials";
import type { Builder, Point, ShapeSink } from "@/gi/festival-shrine-shapes";
import {
  appendBox,
  appendFrustum,
  appendQuadFacing,
} from "@/gi/festival-shrine-shapes";
import { ISLANDS } from "@/gi/festival-shrine-water";

const appendSlab = (
  sink: ShapeSink,
  material: number,
  a: Point,
  b: Point,
  halfWidth: number,
  thickness: number,
): void => {
  const dx = b[0] - a[0];
  const dz = b[2] - a[2];
  const len = Math.hypot(dx, dz) || 1;
  const px = (-dz / len) * halfWidth;
  const pz = (dx / len) * halfWidth;
  const corner = (p: Point, side: number, drop: number): Point => [
    p[0] + px * side,
    p[1] - drop,
    p[2] + pz * side,
  ];
  const [a0, a1, b1, b0] = [
    corner(a, 1, 0),
    corner(a, -1, 0),
    corner(b, -1, 0),
    corner(b, 1, 0),
  ];
  const [c0, c1, d1, d0] = [
    corner(a, 1, thickness),
    corner(a, -1, thickness),
    corner(b, -1, thickness),
    corner(b, 1, thickness),
  ];
  appendQuadFacing(sink, material, a0, a1, b1, b0, [0, 1, 0]);
  appendQuadFacing(sink, material, c0, c1, d1, d0, [0, -1, 0]);
  appendQuadFacing(sink, material, a0, b0, d0, c0, [px, 0, pz]);
  appendQuadFacing(sink, material, a1, b1, d1, c1, [-px, 0, -pz]);
};

type Span = {
  readonly from: readonly [number, number];
  readonly to: readonly [number, number];
  readonly rise: number;
  readonly halfWidth: number;
  readonly segments: number;
  readonly deck: MaterialName;
  readonly rail: MaterialName;
};

export const appendArchBridge = ({ sink }: Builder, span: Span): void => {
  const { from, to, rise, halfWidth, segments } = span;
  const point = (t: number, lift: number): Point => [
    from[0] + (to[0] - from[0]) * t,
    0.12 + rise * Math.sin(Math.PI * t) + lift,
    from[1] + (to[1] - from[1]) * t,
  ];
  const dx = to[0] - from[0];
  const dz = to[1] - from[1];
  const len = Math.hypot(dx, dz) || 1;
  const px = (-dz / len) * (halfWidth - 0.08);
  const pz = (dx / len) * (halfWidth - 0.08);
  for (let i = 0; i < segments; i++) {
    appendSlab(
      sink,
      materialId(span.deck),
      point(i / segments, 0),
      point((i + 1) / segments, 0),
      halfWidth,
      0.22,
    );
    for (const side of [-1, 1]) {
      const a = point(i / segments, 0.85);
      const b = point((i + 1) / segments, 0.85);
      appendSlab(
        sink,
        materialId(span.rail),
        [a[0] + px * side, a[1], a[2] + pz * side],
        [b[0] + px * side, b[1], b[2] + pz * side],
        0.04,
        0.08,
      );
    }
  }
  for (let i = 0; i <= segments; i++) {
    const p = point(i / segments, 0);
    for (const side of [-1, 1])
      appendBox(
        sink,
        materialId(span.rail),
        [p[0] + px * side - 0.05, p[1], p[2] + pz * side - 0.05],
        [p[0] + px * side + 0.05, p[1] + 0.9, p[2] + pz * side + 0.05],
        false,
      );
  }
  for (const t of [0, 1]) {
    const p = point(t, 0);
    appendBox(
      sink,
      materialId("paving"),
      [p[0] - halfWidth, 0, p[2] - 0.3],
      [p[0] + halfWidth, p[1] + 0.05, p[2] + 0.3],
      false,
    );
  }
};

const appendZigzag = (
  { sink }: Builder,
  points: readonly (readonly [number, number])[],
  y: number,
): void => {
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i] ?? [0, 0];
    const b = points[i + 1] ?? a;
    appendSlab(
      sink,
      materialId("darkWood"),
      [a[0], y, a[1]],
      [b[0], y, b[1]],
      0.6,
      0.14,
    );
  }
  for (const [px, pz] of points)
    appendFrustum(sink, materialId("paving"), {
      cx: px,
      cz: pz,
      y0: 0,
      y1: y - 0.14,
      r0: 0.16,
      r1: 0.14,
      sides: 6,
    });
  const [first] = points;
  const last = points[points.length - 1];
  for (const end of [first, last])
    if (end !== undefined)
      appendBox(
        sink,
        materialId("paving"),
        [end[0] - 0.7, 0, end[1] - 0.7],
        [end[0] + 0.7, y - 0.14, end[1] + 0.7],
        false,
      );
};

const appendPine = (
  { sink }: Builder,
  x: number,
  z: number,
  height: number,
  base: number,
): void => {
  appendFrustum(sink, materialId("trunk"), {
    cx: x,
    cz: z,
    y0: base,
    y1: base + height,
    r0: 0.28,
    r1: 0.12,
    sides: 6,
    smooth: true,
  });
  for (let layer = 0; layer < 4; layer++) {
    const r = 1.9 - layer * 0.35;
    const y = base + height * 0.45 + layer * height * 0.16;
    appendFrustum(sink, materialId("cedar"), {
      cx: x + (layer % 2) * 0.3,
      cz: z,
      y0: y,
      y1: y + 0.45,
      r0: r,
      r1: r * 0.55,
      sides: 8,
      bottomCap: true,
      topCap: true,
    });
  }
};

const appendTeahouse = (builder: Builder, cx: number, cz: number): void => {
  const { sink } = builder;
  appendBox(
    sink,
    materialId("paving"),
    [cx - 2.4, 0.1, cz - 2],
    [cx + 2.4, 0.5, cz + 2],
    false,
  );
  appendBox(
    sink,
    materialId("darkWood"),
    [cx - 2.2, 0.5, cz - 1.8],
    [cx + 2.2, 0.62, cz + 1.8],
    false,
  );
  for (const x of [-1.9, 0, 1.9])
    for (const z of [-1.5, 1.5])
      appendFrustum(sink, materialId("darkWood"), {
        cx: cx + x,
        cz: cz + z,
        y0: 0.62,
        y1: 3.1,
        r0: 0.11,
        r1: 0.1,
        sides: 6,
      });
  appendBox(
    sink,
    materialId("plaster"),
    [cx - 1.8, 0.62, cz - 1.5],
    [cx + 1.8, 2.8, cz - 1.4],
    false,
  );
  for (let i = 0; i < 6; i++)
    appendBox(
      sink,
      materialId("darkWood"),
      [cx - 1.8 + i * 0.7, 0.9, cz + 1.45],
      [cx - 1.75 + i * 0.7, 2.6, cz + 1.5],
      false,
    );
  appendHipRoof(
    builder,
    materialId("roofTile"),
    [cx - 3.4, cx + 3.4],
    [cz - 2.9, cz + 2.9],
    3.1,
    1.7,
    1.8,
  );
};

type Plan = readonly [number, number];

export const appendBridgesAndIslands = (builder: Builder): void => {
  appendArchBridge(builder, {
    from: [0, -12.6],
    to: [0, -17.4],
    rise: 0.7,
    halfWidth: 2.2,
    segments: 8,
    deck: "darkWood",
    rail: "vermilion",
  });
  appendArchBridge(builder, {
    from: [0, 13.2],
    to: [0, 18.4],
    rise: 0.7,
    halfWidth: 2.2,
    segments: 8,
    deck: "darkWood",
    rail: "vermilion",
  });
  appendArchBridge(builder, {
    from: [16.6, -17.8],
    to: [20.8, -17.8],
    rise: 0.45,
    halfWidth: 0.9,
    segments: 5,
    deck: "paving",
    rail: "paving",
  });
  appendArchBridge(builder, {
    from: [-29.6, -22.4],
    to: [-25.4, -22.4],
    rise: 0.7,
    halfWidth: 0.8,
    segments: 6,
    deck: "darkWood",
    rail: "vermilion",
  });
  appendArchBridge(builder, {
    from: [-29, 0],
    to: [-23.6, 0],
    rise: 0.4,
    halfWidth: 1.6,
    segments: 6,
    deck: "darkWood",
    rail: "vermilion",
  });
  appendArchBridge(builder, {
    from: [-30.4, 8],
    to: [-25, 8],
    rise: 0.4,
    halfWidth: 1.6,
    segments: 6,
    deck: "darkWood",
    rail: "vermilion",
  });
  const zigzagA: readonly Plan[] = [
    [7, -8],
    [10.2, -9.9],
    [12.4, -6.9],
    [14.9, -8],
  ];
  appendZigzag(builder, zigzagA, 0.5);
  const zigzagC: readonly Plan[] = [
    [10.8, -32],
    [16.4, -30.4],
    [18.6, -30.2],
    [20.9, -30.2],
  ];
  appendZigzag(builder, zigzagC, 0.5);
  const [teaIsland] = ISLANDS;
  if (teaIsland !== undefined) {
    appendTeahouse(builder, teaIsland.cx + 0.3, teaIsland.cz);
    appendPine(builder, teaIsland.cx - 3.3, teaIsland.cz + 1.4, 3.6, 0.1);
    appendPine(builder, teaIsland.cx + 3.4, teaIsland.cz - 1.2, 3, 0.1);
  }
  const shade = ISLANDS[1];
  if (shade !== undefined) appendPine(builder, shade.cx, shade.cz, 3.8, 0.1);
  for (const [x, z, h] of [
    [10, -2.2, 3.4],
    [24, -4, 3.2],
    [-19.5, -10, 3.6],
    [-31, -18, 3.4],
    [15, -36.8, 3.2],
    [28, -26, 3.5],
  ] as const)
    appendPine(builder, x, z, h, 0);
};
