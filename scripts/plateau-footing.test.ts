import { describe, expect, it } from "vitest";

import type { Piece, SoupTriangle } from "./plateau-city";
import { connectedPieces } from "./plateau-city";
import { drapeTriangles, groundHeightField } from "./plateau-drape";
import {
  followingLoweredGround,
  lowerGroundAtFootings,
} from "./plateau-footing";
import { parseObj } from "./plateau-obj";

const tri = (corners: SoupTriangle["corners"]): SoupTriangle => ({
  corners,
  up: 1,
});

const box = (base: number, bottom = true): Piece => {
  const [piece] = connectedPieces(
    parseObj(
      [
        `v 0 0 ${String(base)}`,
        `v 10 0 ${String(base)}`,
        `v 10 10 ${String(base)}`,
        `v 0 10 ${String(base)}`,
        `v 0 0 ${String(base + 5)}`,
        `v 10 0 ${String(base + 5)}`,
        `v 10 10 ${String(base + 5)}`,
        `v 0 10 ${String(base + 5)}`,
        bottom ? "f 1 4 3 2" : "f 1 2 3 4",
        "f 5 6 7 8",
        "f 1 2 6 5",
        "f 2 3 7 6",
        "f 3 4 8 7",
        "f 4 1 5 8",
      ].join("\n"),
    ),
  );
  if (piece === undefined) throw new Error("fixture has no piece");
  return piece;
};

const heightAt = (out: readonly SoupTriangle[], x: number, y: number): number =>
  out.flatMap(({ corners: k }) =>
    [0, 3, 6]
      .filter((i) => k[i] === x && k[i + 1] === y)
      .map((i) => k[i + 2] ?? 0),
  )[0] ?? Number.NaN;

const ground = [
  tri([0, 0, 3, 5, 0, 3, 0, 5, 3]),
  tri([30, 0, 3, 40, 0, 3, 30, 5, 3]),
];

describe("lowering ground at building footings", () => {
  it("lowers terrain over and near a building to its base, within the cap", () => {
    const out = lowerGroundAtFootings(ground, [box(2)], 6, 2);
    expect(heightAt(out, 0, 0)).toBe(2);
    expect(heightAt(out, 5, 0)).toBe(2);
  });

  it("limits the drop to the cap", () => {
    const out = lowerGroundAtFootings(ground, [box(-4)], 6, 2);
    expect(heightAt(out, 0, 0)).toBe(1);
  });

  it("leaves terrain away from the building and terrain already low", () => {
    const out = lowerGroundAtFootings(ground, [box(2)], 6, 2);
    expect(heightAt(out, 30, 0)).toBe(3);
    const [alreadyLow] = lowerGroundAtFootings(
      [tri([2, 2, 1, 4, 2, 1, 2, 4, 1])],
      [box(2)],
      6,
      2,
    );
    expect(alreadyLow?.corners[2]).toBe(1);
  });

  it("gives vertices at one position the same height in every triangle", () => {
    const shared = [
      tri([0, 0, 3, 5, 0, 3, 0, 5, 3]),
      tri([0, 0, 3, -5, 0, 3, 0, -5, 3]),
    ];
    const out = lowerGroundAtFootings(shared, [box(2)], 6, 2);
    expect(out[0]?.corners[2]).toBe(out[1]?.corners[2]);
  });

  it("finds footings across cell borders and at negative coordinates", () => {
    const moved = (dx: number, dy: number): Piece => {
      const base = box(2);
      return {
        ...base,
        min: [base.min[0] + dx, base.min[1] + dy],
        max: [base.max[0] + dx, base.max[1] + dy],
        mesh: {
          vertices: base.mesh.vertices.map((v, i) =>
            i % 3 === 2 ? v : v + (i % 3 === 0 ? dx : dy),
          ),
          triangles: base.mesh.triangles,
        },
      };
    };
    const edges = lowerGroundAtFootings(
      [
        tri([-100.5, -95, 3, -94, -96, 3, -96, -94, 3]),
        tri([-46, -46, 3, -44, -46, 3, -46, -44, 3]),
      ],
      [moved(-95, -95), moved(-45, -45)],
      6,
      2,
    );
    expect(edges.map((t) => t.corners[2])).toEqual([2, 2]);
  });

  it("keeps terrain beside a slanted building out of reach of its bounding box", () => {
    const [piece] = connectedPieces(
      parseObj(
        [
          "v 0 0 2",
          "v 40 0 2",
          "v 0 40 2",
          "v 0 0 7",
          "v 40 0 7",
          "v 0 40 7",
          "f 1 3 2",
          "f 4 5 6",
          "f 1 2 5 4",
          "f 2 3 6 5",
          "f 3 1 4 6",
        ].join("\n"),
      ),
    );
    if (piece === undefined) throw new Error("fixture has no piece");
    const out = lowerGroundAtFootings(
      [tri([35, 35, 3, 36, 35, 3, 35, 36, 3])],
      [piece],
      6,
      2,
    );
    expect(out[0]?.corners[2]).toBe(3);
  });

  it("falls back to the bounding box when a building has no bottom face", () => {
    const out = lowerGroundAtFootings(ground, [box(2, false)], 6, 2);
    expect(heightAt(out, 0, 0)).toBe(2);
  });
});

describe("roads following the lowered ground", () => {
  it("moves low road heights down by the drop and keeps decks", () => {
    const own = followingLoweredGround(
      () => 3,
      () => 1,
      1,
    );
    expect(own(0, 0, 2.5)).toBe(0.5);
    expect(own(0, 0, 3.5)).toBe(1.5);
    expect(own(0, 0, 9)).toBe(9);
  });

  it("changes nothing where the ground was not lowered", () => {
    const own = followingLoweredGround(
      () => 3,
      () => 3,
      1,
    );
    expect(own(0, 0, 2.5)).toBe(2.5);
    expect(own(0, 0, 3.5)).toBe(3.5);
  });

  it("keeps an at-grade road on the lowered ground across a footing", () => {
    const grid = [-30, -15, 0, 15, 30];
    const flat = grid.slice(0, -1).flatMap((x, i) =>
      grid.slice(0, -1).flatMap((y, j) => {
        const [x1, y1] = [grid[i + 1] ?? 0, grid[j + 1] ?? 0];
        return [
          tri([x, y, 3, x1, y, 3, x, y1, 3]),
          tri([x1, y, 3, x1, y1, 3, x, y1, 3]),
        ];
      }),
    );
    const piece = box(1);
    const lowered = lowerGroundAtFootings(flat, [piece], 6, 2);
    const before = groundHeightField(flat);
    const after = groundHeightField(lowered);
    const road = drapeTriangles(
      [tri([-25, -25, 3, 25, -25, 3, 0, 25, 3])],
      after,
      0.15,
      3,
      followingLoweredGround(before, after, 1),
    );
    const surface = groundHeightField(road);
    const [x, y] = [3, 3];
    expect((surface(x, y) ?? Infinity) - (after(x, y) ?? 0)).toBeLessThan(0.5);
  });
});
