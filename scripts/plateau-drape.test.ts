import { describe, expect, it } from "vitest";

import type { SoupTriangle } from "./plateau-city";
import { drapeTriangles, groundHeightField } from "./plateau-drape";

const tri = (corners: SoupTriangle["corners"]): SoupTriangle => ({
  corners,
  up: 1,
});

const area = (t: SoupTriangle): number => {
  const [ax, ay, , bx, by, , cx, cy] = t.corners;
  return Math.abs((bx - ax) * (cy - ay) - (cx - ax) * (by - ay)) / 2;
};

type Corners = SoupTriangle["corners"];

const countHangingVertices = (all: readonly Corners[]): number => {
  let hanging = 0;
  for (const own of all) {
    for (const v of [0, 3, 6]) {
      const [x = 0, y = 0, z = 0] = own.slice(v, v + 3);
      hanging += all.some((other) =>
        [0, 3, 6].some((e) => {
          const [ax = 0, ay = 0, az = 0] = other.slice(e, e + 3);
          const [bx = 0, by = 0, bz = 0] = other.slice(
            (e + 3) % 9,
            ((e + 3) % 9) + 3,
          );
          const [dx, dy] = [bx - ax, by - ay];
          const t = ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy);
          if (t <= 1e-6 || t >= 1 - 1e-6) return false;
          const off = Math.hypot(ax + t * dx - x, ay + t * dy - y);
          return off < 1e-6 && Math.abs(az + t * (bz - az) - z) > 1e-6;
        }),
      )
        ? 1
        : 0;
    }
  }
  return hanging;
};

const LIFT = 0.15;
const MIN_EDGE = 3;

const bump = groundHeightField([
  tri([0, 0, 0, 100, 0, 0, 50, 50, 3]),
  tri([100, 0, 0, 100, 100, 0, 50, 50, 3]),
  tri([100, 100, 0, 0, 100, 0, 50, 50, 3]),
  tri([0, 100, 0, 0, 0, 0, 50, 50, 3]),
]);
const flat = groundHeightField([
  tri([0, 0, 0, 100, 0, 0, 0, 100, 0]),
  tri([100, 0, 0, 100, 100, 0, 0, 100, 0]),
]);

describe("ground height field", () => {
  it("interpolates the ground and is undefined outside it", () => {
    expect(bump(50, 50)).toBeCloseTo(3);
    expect(bump(25, 25)).toBeCloseTo(1.5);
    expect(bump(150, 50)).toBeUndefined();
  });
});

describe("draping roads on the ground", () => {
  it("keeps a road over flat ground as one triangle, lifted", () => {
    const out = drapeTriangles(
      [tri([5, 5, 0, 20, 5, 0, 5, 20, 0])],
      flat,
      LIFT,
      MIN_EDGE,
    );
    expect(out).toHaveLength(1);
    expect(out[0]?.corners[2]).toBeCloseTo(LIFT);
  });

  it("leaves a deck above the ground at its own height", () => {
    const [deck] = drapeTriangles(
      [tri([5, 5, 10, 20, 5, 10, 5, 20, 10])],
      flat,
      LIFT,
      MIN_EDGE,
    );
    expect(deck?.corners[2]).toBeCloseTo(10 + LIFT);
  });

  const flatRoad = [tri([0, 0, 0, 100, 0, 0, 50, 100, 0])];

  it("follows a bump: no point of the road is buried or hovering", () => {
    const out = drapeTriangles(flatRoad, bump, LIFT, MIN_EDGE);
    expect(out.length).toBeGreaterThan(1);
    expect(out.reduce((sum, t) => sum + area(t), 0)).toBeCloseTo(5000);
    const road = groundHeightField(out);
    for (let x = 2; x < 100; x += 4) {
      for (let y = 2; y < 100; y += 4) {
        const surface = road(x, y);
        if (surface === undefined) continue;
        expect(Math.abs(surface - ((bump(x, y) ?? 0) + LIFT))).toBeLessThan(
          LIFT,
        );
      }
    }
  });

  it("splits a road whose only dip is inside it, clear of every edge", () => {
    const outer = [
      [-200, -200],
      [200, -200],
      [200, 200],
      [-200, 200],
    ] as const;
    const inner = [
      [-30, -30],
      [30, -30],
      [30, 30],
      [-30, 30],
    ] as const;
    const faces = outer.flatMap(([ox, oy], i) => {
      const [nx, ny] = outer[(i + 1) % 4] ?? [0, 0];
      const [ix, iy] = inner[i] ?? [0, 0];
      const [jx, jy] = inner[(i + 1) % 4] ?? [0, 0];
      return [
        tri([ox, oy, 0, nx, ny, 0, ix, iy, 0]),
        tri([nx, ny, 0, jx, jy, 0, ix, iy, 0]),
        tri([ix, iy, 0, jx, jy, 0, 0, 0, 3]),
      ];
    });
    const peak = groundHeightField(faces);
    const road = groundHeightField(
      drapeTriangles(
        [tri([-100, -60, 0, 100, -60, 0, 0, 100, 0])],
        peak,
        LIFT,
        MIN_EDGE,
      ),
    );
    expect(road(0, 0)).toBeGreaterThan(3 - LIFT);
  });

  it("splits an edge shared by two triangles on both sides", () => {
    const south = tri([0, 0, 0, 100, 0, 0, 50, 100, 0]);
    const north = tri([100, 0, 0, 0, 0, 0, 50, -100, 0]);
    const ground = groundHeightField([
      tri([-100, -100, 0, 200, -100, 0, 50, 0, 3]),
      tri([-100, 200, 0, 200, 200, 0, 50, 0, 3]),
    ]);
    const out = drapeTriangles([south, north], ground, LIFT, MIN_EDGE);
    expect(countHangingVertices(out.map((t) => t.corners))).toBe(0);
  });
});
