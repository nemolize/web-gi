import { appendArchBridge } from "@/gi/festival-shrine-bridges";
import { AVENUE } from "@/gi/festival-shrine-map";
import { materialId } from "@/gi/festival-shrine-materials";
import type { Builder } from "@/gi/festival-shrine-shapes";
import { appendQuadFacing } from "@/gi/festival-shrine-shapes";
import { nearWater } from "@/gi/festival-shrine-water";

const SAMPLE = 0.5;
const BANK = 2.4;
const MERGE_GAP = 2.5;

export type Span = readonly [number, number];

const wetAcross = (x: number): boolean =>
  [-AVENUE.halfWidth, 0, AVENUE.halfWidth].some((dz) =>
    nearWater(x, AVENUE.z + dz, 0.3),
  );

export const AVENUE_BRIDGES: readonly Span[] = (() => {
  const wet: Span[] = [];
  let start: number | undefined;
  for (let x = AVENUE.x0; x <= AVENUE.x1; x += SAMPLE) {
    const isWet = wetAcross(x);
    if (isWet && start === undefined) start = x;
    if (!isWet && start !== undefined) {
      wet.push([start, x]);
      start = undefined;
    }
  }
  if (start !== undefined) wet.push([start, AVENUE.x1]);
  const merged: [number, number][] = [];
  for (const [a, b] of wet) {
    const from = Math.max(AVENUE.x0, a - BANK);
    const to = Math.min(AVENUE.x1, b + BANK);
    const last = merged[merged.length - 1];
    if (last !== undefined && from - last[1] < MERGE_GAP) last[1] = to;
    else merged.push([from, to]);
  }
  return merged;
})();

export const onAvenueBridge = (x: number): boolean =>
  AVENUE_BRIDGES.some(([a, b]) => x > a && x < b);

export const appendAvenue = ({ sink }: Builder): void => {
  const y = 0.02;
  const { z, halfWidth, x0, x1 } = AVENUE;
  let start = x0;
  for (const [a, b] of [...AVENUE_BRIDGES, [x1, x1] as const]) {
    if (a > start)
      appendQuadFacing(
        sink,
        materialId("pavingC"),
        [start, y, z - halfWidth],
        [start, y, z + halfWidth],
        [a, y, z + halfWidth],
        [a, y, z - halfWidth],
        [0, 1, 0],
      );
    start = b;
  }
};

export const appendAvenueBridges = (builder: Builder): void => {
  for (const [a, b] of AVENUE_BRIDGES)
    appendArchBridge(builder, {
      from: [a, AVENUE.z],
      to: [b, AVENUE.z],
      rise: 0.5,
      halfWidth: AVENUE.halfWidth,
      segments: Math.max(4, Math.ceil((b - a) / 2)),
      deck: "darkWood",
      rail: "vermilion",
    });
};
