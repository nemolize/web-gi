import { describe, expect, it } from "vitest";

import { makeSceneMesh } from "@/gi/mesh";
import { appendStandingBox, type TriangleSink } from "@/gi/mesh-shapes";
import {
  ACCENT_MATERIALS,
  makeRooftopCityMesh,
  WALL_MATERIALS,
} from "@/gi/rooftop-city";
import {
  HEIGHT_BANDS,
  makeRooftopCityLayout,
  NARROW_ROAD_WIDTH,
  NEAR_CAMERA_RADIUS,
  type Rect,
  roadRect,
  WIDE_ROAD_WIDTH,
} from "@/gi/rooftop-layout";
import { buildRooftopCityScene, meshSceneFitsDevice } from "@/gi/scene";
import {
  DEFAULT_SETTINGS,
  sceneChangePatch,
  sunTimePatch,
} from "@/gi/settings";

const saturation = (v: { x: number; y: number; z: number }): number => {
  const max = Math.max(v.x, v.y, v.z);
  return max === 0 ? 0 : (max - Math.min(v.x, v.y, v.z)) / max;
};
const value = (v: { x: number; y: number; z: number }): number =>
  Math.max(v.x, v.y, v.z);

const triangleArea = (positions: Float32Array, start: number): number => {
  const p = (i: number): number => positions[start + i] ?? 0;
  const ux = p(3) - p(0);
  const uy = p(4) - p(1);
  const uz = p(5) - p(2);
  const vx = p(6) - p(0);
  const vy = p(7) - p(1);
  const vz = p(8) - p(2);
  return (
    0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx)
  );
};

