import { describe, expect, it } from "vitest";

import type { ChosenBuilding } from "./plateau-city";
import { connectedPieces, rectAround } from "./plateau-city";
import { parseObj } from "./plateau-obj";
import { buildingLayers, materialSlots } from "./plateau-scene";

describe("materialSlots", () => {
  it("keeps the slot order of the published Tokyo Station file", () => {
    const slots = materialSlots({
      halfX: 70,
      halfY: 175,
      minBboxM2: 5_000,
      wall: [0.55, 0.24, 0.18],
      roof: [0.27, 0.3, 0.32],
    });
    expect(slots.albedos).toEqual([
      [0.36, 0.35, 0.32],
      [0.13, 0.13, 0.14],
      [0.62, 0.6, 0.56],
      [0.36, 0.37, 0.4],
      [0.55, 0.24, 0.18],
      [0.27, 0.3, 0.32],
      [0.5, 0.5, 0.5],
    ]);
    expect([
      slots.ground,
      slots.road,
      slots.wall,
      slots.roof,
      slots.landmarkWall,
      slots.landmarkRoof,
      slots.bridge,
    ]).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it("leaves out the landmark colours when a city has no landmark", () => {
    const slots = materialSlots(undefined);
    expect(slots.albedos).toHaveLength(5);
    expect(slots.bridge).toBe(4);
    expect(slots.albedos[slots.bridge]).toEqual([0.5, 0.5, 0.5]);
  });
});

const cube = (x: number, y: number, half: number): ChosenBuilding => {
  const [piece] = connectedPieces(
    parseObj(
      [
        `v ${String(x - half)} ${String(y - half)} 0`,
        `v ${String(x + half)} ${String(y - half)} 0`,
        `v ${String(x + half)} ${String(y + half)} 0`,
        `v ${String(x - half)} ${String(y + half)} 0`,
        `v ${String(x - half)} ${String(y - half)} 9`,
        `v ${String(x + half)} ${String(y - half)} 9`,
        `v ${String(x + half)} ${String(y + half)} 9`,
        `v ${String(x - half)} ${String(y + half)} 9`,
        "f 1 4 3 2",
        "f 5 6 7 8",
        "f 1 2 6 5",
        "f 2 3 7 6",
        "f 3 4 8 7",
        "f 4 1 5 8",
      ].join("\n"),
    ),
  );
  if (piece === undefined) throw new Error("fixture has no piece");
  return { piece, lod: 2 };
};

const LANDMARK_COLOURS = {
  wall: [0.55, 0.24, 0.18],
  roof: [0.27, 0.3, 0.32],
} as const;

const materialsOf = (building: ChosenBuilding): number[] => {
  const landmark = {
    halfX: 100,
    halfY: 100,
    minBboxM2: 5_000,
    ...LANDMARK_COLOURS,
  };
  return [
    ...new Set(
      buildingLayers(materialSlots(landmark), [building], {
        box: rectAround(0, 0, 100),
        minBboxM2: landmark.minBboxM2,
      }).map(({ material }) => material),
    ),
  ].sort();
};

describe("landmark colours", () => {
  it("gives a large building in the box colours a plain one never gets", () => {
    const plain = materialsOf(cube(1000, 0, 40));
    const large = materialsOf(cube(0, 0, 40));
    expect(large).not.toEqual(plain);
    expect(large.some((m) => plain.includes(m))).toBe(false);
  });

  it("colours a small building in the box like one outside it", () => {
    expect(materialsOf(cube(10, 10, 5))).toEqual(materialsOf(cube(1000, 0, 5)));
  });
});
