import { describe, expect, it } from "vitest";

import { cathedralDomeLayers, tvTowerLayers } from "./berlin-landmarks";
import type { Layer } from "./plateau-mesh";

const AT = [10, 20] as const;

const faces = (layers: readonly Layer[]) =>
  layers.map(({ triangle: { corners } }) =>
    [0, 3, 6].map((i) => ({
      x: (corners[i] ?? 0) - AT[0],
      y: (corners[i + 1] ?? 0) - AT[1],
      z: corners[i + 2] ?? 0,
    })),
  );

const radiusAt = (layers: readonly Layer[], height: number) =>
  Math.max(
    ...faces(layers)
      .flat()
      .filter(({ z }) => Math.abs(z - height) < 1e-9)
      .map(({ x, y }) => Math.hypot(x, y)),
  );

const enclosed = (layers: readonly Layer[]) =>
  faces(layers).reduce((sum, [a, b, c]) => {
    if (!a || !b || !c) return sum;
    return (
      sum +
      (a.x * (b.y * c.z - b.z * c.y) +
        a.y * (b.z * c.x - b.x * c.z) +
        a.z * (b.x * c.y - b.y * c.x)) /
        6
    );
  }, 0);

const height = (layers: readonly Layer[]) =>
  Math.max(
    ...faces(layers)
      .flat()
      .map(({ z }) => z),
  );

describe("tvTowerLayers", () => {
  const tower = tvTowerLayers(AT, 1, 2);

  it("reaches the published height and sphere width", () => {
    expect(height(tower)).toBeCloseTo(368.03);
    expect(radiusAt(tower, 213.78)).toBeCloseTo(16);
  });

  it("faces away from the inside", () => {
    expect(enclosed(tower)).toBeGreaterThan((4 / 3) * Math.PI * 16 ** 3);
  });
});

describe("cathedralDomeLayers", () => {
  const dome = cathedralDomeLayers(AT, 43.4, 1, 2, 3);

  it("stands on the roof and reaches the published height and width", () => {
    expect(radiusAt(dome, 43.4)).toBeCloseTo(16.5);
    expect(height(dome)).toBeCloseTo(98);
  });

  it("faces outwards on the dome", () => {
    const copper = dome.filter(({ material }) => material === 2);
    for (const [a, b, c] of faces(copper)) {
      if (!a || !b || !c || a.z === c.z) continue;
      const u = [b.x - a.x, b.y - a.y, b.z - a.z];
      const v = [c.x - a.x, c.y - a.y, c.z - a.z];
      const outward =
        ((u[1] ?? 0) * (v[2] ?? 0) - (u[2] ?? 0) * (v[1] ?? 0)) *
          (a.x + b.x + c.x) +
        ((u[2] ?? 0) * (v[0] ?? 0) - (u[0] ?? 0) * (v[2] ?? 0)) *
          (a.y + b.y + c.y);
      expect(outward).toBeGreaterThan(0);
    }
  });
});
