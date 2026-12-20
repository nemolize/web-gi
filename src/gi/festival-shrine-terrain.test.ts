import { describe, expect, it } from "vitest";

import { PADS, terrainHeight } from "@/gi/festival-shrine-terrain";
import { PONDS } from "@/gi/festival-shrine-water";

const grid = (
  x0: number,
  x1: number,
  z0: number,
  z1: number,
  step: number,
): (readonly [number, number])[] => {
  const out: (readonly [number, number])[] = [];
  for (let x = x0; x <= x1; x += step)
    for (let z = z0; z <= z1; z += step) out.push([x, z]);
  return out;
};

describe("Festival shrine terrain", () => {
  it("stays flat around the shrine, the road, the water and the building pads", () => {
    for (const [x, z] of grid(-30, 30, -80, 36, 4))
      expect(terrainHeight(x, z)).toBe(0);
    for (let z = 40; z < 198; z += 6)
      for (const x of [-9, -3, 0, 3, 9]) expect(terrainHeight(x, z)).toBe(0);
    for (const pond of PONDS) expect(terrainHeight(pond.cx, pond.cz)).toBe(0);
    for (const [x, z] of PADS) expect(terrainHeight(x, z)).toBe(0);
  });

  it("keeps the whole east-west avenue level so no soil covers it", () => {
    for (let x = -82; x <= 82; x += 2)
      for (let z = 3 - 3.5; z <= 3 + 3.5; z += 1)
        expect(terrainHeight(x, z), `x=${x} z=${z}`).toBe(0);
  });

  it("rolls into hills away from them, and never digs below the plain", () => {
    const heights = grid(-140, 140, -90, 190, 5).map(([x, z]) =>
      terrainHeight(x, z),
    );
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...heights)).toBeGreaterThan(2);
    expect(heights.filter((h) => h > 0.5).length).toBeGreaterThan(300);
  });

  it("changes smoothly, with no cliff between neighbours", () => {
    for (const [x, z] of grid(-140, 140, -90, 190, 7))
      expect(
        Math.abs(terrainHeight(x, z) - terrainHeight(x + 1, z)),
      ).toBeLessThan(0.9);
  });
});
