import { describe, expect, it } from "vitest";

import { extrudeFootprint } from "./nyc-extrusion";
import { readFootprints } from "./nyc-footprints";
import type { Polygon } from "./nyc-geojson";
import { signedArea } from "./nyc-geojson";
import { soupTriangle } from "./plateau-city";
import { survivesMeshStorage } from "./plateau-mesh";

const shell = [
  [-73.98, 40.75],
  [-73.98, 40.751],
  [-73.979, 40.751],
  [-73.979, 40.75],
  [-73.98, 40.75],
] as const;
const hole = [
  [-73.9798, 40.7502],
  [-73.9792, 40.7502],
  [-73.9792, 40.7508],
  [-73.9798, 40.7508],
  [-73.9798, 40.7502],
];

const collection = (geometry: unknown, height: unknown = "0") => ({
  type: "FeatureCollection",
  features: [
    {
      type: "Feature",
      properties: {
        doitt_id: "123",
        height_roof: height,
        ground_elevation: "61",
      },
      geometry,
    },
  ],
});

describe("NYC footprint input", () => {
  it("projects all parts, with opposing shell and courtyard winding", () => {
    const [result] = readFootprints(
      collection({
        type: "MultiPolygon",
        coordinates: [
          [shell, hole],
          [shell.map(([lon, lat]) => [lon + 0.003, lat])],
        ],
      }),
    );
    expect(result?.centre[0]).toBeGreaterThan(301000);
    expect(result?.centre[0]).toBeLessThan(303000);
    expect(
      result?.polygons.map((polygon) =>
        polygon.map((ring) => Math.sign(signedArea(ring))),
      ),
    ).toEqual([[1, -1], [1]]);
    expect(result?.heightFeet).toBe(0);
    expect(result?.elevationFeet).toBe(61);
  });

  it("retains a null height", () => {
    const [result] = readFootprints(
      collection({ type: "Polygon", coordinates: [shell] }, null),
    );
    expect(result?.heightFeet).toBeNull();
  });

  it.each([
    { type: "Point", coordinates: shell[0] },
    { type: "Polygon", coordinates: [[shell[0], shell[1], shell[0]]] },
    { type: "Polygon", coordinates: [shell.slice(0, -1)] },
    { type: "MultiPolygon", coordinates: [] },
  ])("rejects an invalid feature with its identifier", (geometry) => {
    expect(() => readFootprints(collection(geometry))).toThrow("DOITT_ID 123");
  });
});

it("leaves the courtyard open and faces its walls into the opening", () => {
  const polygon: Polygon = [
    [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ],
    [
      [3, 3],
      [3, 7],
      [7, 7],
      [7, 3],
    ],
  ];
  const layers = extrudeFootprint(polygon, 2, 8, 0, 1);
  const roof = layers.filter(({ material }) => material === 1);
  const walls = layers.filter(({ material }) => material === 0);
  let roofArea = 0;
  for (const {
    triangle: {
      corners: [ax, ay, az, bx, by, bz, cx, cy, cz],
    },
  } of roof) {
    expect([az, bz, cz]).toEqual([8, 8, 8]);
    const signedTriangleArea =
      ((bx - ax) * (cy - ay) - (by - ay) * (cx - ax)) * 0.5;
    expect(signedTriangleArea).toBeGreaterThan(0);
    roofArea += signedTriangleArea;
    const centreX = (ax + bx + cx) / 3;
    const centreY = (ay + by + cy) / 3;
    expect(centreX > 3 && centreX < 7 && centreY > 3 && centreY < 7).toBe(
      false,
    );
  }
  expect(roofArea).toBe(84);
  expect(walls).toHaveLength(16);
  expect(walls[8]?.triangle.corners).toEqual([3, 3, 2, 3, 7, 2, 3, 7, 8]);
});

it("rejects triangles that become collinear in the stored scene coordinates", () => {
  const placement = {
    originX: 0,
    originY: 0,
    unitsPerMetre: 0.001,
    groundY: 0.2,
    centreXZ: 0.5,
  };
  const roof = soupTriangle([0, 0, 2, 1, 0, 2, 2, 1e-8, 2], 0, 1, 2);
  const wall = soupTriangle([0, 0, 0, 1, 0, 0, 1, 0, 2], 0, 1, 2);
  expect(roof.up).toBe(1);
  expect(survivesMeshStorage(roof, placement)).toBe(false);
  expect(survivesMeshStorage(wall, placement)).toBe(true);
});
