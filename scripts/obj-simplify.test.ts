import { describe, expect, it } from "vitest";

import {
  keepWholeCards,
  MeshoptSimplifier,
  reduceGroups,
} from "./obj-simplify";

const quad = (x: number, split: boolean) => ({
  positions: [x, 0, 0, x + 1, 0, 0, x + 1, 1, 0, x, 1, 0],
  uvs: [0, 0, 1, 0, 1, 1, 0, 1],
  indices: [0, 1, 2, 0, 2, 3],
  split,
});

const cards = (count: number, split = false) => {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let c = 0; c < count; c++) {
    const q = quad(c * 2, split);
    const base = positions.length / 3;
    positions.push(...q.positions);
    uvs.push(...q.uvs);
    if (split) {
      positions.push(q.positions[0] ?? 0, 0, 0, q.positions[6] ?? 0, 1, 0);
      uvs.push(0.5, 0.5, 0.6, 0.6);
      indices.push(base, base + 1, base + 2, base + 4, base + 2, base + 3);
    } else {
      indices.push(...q.indices.map((i) => base + i));
    }
  }
  return { positions, uvs, indices };
};

describe("keepWholeCards", () => {
  it("thins separate cards without splitting one into a lone triangle", () => {
    const group = cards(40);
    const kept = keepWholeCards(group, 0.25);
    expect(kept.length / 3).toBe(2 * 10);
    for (let t = 0; t < kept.length; t += 6) {
      expect(new Set(kept.slice(t, t + 6)).size).toBe(4);
    }
  });

  it("keeps both halves of a card that a UV seam split into two vertex sets", () => {
    const group = cards(20, true);
    const kept = keepWholeCards(group, 0.5);
    expect((kept.length / 3) % 2).toBe(0);
    expect(kept.length / 3).toBe(2 * 10);
  });

  it("keeps the first card of a tiny group whatever the ratio", () => {
    expect(keepWholeCards(cards(2), 0.01).length / 3).toBe(2);
  });
});

describe("reduceGroups", () => {
  it("passes a small masked group through whole next to a large one that is thinned", async () => {
    await MeshoptSimplifier.ready;
    const reduced = reduceGroups(
      [cards(3000), cards(20)],
      [true, true],
      true,
      600,
    );
    const second = reduced.materialIds.filter((id) => id === 1).length;
    const first = reduced.materialIds.filter((id) => id === 0).length;
    expect(second).toBe(40);
    expect(first).toBeLessThanOrEqual(3200);
    expect(first).toBeGreaterThan(0);
  });

  it("leaves every surviving masked card with both of its triangles", async () => {
    await MeshoptSimplifier.ready;
    const reduced = reduceGroups([cards(4000)], [true], true, 800);
    expect(reduced.materialIds.length % 2).toBe(0);
    expect(reduced.materialIds.length).toBeLessThanOrEqual(4400);
    expect(reduced.materialIds.length).toBeGreaterThan(0);
  });
});
