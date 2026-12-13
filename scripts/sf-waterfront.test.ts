import { describe, expect, it } from "vitest";

import type { Projection } from "./nyc-geojson";
import type { Terrain } from "./sf-terrain";
import { heightAt } from "./sf-terrain";
import { waterfrontLayers } from "./sf-waterfront";

const size = 181;
const terrain: Terrain = {
  west: -900,
  south: -900,
  spacing: 10,
  size,
  heights: Float32Array.from(
    { length: size * size },
    (_, i) => (i % size) * 1.7,
  ),
};
const metres: Projection = (lon, lat) => [
  (lon + 122.4085) * 88_000,
  (lat - 37.7946) * 111_320,
];
const materials = {
  ground: 0,
  water: 1,
  goldenGate: 2,
  bayBridge: 3,
  white: 4,
  dark: 5,
  roof: 6,
  red: 7,
  green: 8,
  rock: 9,
};
const layers = waterfrontLayers(terrain, [0, 0], metres, materials);
const corners = (material: number) =>
  layers
    .filter((layer) => layer.material === material)
    .flatMap(({ triangle: { corners: k } }) =>
      [0, 3, 6].map((i) => [k[i] ?? 0, k[i + 1] ?? 0, k[i + 2] ?? 0] as const),
    );

describe("waterfront", () => {
  it("keeps the Bay Bridge's far end over the water", () => {
    const farEast = (material: number) =>
      Math.max(...corners(material).map(([x]) => x));

    expect(farEast(materials.bayBridge)).toBeLessThan(farEast(materials.water));
  });

  it("leaves no gap under a cable car on the slope", () => {
    const car = corners(materials.red);
    const bottoms = car.filter(([x, y, z]) => z <= heightAt(terrain, x, y));

    expect(car.length).toBeGreaterThan(0);
    for (let stop = 0; stop < 4; stop++) {
      const own = car.slice(
        (stop * car.length) / 4,
        ((stop + 1) * car.length) / 4,
      );
      const lowest = Math.min(...own.map(([, , z]) => z));
      for (const [x, y, z] of own) {
        if (z === lowest)
          expect(z).toBeLessThanOrEqual(heightAt(terrain, x, y));
      }
    }
    expect(bottoms.length).toBeGreaterThan(0);
  });
});
