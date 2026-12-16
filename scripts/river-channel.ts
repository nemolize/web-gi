import { cross, length, sub, vec3 } from "@/gi/math";

export type ChannelFace = "surface" | "bed" | "wall";

const VERTICAL_COSINE = 0.5;

const pointAt = (positions: Float32Array, corner: number) =>
  vec3(
    positions[corner * 3] ?? 0,
    positions[corner * 3 + 1] ?? 0,
    positions[corner * 3 + 2] ?? 0,
  );

export const classifyChannelFace = (
  positions: Float32Array,
  triangle: number,
): ChannelFace => {
  const [a, b, c] = [0, 1, 2].map((i) => pointAt(positions, triangle * 3 + i));
  if (a === undefined || b === undefined || c === undefined) return "wall";
  const normal = cross(sub(b, a), sub(c, a));
  const reach = VERTICAL_COSINE * length(normal);
  if (normal.y > reach) return "surface";
  if (normal.y < -reach) return "bed";
  return "wall";
};

/**
 * Turns the closed water volume in `[first, end)` into a channel: up faces stay
 * water, down faces become the bed, side faces the walls, both reversed inward.
 */
export const shapeChannel = (
  positions: Float32Array,
  materialIds: Uint32Array,
  [first, end]: readonly [number, number],
  materials: {
    readonly surface: number;
    readonly bed: number;
    readonly wall: number;
  },
): void => {
  for (let triangle = first; triangle < end; triangle++) {
    const face = classifyChannelFace(positions, triangle);
    materialIds[triangle] = materials[face];
    if (face === "surface") continue;
    const at = triangle * 9;
    const second = positions.slice(at + 3, at + 6);
    positions.copyWithin(at + 3, at + 6, at + 9);
    positions.set(second, at + 6);
  }
};
