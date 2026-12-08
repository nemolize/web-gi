import { describe, expect, it } from "vitest";

import {
  HEIGHT_BANDS,
  makeRooftopCityLayout,
  NARROW_ROAD_WIDTH,
  roadRect,
  type Span,
  WIDE_ROAD_WIDTH,
} from "@/gi/rooftop-layout";

describe("Rooftop city layout", () => {
  it("returns block spans that lie between the roads of their direction", () => {
    for (const seed of [519, 520]) {
      const { roads, columns, rows } = makeRooftopCityLayout(seed);
      const between = (spans: readonly Span[], alongZ: boolean): void => {
        const rects = roads
          .filter((road) => road.alongZ === alongZ)
          .map(roadRect);
        for (const [from, to] of spans) {
          expect(to).toBeGreaterThan(from);
          for (const rect of rects) {
            const [lo, hi] = alongZ ? [rect.x0, rect.x1] : [rect.z0, rect.z1];
            expect(
              to <= lo || from >= hi,
              `seed ${String(seed)}: span ${String(from)}-${String(to)} overlaps road ${String(lo)}-${String(hi)}`,
            ).toBe(true);
          }
        }
      };
      expect(columns.length).toBeGreaterThan(1);
      expect(rows.length).toBeGreaterThan(1);
      between(columns, true);
      between(rows, false);
    }
  });

  it("lays out wide and narrow roads that no building stands on", () => {
    for (const seed of [519, 520]) {
      const { roads, buildings } = makeRooftopCityLayout(seed);
      const widths = new Set(roads.map((road) => road.width));
      expect(widths).toEqual(new Set([WIDE_ROAD_WIDTH, NARROW_ROAD_WIDTH]));
      expect(roads.some((road) => road.alongZ)).toBe(true);
      expect(roads.some((road) => !road.alongZ)).toBe(true);
      const rects = roads.map(roadRect);
      const overlapping = buildings.filter(({ footprint }) =>
        rects.some(
          (road) =>
            footprint.x0 < road.x1 &&
            footprint.x1 > road.x0 &&
            footprint.z0 < road.z1 &&
            footprint.z1 > road.z0,
        ),
      );
      expect(overlapping, `seed ${String(seed)}`).toHaveLength(0);
    }
  });

  it("varies lot sizes", () => {
    for (const seed of [519, 520]) {
      const areas = makeRooftopCityLayout(seed)
        .buildings.map(({ footprint: f }) => (f.x1 - f.x0) * (f.z1 - f.z0))
        .sort((a, b) => a - b);
      const at = (share: number): number =>
        areas[Math.floor(share * (areas.length - 1))] ?? 0;
      expect(at(0.9) / at(0.1), `seed ${String(seed)}`).toBeGreaterThanOrEqual(
        4,
      );
    }
  });

  it("spreads the buildings over low, mid and high bands", () => {
    for (const seed of [519, 520, 521]) {
      const { buildings } = makeRooftopCityLayout(seed);
      for (const { min, max } of HEIGHT_BANDS) {
        const share =
          buildings.filter(
            ({ bodyHeight }) => bodyHeight >= min && bodyHeight < max,
          ).length / buildings.length;
        expect(
          share,
          `seed ${String(seed)} band ${String(min)}`,
        ).toBeGreaterThanOrEqual(0.1);
      }
    }
  });
});
