import { HAIDEN } from "@/gi/festival-shrine-extras";
import { materialId } from "@/gi/festival-shrine-materials";
import type { Builder } from "@/gi/festival-shrine-shapes";
import { appendBox, appendFrustum, jitter } from "@/gi/festival-shrine-shapes";
import {
  PAGODA,
  PAGODA_STORIES,
  STORY_BODY,
  storyBase,
  storyHalfWidth,
} from "@/gi/festival-shrine-structures";

const EAVE_REACH = 1.5;

export const appendPagodaOrnament = ({ sink }: Builder): void => {
  const { cx, cz } = PAGODA;
  const wood = materialId("darkWood");
  const red = materialId("vermilion");
  for (let story = 0; story < PAGODA_STORIES; story++) {
    const half = storyHalfWidth(story);
    const base = storyBase(story);
    const eave = base + STORY_BODY;
    const reach = half + EAVE_REACH;
    const count = Math.floor((2 * half) / 0.45);
    for (let i = 0; i <= count; i++) {
      const t = -half + 0.2 + ((2 * half - 0.4) * i) / count;
      appendBox(
        sink,
        wood,
        [cx + t - 0.05, eave - 0.14, cz + half],
        [cx + t + 0.05, eave - 0.03, cz + reach],
        false,
      );
      appendBox(
        sink,
        wood,
        [cx + t - 0.05, eave - 0.14, cz - reach],
        [cx + t + 0.05, eave - 0.03, cz - half],
        false,
      );
      appendBox(
        sink,
        wood,
        [cx + half, eave - 0.14, cz + t - 0.05],
        [cx + reach, eave - 0.03, cz + t + 0.05],
        false,
      );
      appendBox(
        sink,
        wood,
        [cx - reach, eave - 0.14, cz + t - 0.05],
        [cx - half, eave - 0.03, cz + t + 0.05],
        false,
      );
    }
    const rim = materialId(story % 2 === 0 ? "roofTileB" : "roofTile");
    appendBox(
      sink,
      rim,
      [cx - reach - 0.1, eave - 0.05, cz + reach],
      [cx + reach + 0.1, eave + 0.1, cz + reach + 0.15],
      false,
    );
    appendBox(
      sink,
      rim,
      [cx - reach - 0.1, eave - 0.05, cz - reach - 0.15],
      [cx + reach + 0.1, eave + 0.1, cz - reach],
      false,
    );
    appendBox(
      sink,
      rim,
      [cx + reach, eave - 0.05, cz - reach],
      [cx + reach + 0.15, eave + 0.1, cz + reach],
      false,
    );
    appendBox(
      sink,
      rim,
      [cx - reach - 0.15, eave - 0.05, cz - reach],
      [cx - reach, eave + 0.1, cz + reach],
      false,
    );
    if (story === 0) continue;
    const rail = half + 0.45;
    appendBox(
      sink,
      wood,
      [cx - rail - 0.2, base - 0.12, cz - rail - 0.2],
      [cx + rail + 0.2, base, cz + rail + 0.2],
      false,
    );
    const posts = Math.floor((2 * rail) / 0.4);
    for (let i = 0; i <= posts; i++) {
      const t = -rail + (2 * rail * i) / posts;
      for (const [px, pz] of [
        [t, rail],
        [t, -rail],
        [rail, t],
        [-rail, t],
      ] as const)
        appendBox(
          sink,
          red,
          [cx + px - 0.03, base, cz + pz - 0.03],
          [cx + px + 0.03, base + 0.75, cz + pz + 0.03],
          false,
        );
    }
    for (const h of [0.75, 0.4]) {
      appendBox(
        sink,
        red,
        [cx - rail, base + h, cz + rail - 0.04],
        [cx + rail, base + h + 0.06, cz + rail + 0.04],
        false,
      );
      appendBox(
        sink,
        red,
        [cx - rail, base + h, cz - rail - 0.04],
        [cx + rail, base + h + 0.06, cz - rail + 0.04],
        false,
      );
      appendBox(
        sink,
        red,
        [cx + rail - 0.04, base + h, cz - rail],
        [cx + rail + 0.04, base + h + 0.06, cz + rail],
        false,
      );
      appendBox(
        sink,
        red,
        [cx - rail - 0.04, base + h, cz - rail],
        [cx - rail + 0.04, base + h + 0.06, cz + rail],
        false,
      );
    }
  }
};

