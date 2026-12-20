import { appendHipRoof } from "@/gi/festival-shrine-extras";
import { MILL_DEPTH, MILL_WIDTH, MILLS } from "@/gi/festival-shrine-map";
import { materialId, type MaterialName } from "@/gi/festival-shrine-materials";
import type { Builder, Point } from "@/gi/festival-shrine-shapes";
import { appendBox, appendQuadFacing } from "@/gi/festival-shrine-shapes";
import { WATER_LEVEL } from "@/gi/festival-shrine-water";

const EAVE = 3.9;
export const WHEEL_RADIUS = 1.6;
const WHEEL_DIP = 0.1;
export const WHEEL_HUB = WHEEL_RADIUS + WATER_LEVEL - WHEEL_DIP;
const RIM_WIDTH = 0.28;
const RIM_THICKNESS = 0.16;
const RIM_SEGMENTS = 16;
const SPOKES = 8;

const appendWheel = (builder: Builder, cx: number, cz: number): void => {
  const { sink } = builder;
  const wood = materialId("darkWood" satisfies MaterialName);
  const at = (r: number, theta: number, dz: number): Point => [
    cx + r * Math.cos(theta),
    WHEEL_HUB + r * Math.sin(theta),
    cz + dz,
  ];
  const face = (
    a: Point,
    b: Point,
    c: Point,
    d: Point,
    facing: Point,
  ): void => {
    appendQuadFacing(sink, wood, a, b, c, d, facing);
  };
  const inner = WHEEL_RADIUS - RIM_WIDTH;
  for (let i = 0; i < RIM_SEGMENTS; i++) {
    const t0 = (2 * Math.PI * i) / RIM_SEGMENTS;
    const t1 = (2 * Math.PI * (i + 1)) / RIM_SEGMENTS;
    const mid = (t0 + t1) / 2;
    for (const side of [-1, 1])
      face(
        at(inner, t0, side * RIM_THICKNESS),
        at(WHEEL_RADIUS, t0, side * RIM_THICKNESS),
        at(WHEEL_RADIUS, t1, side * RIM_THICKNESS),
        at(inner, t1, side * RIM_THICKNESS),
        [0, 0, side],
      );
    face(
      at(WHEEL_RADIUS, t0, -RIM_THICKNESS),
      at(WHEEL_RADIUS, t1, -RIM_THICKNESS),
      at(WHEEL_RADIUS, t1, RIM_THICKNESS),
      at(WHEEL_RADIUS, t0, RIM_THICKNESS),
      [Math.cos(mid), Math.sin(mid), 0],
    );
    face(
      at(inner, t1, -RIM_THICKNESS),
      at(inner, t0, -RIM_THICKNESS),
      at(inner, t0, RIM_THICKNESS),
      at(inner, t1, RIM_THICKNESS),
      [-Math.cos(mid), -Math.sin(mid), 0],
    );
  }
  for (let i = 0; i < SPOKES; i++) {
    const theta = (2 * Math.PI * i) / SPOKES;
    const side: Point = [-Math.sin(theta) * 0.06, Math.cos(theta) * 0.06, 0];
    const spoke = (r: number, dz: number, sign: number): Point => {
      const p = at(r, theta, dz);
      return [p[0] + sign * side[0], p[1] + sign * side[1], p[2]];
    };
    for (const dz of [-0.06, 0.06])
      face(
        spoke(0.15, dz, 1),
        spoke(inner, dz, 1),
        spoke(inner, dz, -1),
        spoke(0.15, dz, -1),
        [0, 0, Math.sign(dz)],
      );
  }
  appendBox(
    sink,
    wood,
    [cx - 0.16, WHEEL_HUB - 0.16, cz - MILL_DEPTH / 2 - 0.1],
    [cx + 0.16, WHEEL_HUB + 0.16, cz + 0.3],
    false,
  );
};

const appendMill = (
  builder: Builder,
  [cx, cz]: readonly [number, number],
): void => {
  const { sink } = builder;
  const x0 = cx - MILL_WIDTH / 2;
  const x1 = cx + MILL_WIDTH / 2;
  const z0 = cz - MILL_DEPTH / 2;
  const z1 = cz + MILL_DEPTH / 2;
  appendBox(
    sink,
    materialId("paving"),
    [x0 - 0.5, 0, z0 - 0.5],
    [x1 + 0.5, 0.5, z1 + 0.5],
    false,
  );
  appendBox(sink, materialId("plaster"), [x0, 0.5, z0], [x1, EAVE, z1], false);
  appendBox(
    sink,
    materialId("darkWood"),
    [cx - 0.7, 0.5, z0 - 0.04],
    [cx + 0.7, 2.6, z0 + 0.04],
    false,
  );
  appendHipRoof(
    builder,
    materialId("roofTile"),
    [x0 - 0.6, x1 + 0.6],
    [z0 - 0.6, z1 + 0.6],
    EAVE,
    2.6,
    1.4,
  );
  appendWheel(builder, cx + 0.8, z1 + 0.95);
};

export const appendWaterMills = (builder: Builder): void => {
  for (const site of MILLS) appendMill(builder, site);
};
