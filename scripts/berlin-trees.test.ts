import { expect, it } from "vitest";

import { readTrees, treeLayers } from "./berlin-trees";

const answer = (matched: number, ...sizes: [number, number][]) => ({
  numberMatched: matched,
  features: sizes.map(([baumhoehe, kronedurch]) => ({
    geometry: { type: "Point", coordinates: [10, 20] },
    properties: { baumhoehe, kronedurch },
  })),
});

it("reads the trees and leaves out those with no size", () => {
  expect(readTrees(answer(3, [9, 6], [0, 6], [9, 0]))).toEqual([
    { x: 10, y: 20, height: 9, crown: 6 },
  ]);
});

it("stops on a truncated query result", () => {
  expect(() => readTrees(answer(2, [9, 6]))).toThrow(/truncated/);
});

it("draws a crown of the recorded height, wider than recorded", () => {
  const corners = treeLayers({ x: 0, y: 0, height: 9, crown: 6 }, 1).flatMap(
    ({ triangle: { corners: c } }) => [
      [c[0], c[1], c[2]],
      [c[3], c[4], c[5]],
      [c[6], c[7], c[8]],
    ],
  );
  expect(Math.max(...corners.map(([, , z = 0]) => z))).toBe(9);
  expect(Math.max(...corners.map(([x = 0]) => x))).toBeCloseTo(3.9);
});
