import { expect, it } from "vitest";

import { triangulateSurface } from "./nyc-extrusion";
import type { Point, Polygon } from "./nyc-geojson";
import { signedArea } from "./nyc-geojson";

const area = (rings: Polygon) =>
  rings.reduce((total, ring) => total + signedArea(ring), 0);

it("cuts out every hole of a polygon earcut bridges wrongly", () => {
  const polygon: Point[][] = [
    [
      [44.25, 106.25],
      [29.25, 44.75],
      [26.25, 43.25],
      [197.25, 35.75],
    ],
    [
      [44.25, 52.25],
      [45.75, 59.75],
      [47.25, 56.75],
    ],
    [
      [75.75, 44.75],
      [80.25, 56.75],
      [80.25, 46.25],
    ],
  ];

  const covered = triangulateSurface(polygon, 0, 0).reduce(
    (total, { triangle: { corners } }) =>
      total +
      signedArea([
        [corners[0], corners[1]],
        [corners[3], corners[4]],
        [corners[6], corners[7]],
      ]),
    0,
  );

  expect(covered).toBeCloseTo(area(polygon), 6);
});
