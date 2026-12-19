import { materialId, PAVING_ID } from "@/gi/festival-shrine-materials";
import type { Hung } from "@/gi/festival-shrine-props";
import type { Builder, TriangleRange } from "@/gi/festival-shrine-shapes";
import {
  appendBox,
  appendFrustum,
  rangeSince,
  triangleTotal,
} from "@/gi/festival-shrine-shapes";

const APPROACH_HALF_WIDTH = 3;
const APPROACH_NEAR_Z = 30;
const APPROACH_FAR_Z = -48;
const TILE_LENGTH = 2;
const TILE_GAP = 0.08;
const TILE_COLUMNS = 4;
const TILE_HEIGHT = 0.06;
export const STREAM_GAP = [-16.6, -13.4] as const;

export const appendApproach = ({ sink, random }: Builder): void => {
  const columnWidth = (2 * APPROACH_HALF_WIDTH) / TILE_COLUMNS;
  const rows = Math.round((APPROACH_NEAR_Z - APPROACH_FAR_Z) / TILE_LENGTH);
  for (let row = 0; row < rows; row++) {
    const z1 = APPROACH_NEAR_Z - row * TILE_LENGTH;
    if (z1 > STREAM_GAP[0] && z1 - TILE_LENGTH < STREAM_GAP[1]) continue;
    for (let column = 0; column < TILE_COLUMNS; column++) {
      const x0 = -APPROACH_HALF_WIDTH + column * columnWidth;
      const tile = Math.floor(random() * 3);
      appendBox(
        sink,
        tile === 0 ? PAVING_ID : materialId(tile === 1 ? "pavingB" : "pavingC"),
        [x0 + TILE_GAP, 0, z1 - TILE_LENGTH + TILE_GAP],
        [
          x0 + columnWidth - TILE_GAP,
          TILE_HEIGHT + (random() - 0.5) * 0.02,
          z1 - TILE_GAP,
        ],
        false,
      );
    }
  }
};

export type Gate = {
  readonly cx: number;
  readonly cz: number;
  readonly size: number;
};

const GATE_HEIGHT = 6;

export const appendTorii = (
  { sink }: Builder,
  { cx, cz, size }: Gate,
): void => {
  const red = materialId("vermilion");
  const dark = materialId("darkWood");
  const height = GATE_HEIGHT * size;
  for (const side of [-1, 1]) {
    const x = cx + side * 2.7 * size;
    appendFrustum(sink, red, {
      cx: x,
      cz,
      y0: 0.25 * size,
      y1: height,
      r0: 0.4 * size,
      r1: 0.33 * size,
      sides: 12,
      smooth: true,
    });
    appendBox(
      sink,
      dark,
      [x - 0.5 * size, 0, cz - 0.5 * size],
      [x + 0.5 * size, 0.25 * size, cz + 0.5 * size],
    );
  }
  appendBox(
    sink,
    red,
    [cx - 4.4 * size, height, cz - 0.55 * size],
    [cx + 4.4 * size, height + 0.55 * size, cz + 0.55 * size],
  );
  appendBox(
    sink,
    dark,
    [cx - 4.1 * size, height - 0.3 * size, cz - 0.45 * size],
    [cx + 4.1 * size, height, cz + 0.45 * size],
  );
  const lintel = 0.78 * height;
  appendBox(
    sink,
    red,
    [cx - 3.5 * size, lintel, cz - 0.22 * size],
    [cx + 3.5 * size, lintel + 0.45 * size, cz + 0.22 * size],
  );
  appendBox(
    sink,
    dark,
    [cx - 0.4 * size, lintel + 0.45 * size, cz - 0.18 * size],
    [cx + 0.4 * size, height - 0.3 * size, cz + 0.18 * size],
  );
};

export const TORII = [
  { cx: 0, cz: -6, size: 1 },
  { cx: 0, cz: -24, size: 0.8 },
] as const satisfies readonly Gate[];

export const toriiLanterns = ({ cx, cz, size }: Gate): Hung[] =>
  [-1, 1].map((side) => ({
    x: cx + side * 1.3 * size,
    top: 0.78 * GATE_HEIGHT * size,
    z: cz,
  }));

export const PAGODA = { cx: -14, cz: -30 } as const;
export const PAGODA_STORIES = 5;
export const STORY_BODY = 2.2;
export const STORY_ROOF = 1;
export const PLATFORM_HALF = 6;
export const PLATFORM_HEIGHT = 0.8;

export const storyHalfWidth = (story: number): number => 2.8 - 0.35 * story;
export const storyBase = (story: number): number =>
  PLATFORM_HEIGHT + (STORY_BODY + STORY_ROOF) * story;

const appendPagodaStory = ({ sink }: Builder, story: number): TriangleRange => {
  const { cx, cz } = PAGODA;
  const half = storyHalfWidth(story);
  const base = storyBase(story);
  const eave = base + STORY_BODY;
  appendBox(
    sink,
    materialId("plaster"),
    [cx - half, base, cz - half],
    [cx + half, eave, cz + half],
  );
  for (const sx of [-1, 1])
    for (const sz of [-1, 1])
      appendBox(
        sink,
        materialId("vermilion"),
        [
          cx + sx * half - (sx > 0 ? 0.3 : -0.05),
          base,
          cz + sz * half - (sz > 0 ? 0.3 : -0.05),
        ],
        [
          cx + sx * half + (sx > 0 ? 0.05 : -0.3),
          eave,
          cz + sz * half + (sz > 0 ? 0.05 : -0.3),
        ],
      );
  const start = triangleTotal(sink);
  const last = story === PAGODA_STORIES - 1;
  appendFrustum(sink, materialId("roofTile"), {
    cx,
    cz,
    y0: eave,
    y1: eave + STORY_ROOF,
    r0: (half + 1.7) * Math.SQRT2,
    r1: (last ? 0.25 : storyHalfWidth(story + 1) * 0.9) * Math.SQRT2,
    sides: 4,
    rotation: Math.PI / 4,
    bottomCap: true,
    topCap: true,
  });
  return rangeSince(sink, start);
};

export const appendPagoda = (builder: Builder): TriangleRange[] => {
  const { sink } = builder;
  const { cx, cz } = PAGODA;
  appendBox(
    sink,
    PAVING_ID,
    [cx - PLATFORM_HALF, 0, cz - PLATFORM_HALF],
    [cx + PLATFORM_HALF, PLATFORM_HEIGHT, cz + PLATFORM_HALF],
    false,
  );
  const roofs: TriangleRange[] = [];
  for (let story = 0; story < PAGODA_STORIES; story++)
    roofs.push(appendPagodaStory(builder, story));
  const top = storyBase(PAGODA_STORIES);
  appendFrustum(sink, materialId("bronze"), {
    cx,
    cz,
    y0: top,
    y1: top + 4.5,
    r0: 0.14,
    r1: 0.08,
    sides: 8,
    smooth: true,
  });
  for (let ring = 0; ring < 5; ring++)
    appendFrustum(sink, materialId("bronze"), {
      cx,
      cz,
      y0: top + 0.6 + ring * 0.6,
      y1: top + 0.72 + ring * 0.6,
      r0: 0.5 - ring * 0.05,
      r1: 0.42 - ring * 0.05,
      sides: 8,
      topCap: true,
      bottomCap: true,
    });
  return roofs;
};