export const appendHaidenOrnament = ({ sink }: Builder): void => {
  const { cx, cz } = HAIDEN;
  const wood = materialId("darkWood");
  const red = materialId("vermilion");
  for (let i = 0; i < 31; i++) {
    const x = cx - 5.2 + i * 0.35;
    appendBox(
      sink,
      wood,
      [x - 0.04, 1.1, cz + 3],
      [x + 0.04, 4.3, cz + 3.07],
      false,
    );
  }
  for (let i = 0; i <= 30; i++) {
    const x = cx - 7.6 + (15.2 * i) / 30;
    appendBox(
      sink,
      wood,
      [x - 0.05, 4.5, cz + 4.1],
      [x + 0.05, 4.63, cz + 5.7],
      false,
    );
    appendBox(
      sink,
      wood,
      [x - 0.05, 4.5, cz - 4.4],
      [x + 0.05, 4.63, cz - 3.6],
      false,
    );
  }
  for (let i = 0; i <= 18; i++) {
    const z = cz - 3.6 + (9.2 * i) / 18;
    appendBox(
      sink,
      wood,
      [cx + 5.5, 4.5, z - 0.05],
      [cx + 7.9, 4.63, z + 0.05],
      false,
    );
    appendBox(
      sink,
      wood,
      [cx - 7.9, 4.5, z - 0.05],
      [cx - 5.5, 4.63, z + 0.05],
      false,
    );
  }
  for (let i = 0; i <= 28; i++) {
    const x = cx - 5.4 + (10.8 * i) / 28;
    appendBox(
      sink,
      red,
      [x - 0.03, 1.1, cz + 4.15],
      [x + 0.03, 1.8, cz + 4.21],
      false,
    );
  }
  appendBox(
    sink,
    red,
    [cx - 5.6, 1.75, cz + 4.12],
    [cx + 5.6, 1.82, cz + 4.24],
    false,
  );
  for (let i = 0; i < 6; i++) {
    const x0 = cx - 5.4 + i * 1.8 + 0.2;
    appendBox(
      sink,
      materialId(i % 2 === 0 ? "indigo" : "clothWhite"),
      [x0, 3, cz + 4.02],
      [x0 + 1.4, 4.1, cz + 4.06],
      false,
    );
  }
};

const POLE_Z = [7, 0, -12, -18, -30] as const;
const POLE_X = 3.7;
const ROPE_Y = 3.0;

export const appendStringLanterns = ({ sink, random }: Builder): void => {
  for (const side of [-1, 1]) {
    const x = side * POLE_X;
    for (let span = 0; span + 1 < POLE_Z.length; span++) {
      const za = POLE_Z[span] ?? 0;
      const zb = POLE_Z[span + 1] ?? 0;
      if (Math.abs(za - zb) > 7) continue;
      const segments = 10;
      const rope = (u: number): number => ROPE_Y - 0.35 * 4 * u * (1 - u);
      for (let i = 0; i < segments; i++) {
        const ua = i / segments;
        const ub = (i + 1) / segments;
        const y = Math.min(rope(ua), rope(ub));
        appendBox(
          sink,
          materialId("straw"),
          [
            x - 0.012,
            y - 0.012,
            Math.min(za + (zb - za) * ua, za + (zb - za) * ub),
          ],
          [
            x + 0.012,
            y + 0.02,
            Math.max(za + (zb - za) * ua, za + (zb - za) * ub),
          ],
          false,
        );
      }
      for (let i = 1; i <= 5; i++) {
        const u = i / 6;
        const z = za + (zb - za) * u + jitter(random, 0.05);
        const top = rope(u);
        appendBox(
          sink,
          materialId("lanternFrame"),
          [x - 0.18, top - 0.55, z - 0.18],
          [x + 0.18, top - 0.51, z + 0.18],
          false,
        );
        appendFrustum(sink, materialId("lanternPaper"), {
          cx: x,
          cz: z,
          y0: top - 0.51 - 0.34,
          y1: top - 0.51,
          r0: 0.14,
          r1: 0.16,
          sides: 6,
          smooth: true,
        });
        appendBox(
          sink,
          materialId("lanternFrame"),
          [x - 0.12, top - 0.89, z - 0.12],
          [x + 0.12, top - 0.85, z + 0.12],
          false,
        );
      }
    }
  }
};

const CROSS_ROPE_Z = [7, -12, -30] as const;

export const appendCrossRope = ({ sink, random }: Builder, z: number): void => {
  const x0 = -POLE_X;
  const x1 = POLE_X;
  const sag = (u: number): number => ROPE_Y + 0.15 - 0.45 * 4 * u * (1 - u);
  const segments = 12;
  for (let i = 0; i < segments; i++) {
    const ua = i / segments;
    const ub = (i + 1) / segments;
    const y = Math.min(sag(ua), sag(ub));
    appendBox(
      sink,
      materialId("straw"),
      [x0 + (x1 - x0) * ua, y - 0.012, z - 0.012],
      [x0 + (x1 - x0) * ub, y + 0.02, z + 0.012],
      false,
    );
  }
  for (let i = 1; i <= 9; i++) {
    const u = i / 10;
    const x = x0 + (x1 - x0) * u + jitter(random, 0.04);
    const top = sag(u);
    appendBox(
      sink,
      materialId("lanternFrame"),
      [x - 0.18, top - 0.55, z - 0.18],
      [x + 0.18, top - 0.51, z + 0.18],
      false,
    );
    appendFrustum(sink, materialId("lanternPaper"), {
      cx: x,
      cz: z,
      y0: top - 0.85,
      y1: top - 0.51,
      r0: 0.14,
      r1: 0.16,
      sides: 6,
      smooth: true,
    });
    appendBox(
      sink,
      materialId("lanternFrame"),
      [x - 0.12, top - 0.89, z - 0.12],
      [x + 0.12, top - 0.85, z + 0.12],
      false,
    );
  }
};

export const appendCrossLanterns = (builder: Builder): void => {
  for (const z of CROSS_ROPE_Z) appendCrossRope(builder, z);
};
