import { describe, expect, it } from "vitest";

import { coastLayers } from "./sf-coast";
import type { Terrain } from "./sf-terrain";

describe("coast", () => {
  const terrain: Terrain = {
    west: 0,
    south: 0,
    spacing: 10,
    size: 2,
    heights: Float32Array.of(1, 2, 3, 4),
  };
  const layers = coastLayers(
    terrain,
    { shore: 5, northReach: 20, eastReach: 30 },
    { ground: 0, water: 1 },
  );

  it("faces up and lays the water flat at sea level", () => {
    for (const { material, triangle } of layers) {
      expect(triangle.up).toBeGreaterThan(0);
      const k = triangle.corners;
      if (material === 1) expect([k[2], k[5], k[8]]).toEqual([0, 0, 0]);
    }
  });

  it("starts the shore at the terrain's own edge heights", () => {
    const shore = layers
      .filter(({ material }) => material === 0)
      .flatMap(({ triangle: { corners: k } }) =>
        [0, 3, 6].map(
          (i) => `${String(k[i])},${String(k[i + 1])},${String(k[i + 2])}`,
        ),
      );

    expect(shore).toEqual(
      expect.arrayContaining(["0,10,3", "10,10,4", "10,0,2"]),
    );
  });

  it("leaves no hole between the land and the far edges", () => {
    const covered = (x: number, y: number): boolean =>
      layers.some(({ triangle: { corners: k } }) => {
        const side = (i: number, j: number) =>
          ((k[j] ?? 0) - (k[i] ?? 0)) * (y - (k[i + 1] ?? 0)) -
          ((k[j + 1] ?? 0) - (k[i + 1] ?? 0)) * (x - (k[i] ?? 0));
        return side(0, 3) >= 0 && side(3, 6) >= 0 && side(6, 0) >= 0;
      });

    for (let x = 0.5; x < 40; x += 1) {
      for (let y = 0.5; y < 30; y += 1) {
        if (x < 10 && y < 10) continue;
        expect(covered(x, y), `${String(x)},${String(y)}`).toBe(true);
      }
    }
  });
});
