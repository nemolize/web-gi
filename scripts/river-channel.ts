import { cross, length, sub } from "@/gi/math";

import { cornersOf } from "./mesh-normals";

export type ChannelFace = "water" | "bed" | "wall";

/** Faces whose normal is within 60 degrees of straight up or down count as up or down. */
const MIN_COSINE_WITH_VERTICAL = 0.5;

export const classifyChannelFace = (
  positions: Float32Array,
  triangle: number,
): ChannelFace => {
  const [a, b, c] = cornersOf(positions, triangle);
  const normal = cross(sub(b, a), sub(c, a));
  const threshold = MIN_COSINE_WITH_VERTICAL * length(normal);
  if (normal.y > threshold) return "water";
  if (normal.y < -threshold) return "bed";
  return "wall";
};

const reverseWinding = (positions: Float32Array, triangle: number): void => {
  const at = triangle * 9;
  const second = positions.slice(at + 3, at + 6);
  positions.copyWithin(at + 3, at + 6, at + 9);
  positions.set(second, at + 6);
};

/** `[first, end)` must be an outward-wound closed volume, so reversing a face turns it inward. */
export const shapeChannel = (
  positions: Float32Array,
  materialIds: Uint32Array,
  [first, end]: readonly [number, number],
  materials: Readonly<Record<ChannelFace, number>>,
): void => {
  for (let triangle = first; triangle < end; triangle++) {
    const face = classifyChannelFace(positions, triangle);
    materialIds[triangle] = materials[face];
    if (face !== "water") reverseWinding(positions, triangle);
  }
};
