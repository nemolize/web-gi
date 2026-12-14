import { describe, expect, it } from "vitest";

import type { Point } from "./nyc-geojson";
import type { Layer } from "./plateau-mesh";
import { districtLayers } from "./sf-district";
import { dressingLayers } from "./sf-dressing";
import {
  crossStreets,
  distanceToPath,
  ground,
  HILL_STREET,
  inSightZone,
  isBuildable,
  isClearOutline,
  shoreDistance,
  SIGHTS,
} from "./sf-geography";
import { harbourLayers, MARINA_PIER, SHED_PIERS, WHARF } from "./sf-harbour";
import { ALBEDOS, MATERIALS, PALETTE } from "./sf-paint";
import { lombardPlan, sightLayers } from "./sf-sights";
import type { Terrain } from "./sf-terrain";

const size = 181;
const flat: Terrain = {
  west: -900,
  south: -900,
  spacing: 10,
  size,
  heights: new Float32Array(size * size).fill(40),
};
const height = (point: Point) => ground(flat, [0, 0], point).height;
const vertices = (layers: readonly Layer[]) =>
  layers.flatMap(({ material, triangle: { corners: k } }) =>
    [0, 3, 6].map((i) => ({
      material,
      x: k[i] ?? 0,
      y: k[i + 1] ?? 0,
      z: k[i + 2] ?? 0,
    })),
  );
const sights = ["lawn", "lombard", "palace"] as const;

describe("placement", () => {
  it("builds nothing on a cross street or across one", () => {
    for (const street of crossStreets) {
      const [x, y] = street[0] ?? [0, 0];
      expect(isBuildable([x, y])).toBe(false);
      expect(
        isClearOutline([
          [x - 40, y - 40],
          [x + 40, y - 40],
          [x + 40, y + 40],
          [x - 40, y + 40],
        ]),
      ).toBe(false);
    }
  });

  it("rejects an outline reaching into the painted rows", () => {
    const [x, y] = HILL_STREET[12] ?? [0, 0];
    const reaching: Point[] = [
      [x - 10, y - 110],
      [x + 10, y - 110],
      [x + 10, y - 40],
      [x - 10, y - 40],
    ];
    expect(distanceToPath([x, y - 75], HILL_STREET)).toBeGreaterThan(68);
    expect(isClearOutline(reaching)).toBe(false);
  });

  it("keeps every part of each sight inside its cleared zone", () => {
    for (const { x, y } of vertices(sightLayers(height, MATERIALS))) {
      expect(sights.some((sight) => inSightZone([x, y], sight))).toBe(true);
    }
  });

  it("keeps the sights off the hill street and the cross streets", () => {
    for (const { x, y } of vertices(sightLayers(height, MATERIALS))) {
      expect(distanceToPath([x, y], HILL_STREET)).toBeGreaterThan(28);
      for (const street of crossStreets) {
        expect(distanceToPath([x, y], street)).toBeGreaterThan(15);
      }
    }
  });

  it("levels the ground under the palace", () => {
    const [px, py] = SIGHTS.palace;
    const level = height([px, py]);
    for (const [dx, dy] of [
      [85, 56],
      [-126, 24],
      [22, -126],
      [-40, 0],
      [0, -40],
    ] as const) {
      expect(height([px + dx, py + dy])).toBeCloseTo(level, 0);
    }
  });

  it("plants the flower beds beside the crooked road", () => {
    const { path, beds } = lombardPlan();
    for (const bed of beds) {
      expect(distanceToPath(bed, path)).toBeGreaterThan(12 + 4.5);
    }
  });
});

describe("harbour", () => {
  const layers = vertices(harbourLayers(MATERIALS));

  it("starts every pier at the shore", () => {
    const [wx, wy] = WHARF.root;
    const slant = Math.hypot(1, -0.55);
    const starts: Point[] = [
      ...[...SHED_PIERS, MARINA_PIER].map(([x, y]): Point => [x - 10, y]),
      [wx + WHARF.from / slant, wy - (WHARF.from * 0.55) / slant],
    ];
    for (const start of starts) {
      expect(shoreDistance(start)).toBeGreaterThan(-11);
    }
  });

  it("moors the marina boats clear of the main deck", () => {
    const [, y] = MARINA_PIER;
    const boats = layers.filter(
      (v) =>
        v.x > 790 &&
        v.x < 915 &&
        Math.abs(v.y - y) < 50 &&
        v.material !== MATERIALS.wood,
    );
    expect(boats.length).toBeGreaterThan(0);
    for (const boat of boats) expect(Math.abs(boat.y - y)).toBeGreaterThan(11);
  });

  it("paints the ship's waterline band outside its hull", () => {
    const [ux, uy] = [0.3 / Math.hypot(0.3, 1), 1 / Math.hypot(0.3, 1)];
    const widths = layers
      .filter((v) => v.material === MATERIALS.red && v.z < 5)
      .map((v) => ({
        along: (v.x - 955) * ux + (v.y + 520) * uy,
        across: Math.abs((v.y + 520) * ux - (v.x - 955) * uy),
      }))
      .filter(({ along, across }) => Math.abs(along) <= 113 && across < 35)
      .map(({ across }) => across);
    expect(Math.max(...widths)).toBeGreaterThan(28);
  });

  it("shows the sea lions above their rafts", () => {
    const lions = layers.filter(
      (v) => v.material === MATERIALS.brown && v.x > 840 && v.y > 340,
    );
    expect(Math.max(...lions.map((v) => v.z))).toBeGreaterThan(6);
  });
});

describe("dressing", () => {
  it("marks the street trees and the dome for smooth shading", () => {
    const smooth = [
      ...districtLayers(height, MATERIALS),
      ...sightLayers(height, MATERIALS),
    ].filter((layer) => "rounded" in layer);
    const used = new Set(smooth.map(({ material }) => material));
    expect(used).toContain(MATERIALS.green);
    expect(used).toContain(MATERIALS.coral);
  });

  it("marks the distant ranges and the island rock for smooth shading", () => {
    const used = new Set(
      dressingLayers(height, MATERIALS)
        .filter((layer) => "rounded" in layer)
        .map(({ material }) => material),
    );
    expect(used).toContain(MATERIALS.distant);
    expect(used).toContain(MATERIALS.rock);
  });

  it("gives every palette name the index of its own colour", () => {
    const albedoOf = new Map<string, unknown>(Object.entries(PALETTE));
    for (const [name, index] of Object.entries(MATERIALS)) {
      expect(ALBEDOS[index]).toBe(albedoOf.get(name));
    }
  });
});
