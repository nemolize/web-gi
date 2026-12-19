import type { Vec3 } from "@/gi/math";
import type { InstanceTransform } from "@/gi/mesh-world";

export type Rotation3 = readonly [
  readonly [number, number, number],
  readonly [number, number, number],
  readonly [number, number, number],
];

export const rotationRows = ({ rotation }: InstanceTransform): Rotation3 => {
  const [x, y, z, w] = rotation;
  return [
    [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
    [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
    [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
  ];
};

export const toWorld = (transform: InstanceTransform, local: Vec3): Vec3 => {
  const [r0, r1, r2] = rotationRows(transform);
  const { translation, scale } = transform;
  return {
    x:
      scale * (r0[0] * local.x + r0[1] * local.y + r0[2] * local.z) +
      translation.x,
    y:
      scale * (r1[0] * local.x + r1[1] * local.y + r1[2] * local.z) +
      translation.y,
    z:
      scale * (r2[0] * local.x + r2[1] * local.y + r2[2] * local.z) +
      translation.z,
  };
};

export const toWorldNormal = (transform: InstanceTransform, n: Vec3): Vec3 => {
  const [r0, r1, r2] = rotationRows(transform);
  return {
    x: r0[0] * n.x + r0[1] * n.y + r0[2] * n.z,
    y: r1[0] * n.x + r1[1] * n.y + r1[2] * n.z,
    z: r2[0] * n.x + r2[1] * n.y + r2[2] * n.z,
  };
};

export const toWorldDirection = (
  transform: InstanceTransform,
  d: Vec3,
): Vec3 => {
  const rotated = toWorldNormal(transform, d);
  const { scale } = transform;
  return { x: rotated.x * scale, y: rotated.y * scale, z: rotated.z * scale };
};

export const toLocalDirection = (
  transform: InstanceTransform,
  world: Vec3,
): Vec3 => {
  const [r0, r1, r2] = rotationRows(transform);
  const inverse = 1 / transform.scale;
  return {
    x: (r0[0] * world.x + r1[0] * world.y + r2[0] * world.z) * inverse,
    y: (r0[1] * world.x + r1[1] * world.y + r2[1] * world.z) * inverse,
    z: (r0[2] * world.x + r1[2] * world.y + r2[2] * world.z) * inverse,
  };
};

export const toLocalPoint = (transform: InstanceTransform, world: Vec3): Vec3 =>
  toLocalDirection(transform, {
    x: world.x - transform.translation.x,
    y: world.y - transform.translation.y,
    z: world.z - transform.translation.z,
  });

export type Bounds = { readonly min: Vec3; readonly max: Vec3 };

export const transformedBounds = (
  transform: InstanceTransform,
  local: Bounds,
): Bounds => {
  const min = { x: Infinity, y: Infinity, z: Infinity };
  const max = { x: -Infinity, y: -Infinity, z: -Infinity };
  for (let corner = 0; corner < 8; corner++) {
    const point = toWorld(transform, {
      x: corner & 1 ? local.max.x : local.min.x,
      y: corner & 2 ? local.max.y : local.min.y,
      z: corner & 4 ? local.max.z : local.min.z,
    });
    min.x = Math.min(min.x, point.x);
    min.y = Math.min(min.y, point.y);
    min.z = Math.min(min.z, point.z);
    max.x = Math.max(max.x, point.x);
    max.y = Math.max(max.y, point.y);
    max.z = Math.max(max.z, point.z);
  }
  return { min, max };
};
