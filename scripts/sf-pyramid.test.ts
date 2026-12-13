import { describe, expect, it } from "vitest";

import type { Point } from "./nyc-geojson";
import { signedArea } from "./nyc-geojson";
import { fourSides, pyramidLayers } from "./sf-pyramid";

describe("pyramid", () => {
  const notched: Point[] = [
    [0, 0],
    [50, 0],
    [50, 50],
    [0, 50],
    [0, 6],
    [2, 6],
    [2, 0.5],
    [0, 0.5],
  ];

  it("takes its corners from the four longest sides", () => {
    const corners = fourSides(notched);

    expect(corners).toHaveLength(4);
    expect(signedArea(corners)).toBeCloseTo(2500);
  });

  it("rises to one apex above the middle with outward faces", () => {
    const layers = pyramidLayers(fourSides(notched), 3, 263, 1);

    expect(layers).toHaveLength(4);
    for (const { triangle } of layers) {
      const k = triangle.corners;
      expect([k[6], k[7], k[8]]).toEqual([25, 25, 263]);
      expect(triangle.up).toBeGreaterThan(0);
    }
  });
});
