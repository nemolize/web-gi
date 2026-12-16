import { describe, expect, it } from "vitest";

import { classifyChannelFace, shapeChannel } from "./river-channel";

const UP = [0, 0, 0, 0, 0, 1, 1, 0, 0];
const DOWN = [0, 0, 0, 1, 0, 0, 0, 0, 1];
const SIDE = [0, 0, 0, 0, 1, 0, 0, 0, 1];
const STEEP = [0, 0, 0, 0, 2, 1, 1, 0, 0];
const ZERO_AREA = [0, 0, 0, 1, 0, 0, 2, 0, 0];

const channel = (...faces: number[][]) => {
  const positions = Float32Array.from(faces.flat());
  const ids = new Uint32Array(faces.length);
  shapeChannel(positions, ids, [0, faces.length], {
    surface: 4,
    bed: 8,
    wall: 9,
  });
  return { positions, ids };
};

const normalY = (positions: Float32Array, triangle: number): number => {
  const at = triangle * 9;
  const p = (corner: number, axis: number) =>
    positions[at + corner * 3 + axis] ?? 0;
  const u = [1, 2].map((corner) =>
    [0, 1, 2].map((axis) => p(corner, axis) - p(0, axis)),
  );
  return (
    (u[0]?.[2] ?? 0) * (u[1]?.[0] ?? 0) - (u[0]?.[0] ?? 0) * (u[1]?.[2] ?? 0)
  );
};

describe("classifyChannelFace", () => {
  it("tells the upward, downward and side faces apart", () => {
    const faces = [UP, DOWN, SIDE, STEEP, ZERO_AREA].map((face) =>
      classifyChannelFace(Float32Array.from(face), 0),
    );
    expect(faces).toEqual(["surface", "bed", "wall", "wall", "wall"]);
  });
});

describe("shapeChannel", () => {
  it("gives each face its own material", () => {
    expect(channel(UP, DOWN, SIDE).ids).toEqual(Uint32Array.of(4, 8, 9));
  });

  it("keeps the surface and turns the bed up", () => {
    const { positions } = channel(UP, DOWN);
    expect(Array.from(positions.slice(0, 9))).toEqual(UP);
    expect(normalY(positions, 0)).toBeGreaterThan(0);
    expect(normalY(positions, 1)).toBeGreaterThan(0);
  });

  it("turns a wall to face the opposite way", () => {
    const { positions } = channel(SIDE);
    expect(Array.from(positions)).toEqual([0, 0, 0, 0, 0, 1, 0, 1, 0]);
  });

  it("leaves triangles outside the range alone", () => {
    const positions = Float32Array.from([...DOWN, ...DOWN]);
    const ids = new Uint32Array(2);
    shapeChannel(positions, ids, [1, 2], { surface: 4, bed: 8, wall: 9 });
    expect(Array.from(positions.slice(0, 9))).toEqual(DOWN);
    expect(ids).toEqual(Uint32Array.of(0, 8));
  });
});
