import { expect, it } from "vitest";

import type { Layer } from "./plateau-mesh";
import { loft, post, roundProfile, sweep } from "./swept-mesh";

// Positive for a closed surface whose triangles face outwards.
const volume = (layers: readonly Layer[]) =>
  layers.reduce((total, { triangle: { corners } }) => {
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = corners;
    return (
      total +
      (ax * (by * cz - bz * cy) +
        ay * (bz * cx - bx * cz) +
        az * (bx * cy - by * cx)) /
        6
    );
  }, 0);

// Open ends through the origin add nothing to the volume.
it("sweeps a section so that its faces point outwards", () => {
  const square = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ] as const;

  expect(
    volume(
      sweep(
        [
          [0, 0, 0],
          [0, 5, 0],
        ],
        square,
        () => 0,
      ),
    ),
  ).toBeCloseTo(20 * (2 / 3));
});

it("chooses each face's material by the section's edge", () => {
  const layers = sweep(
    [
      [0, 0, 0],
      [3, 0, 0],
    ],
    roundProfile(1, 4),
    (edge) => edge,
  );

  expect(layers.map(({ material }) => material)).toEqual([
    0, 0, 1, 1, 2, 2, 3, 3,
  ]);
});

it("builds a post whose sides face outwards", () => {
  expect(volume(post(0, 0, -1, 1, 1, 4, 0))).toBeGreaterThan(0);
});

it("refuses to loft curves of different lengths", () => {
  expect(() => loft([[0, 0, 0]], [], 0)).toThrow("same number of points");
});
