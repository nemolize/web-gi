import { describe, expect, it } from "vitest";

import { materialSlots } from "./plateau-scene";

describe("materialSlots", () => {
  it("keeps the slot order of the published Tokyo Station file", () => {
    const slots = materialSlots({
      halfX: 70,
      halfY: 175,
      wall: [0.55, 0.24, 0.18],
      roof: [0.27, 0.3, 0.32],
    });
    expect(slots.albedos).toEqual([
      [0.36, 0.35, 0.32],
      [0.13, 0.13, 0.14],
      [0.62, 0.6, 0.56],
      [0.36, 0.37, 0.4],
      [0.55, 0.24, 0.18],
      [0.27, 0.3, 0.32],
      [0.5, 0.5, 0.5],
    ]);
    expect([
      slots.ground,
      slots.road,
      slots.wall,
      slots.roof,
      slots.landmarkWall,
      slots.landmarkRoof,
      slots.bridge,
    ]).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it("leaves out the landmark colours when a city has no landmark", () => {
    const slots = materialSlots(undefined);
    expect(slots.albedos).toHaveLength(5);
    expect(slots.bridge).toBe(4);
    expect(slots.albedos[slots.bridge]).toEqual([0.5, 0.5, 0.5]);
  });
});
