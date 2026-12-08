import { describe, expect, it } from "vitest";

import { buildingLayers } from "./convert-tokyo-station";
import type { ChosenBuilding } from "./plateau-city";
import { connectedPieces, rectAround } from "./plateau-city";
import { parseObj } from "./plateau-obj";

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

const materialsOf = (
  building: ChosenBuilding,
  station: ReturnType<typeof rectAround>,
): number[] =>
  [
    ...new Set(
      buildingLayers([building], station).map(({ material }) => material),
    ),
  ].sort();

describe("station colours", () => {
  const station = rectAround(0, 0, 100);

  it("gives a large building in the box colours a plain one never gets", () => {
    const plain = materialsOf(cube(1000, 0, 40), station);
    const large = materialsOf(cube(0, 0, 40), station);
    expect(large).not.toEqual(plain);
    expect(large.some((m) => plain.includes(m))).toBe(false);
  });

  it("colours a small building in the box like one outside it", () => {
    expect(materialsOf(cube(10, 10, 5), station)).toEqual(
      materialsOf(cube(1000, 0, 5), station),
    );
  });
});
