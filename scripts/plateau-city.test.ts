import { describe, expect, it } from "vitest";

import { sunDirection } from "@/gi/scene";

import type { Piece, Placement } from "./plateau-city";
import {
  chooseBuildings,
  connectedPieces,
  isLargeInBox,
  placePoint,
  rectAround,
  soupTriangle,
  trianglesWithin,
  withoutCoincidentTriangles,
} from "./plateau-city";
import { parseObj } from "./plateau-obj";

const square = (x: number, y: number, half: number): string =>
  [
    `v ${String(x - half)} ${String(y - half)} 0`,
    `v ${String(x + half)} ${String(y - half)} 0`,
    `v ${String(x + half)} ${String(y + half)} 0`,
    `v ${String(x - half)} ${String(y + half)} 0`,
    "f 1 2 3 4",
  ].join("\n");

const piecesOf = (text: string): Piece[] => connectedPieces(parseObj(text));

describe("pieces", () => {
  it("splits triangles that share no vertex and joins ones that do", () => {
    const apart = parseObj(
      "v 0 0 0\nv 1 0 0\nv 0 1 0\nv 5 5 0\nv 6 5 0\nv 5 6 0\nf 1 2 3\nf 4 5 6\n",
    );
    expect(connectedPieces(apart)).toHaveLength(2);
    const joined = parseObj(
      "v 0 0 0\nv 1 0 0\nv 0 1 0\nv 1 1 0\nf 1 2 3\nf 2 4 3\n",
    );
    expect(connectedPieces(joined)).toHaveLength(1);
  });

  it("records the footprint of a piece", () => {
    const [piece] = piecesOf(square(10, 20, 3));
    expect(piece?.min).toEqual([7, 17]);
    expect(piece?.max).toEqual([13, 23]);
  });
});

describe("choosing LOD1 and LOD2 buildings", () => {
  const extent = rectAround(0, 0, 100);
  const detail = rectAround(0, 0, 40);
  const lod = (text: string): Piece[] => piecesOf(text);

  it("takes LOD2 inside the detail area and drops a LOD1 twin under it", () => {
    const chosen = chooseBuildings(
      lod(square(0, 0, 5)),
      lod(square(0, 0, 6)),
      extent,
      detail,
    );
    expect(chosen.map(({ lod: level }) => level)).toEqual([2]);
  });

  it("keeps a LOD1 building in the detail area that no LOD2 footprint covers", () => {
    const chosen = chooseBuildings(
      lod(square(30, 30, 3)),
      lod(square(0, 0, 6)),
      extent,
      detail,
    );
    expect(chosen.map(({ lod: level }) => level).sort()).toEqual([1, 2]);
  });

  it("uses LOD1 beyond the detail area and nothing beyond the extent", () => {
    const chosen = chooseBuildings(
      [...lod(square(70, 0, 3)), ...lod(square(300, 0, 3))],
      lod(square(70, 0, 3)),
      extent,
      detail,
    );
    expect(chosen).toHaveLength(1);
    expect(chosen[0]?.lod).toBe(1);
  });
});

it("drops a triangle that misses the extent", () => {
  const mesh = parseObj("v 50 50 0\nv 60 50 0\nv 50 60 0\nf 1 2 3\n");
  expect(trianglesWithin(mesh, rectAround(0, 0, 10))).toHaveLength(0);
});

describe("placement", () => {
  const placement: Placement = {
    originX: 100,
    originY: 200,
    unitsPerMetre: 0.002,
    groundY: 0.2,
    centreXZ: 0.5,
  };

  it("puts the origin at the scene centre on the ground", () => {
    expect(placePoint(placement, 100, 200, 0)).toEqual([0.5, 0.2, 0.5]);
  });

  it("maps east to +x, south to +z and up to +y", () => {
    const [eastX, , eastZ] = placePoint(placement, 600, 200, 0);
    expect(eastX).toBeCloseTo(1.5);
    expect(eastZ).toBeCloseTo(0.5);
    const [southX, , southZ] = placePoint(placement, 100, -300, 0);
    expect(southX).toBeCloseTo(0.5);
    expect(southZ).toBeCloseTo(1.5);
    expect(placePoint(placement, 100, 200, 100)[1]).toBeCloseTo(0.4);
  });

  it("agrees with the sun's frame: east and south are where sunDirection puts them", () => {
    const direction = (to: readonly [number, number, number]) => {
      const [x, , z] = placePoint(placement, ...to);
      const [ox, , oz] = placePoint(placement, 100, 200, 0);
      return [x - ox, z - oz] as const;
    };
    const [eastX, eastZ] = direction([600, 200, 0]);
    const east = sunDirection(90, 0);
    expect(Math.sign(eastX)).toBe(Math.sign(east.x));
    expect(eastZ).toBeCloseTo(0);
    const [southX, southZ] = direction([100, -300, 0]);
    const south = sunDirection(0, 0);
    expect(southX).toBeCloseTo(0);
    expect(Math.sign(southZ)).toBe(Math.sign(south.z));
  });

  it("keeps the winding: a floor facing up still faces up after placement", () => {
    const [a, b, c] = [
      placePoint(placement, 0, 0, 0),
      placePoint(placement, 10, 0, 0),
      placePoint(placement, 0, 10, 0),
    ];
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]] as const;
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]] as const;
    const normalY = u[2] * v[0] - u[0] * v[2];
    expect(normalY).toBeGreaterThan(0);
  });
});

describe("withoutCoincidentTriangles", () => {
  const triangle = (x: number) =>
    soupTriangle([x, 0, 0, x + 10, 0, 0, x, 10, 0], 0, 1, 2);

  it("drops a candidate whose corners match a kept triangle, in any order and to 1 cm", () => {
    const kept = [triangle(0)];
    const reordered = soupTriangle([0, 10, 0.004, 0, 0, 0, 10, 0, 0], 0, 1, 2);
    const reversed = soupTriangle([0, 0, 0, 0, 10, 0, 10, 0, 0], 0, 1, 2);
    expect(withoutCoincidentTriangles([reordered, reversed], kept)).toEqual([]);
  });

  it("keeps a candidate that differs by more than a centimetre, and a different triangle", () => {
    const shifted = soupTriangle([0, 0, 0.02, 10, 0, 0, 0, 10, 0], 0, 1, 2);
    const other = triangle(50);
    expect(withoutCoincidentTriangles([shifted, other], [triangle(0)])).toEqual(
      [shifted, other],
    );
  });
});

describe("telling a large building in a box from a small one", () => {
  const box = rectAround(0, 0, 100);
  const [big] = piecesOf(square(0, 0, 50));
  const [small] = piecesOf(square(10, 10, 5));
  const [outside] = piecesOf(square(300, 0, 50));

  it("takes a bounding box at or over the minimum with its centre in the box", () => {
    expect(big && isLargeInBox(big, box, 10_000)).toBe(true);
    expect(big && isLargeInBox(big, box, 10_001)).toBe(false);
  });

  it("leaves out a small building and one with its centre outside", () => {
    expect(small && isLargeInBox(small, box, 10_000)).toBe(false);
    expect(outside && isLargeInBox(outside, box, 10_000)).toBe(false);
  });
});