describe("Rooftop city", () => {
  it("builds a deterministic, finite mesh within the triangle budget", () => {
    const mesh = makeRooftopCityMesh();
    const repeat = makeRooftopCityMesh(519);
    const other = makeRooftopCityMesh(520);

    expect(mesh.positions.every(Number.isFinite)).toBe(true);
    expect(mesh.positions.length).toBe(mesh.materialIds.length * 9);
    expect(mesh.materialIds.length).toBeGreaterThan(10_000);
    expect(mesh.materialIds.length).toBeLessThanOrEqual(100_000);
    expect(mesh.positions).toEqual(repeat.positions);
    expect(mesh.materialIds).toEqual(repeat.materialIds);
    expect(other.positions).not.toEqual(mesh.positions);
  });

  it("returns block spans that lie between the roads of their direction", () => {
    const { roads, columns, rows } = makeRooftopCityLayout();
    const between = (
      spans: readonly (readonly [number, number])[],
      alongZ: boolean,
    ) => {
      const rects = roads
        .filter((road) => road.alongZ === alongZ)
        .map(roadRect);
      for (const [from, to] of spans) {
        expect(to).toBeGreaterThan(from);
        for (const rect of rects) {
          const [lo, hi] = alongZ ? [rect.x0, rect.x1] : [rect.z0, rect.z1];
          expect(to <= lo || from >= hi).toBe(true);
        }
      }
    };
    expect(columns.length).toBeGreaterThan(1);
    expect(rows.length).toBeGreaterThan(1);
    between(columns, true);
    between(rows, false);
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

  it("draws the roads and lane paint as their own materials", () => {
    const mesh = makeRooftopCityMesh();
    const pavementId = WALL_MATERIALS.length + ACCENT_MATERIALS.length;
    const used = new Set(mesh.materialIds);
    expect(used.has(pavementId + 1)).toBe(true);
    expect(used.has(pavementId + 2)).toBe(true);
  });

  it("paves every road end to end, narrow edge spans included", () => {
    const overlap = (a: Rect, b: Rect): number =>
      Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) *
      Math.max(0, Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0));
    const area = (r: Rect): number => (r.x1 - r.x0) * (r.z1 - r.z0);
    const asphaltId = WALL_MATERIALS.length + ACCENT_MATERIALS.length + 1;
    for (const seed of [1, 2, 3, 519, 520]) {
      const rects = makeRooftopCityLayout(seed).roads.map((road) => ({
        road,
        rect: roadRect(road),
      }));
      const along = rects.filter(({ road }) => road.alongZ);
      const across = rects.filter(({ road }) => !road.alongZ);
      let expected = rects.reduce((sum, { rect }) => sum + area(rect), 0);
      for (const a of along)
        for (const b of across) expected -= overlap(a.rect, b.rect);

      const mesh = makeRooftopCityMesh(seed);
      let paved = 0;
      mesh.materialIds.forEach((id, t) => {
        if (id === asphaltId) paved += triangleArea(mesh.positions, t * 9);
      });
      expect(paved, `seed ${String(seed)}`).toBeCloseTo(expected, 3);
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

  it("keeps saturated accents off the bodies of mid and high buildings", () => {
    const accentStart = WALL_MATERIALS.length;
    const accentEnd = accentStart + ACCENT_MATERIALS.length;
    for (const seed of [519, 520, 521]) {
      const { positions, materialIds } = makeRooftopCityMesh(seed);
      materialIds.forEach((id, t) => {
        if (id < accentStart || id >= accentEnd) return;
        const ys = [1, 4, 7].map((i) => positions[t * 9 + i] ?? 0);
        const isBody = Math.min(...ys) === 0 && Math.max(...ys) > 0;
        if (isBody)
          expect(Math.max(...ys), `seed ${String(seed)}`).toBeLessThanOrEqual(
            HEIGHT_BANDS[1].min,
          );
      });
    }
  });

  it("faces every box side outward", () => {
    const sink: TriangleSink = { positions: [], materialIds: [] };
    appendStandingBox(sink, 0, [1, 2, 3], [2, 4, 6]);
    const center = [1.5, 3, 4.5];
    expect(sink.materialIds).toHaveLength(10);
    for (let t = 0; t < 10; t++) {
      const p = (i: number): number => sink.positions[t * 9 + i] ?? 0;
      const u = [p(3) - p(0), p(4) - p(1), p(5) - p(2)];
      const v = [p(6) - p(0), p(7) - p(1), p(8) - p(2)];
      const normal = [
        (u[1] ?? 0) * (v[2] ?? 0) - (u[2] ?? 0) * (v[1] ?? 0),
        (u[2] ?? 0) * (v[0] ?? 0) - (u[0] ?? 0) * (v[2] ?? 0),
        (u[0] ?? 0) * (v[1] ?? 0) - (u[1] ?? 0) * (v[0] ?? 0),
      ];
      const outward = [0, 1, 2].reduce(
        (sum, axis) =>
          sum +
          (normal[axis] ?? 0) *
            ((p(axis) + p(3 + axis) + p(6 + axis)) / 3 - (center[axis] ?? 0)),
        0,
      );
      expect(outward).toBeGreaterThan(0);
    }
  });

  it("keeps every roof part inside a surface that carries it", () => {
    for (const seed of [519, 520, 521]) {
      const { positions } = makeRooftopCityMesh(seed);
      const tops: {
        y: number;
        x0: number;
        x1: number;
        z0: number;
        z1: number;
      }[] = [];
      for (let t = 0; t < positions.length; t += 18) {
        const at = (i: number): number => positions[t + i] ?? 0;
        const xs = [at(0), at(3), at(6), at(9), at(12), at(15)];
        const ys = [at(1), at(4), at(7), at(10), at(13), at(16)];
        const zs = [at(2), at(5), at(8), at(11), at(14), at(17)];
        if (ys.every((y) => y === ys[0])) {
          tops.push({
            y: ys[0] ?? 0,
            x0: Math.min(...xs),
            x1: Math.max(...xs),
            z0: Math.min(...zs),
            z1: Math.max(...zs),
          });
        }
      }
      const lip = 0.011;
      const floating = tops.filter((top) => {
        const cx = (top.x0 + top.x1) / 2;
        const cz = (top.z0 + top.z1) / 2;
        const carrier = tops
          .filter(
            (below) =>
              below.y < top.y &&
              below.x0 <= cx &&
              below.x1 >= cx &&
              below.z0 <= cz &&
              below.z1 >= cz,
          )
          .reduce<(typeof tops)[number] | undefined>(
            (best, below) =>
              best === undefined || below.y > best.y ? below : best,
            undefined,
          );
        return (
          top.y > 0 &&
          (carrier === undefined ||
            carrier.x0 > top.x0 + lip ||
            carrier.x1 < top.x1 - lip ||
            carrier.z0 > top.z0 + lip ||
            carrier.z1 < top.z1 - lip)
        );
      });
      expect(floating, `seed ${String(seed)}`).toHaveLength(0);
    }
  });

  it("keeps buildings under the default eye height near the camera target", () => {
    for (const seed of [519, 521, 525, 527, 528]) {
      const { positions } = makeRooftopCityMesh(seed);
      for (let i = 0; i < positions.length; i += 3) {
        const x = positions[i] ?? 0;
        const y = positions[i + 1] ?? 0;
        const z = positions[i + 2] ?? 0;
        if (Math.hypot(x - 0.5, z - 0.5) < NEAR_CAMERA_RADIUS)
          expect(y).toBeLessThan(0.5);
      }
    }
  });

  it("keeps white walls the majority and uses every saturated accent", () => {
    for (const seed of [519, 520, 521]) {
      const mesh = makeRooftopCityMesh(seed);
      const accentStart = WALL_MATERIALS.length;
      const pavementId = accentStart + ACCENT_MATERIALS.length;
      const materialCount = pavementId + 3;
      const area = new Map<number, number>();
      mesh.materialIds.forEach((id, t) => {
        area.set(id, (area.get(id) ?? 0) + triangleArea(mesh.positions, t * 9));
      });

      expect(mesh.materials).toHaveLength(materialCount);
      for (const wall of WALL_MATERIALS) {
        expect(saturation(wall.albedo)).toBeLessThanOrEqual(0.15);
        expect(value(wall.albedo)).toBeGreaterThanOrEqual(0.7);
      }
      for (const [index, accent] of ACCENT_MATERIALS.entries()) {
        expect(saturation(accent.albedo)).toBeGreaterThanOrEqual(0.6);
        expect(area.get(accentStart + index) ?? 0).toBeGreaterThan(0);
      }
      let walls = 0;
      let accents = 0;
      area.forEach((total, id) => {
        if (id < accentStart) walls += total;
        else if (id < pavementId) accents += total;
      });
      expect(walls).toBeGreaterThan(accents);
      expect(
        mesh.materials.every(
          ({ emission }) => emission.x + emission.y + emission.z === 0,
        ),
      ).toBe(true);
    }
  });

  it("fits the device limits and starts with a high, adjustable sun", () => {
    const scene = buildRooftopCityScene(makeSceneMesh(makeRooftopCityMesh()));
    expect(
      meshSceneFitsDevice(scene, {
        maxStorageBufferBindingSize: 128 * 1024 ** 2,
        maxBufferSize: 256 * 1024 ** 2,
      }),
    ).toBeNull();
    expect(scene.sky.atmosphere).toBeDefined();
    expect(scene.quads).toHaveLength(0);
    expect(scene.sun.elevationDeg).toBeGreaterThanOrEqual(30);

    const selected = {
      ...DEFAULT_SETTINGS,
      ...sceneChangePatch("rooftopCity", {
        ...DEFAULT_SETTINGS,
        latitudeDeg: 70,
        sunHour: 3,
      }),
    };
    expect(selected.sunAzimuthDeg).toBeCloseTo(scene.sun.azimuthDeg);
    expect(selected.sunElevationDeg).toBeCloseTo(scene.sun.elevationDeg);
    expect(
      sunTimePatch(selected, { sunHour: 21 }).sunElevationDeg,
    ).not.toBeCloseTo(selected.sunElevationDeg);
  });
});
