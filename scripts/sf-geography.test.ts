import { describe, expect, it } from "vitest";

import { BRIDGE_ENDS, ground, HILL_STREET, isBuildable } from "./sf-geography";
import type { Terrain } from "./sf-terrain";

const size = 181;
const flat: Terrain = {
  west: -900,
  south: -900,
  spacing: 10,
  size,
  heights: new Float32Array(size * size).fill(40),
};
const at = (x: number, y: number) => ground(flat, [0, 0], [x, y]);

describe("drawn geography", () => {
  it("is sea beyond the coast and land inside it", () => {
    expect(at(1200, 0).height).toBeLessThan(0);
    expect(at(0, 1000).height).toBeLessThan(0);
    expect(at(0, 0).height).toBeGreaterThan(40);
    expect(at(-200, 1700)).toMatchObject({ park: true });
  });

  it("puts both ends of the bridge on high ground", () => {
    for (const [x, y] of BRIDGE_ENDS) {
      expect(at(x, y).height).toBeGreaterThan(30);
    }
  });

  it("keeps buildings off the hill street and out of the sea", () => {
    expect(isBuildable(HILL_STREET[2] ?? [0, 0])).toBe(false);
    expect(isBuildable([1200, 0])).toBe(false);
    expect(isBuildable([-500, -500])).toBe(true);
  });
});
