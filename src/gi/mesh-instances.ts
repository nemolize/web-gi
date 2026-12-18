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

export const TOP_LEVEL_NODE_FLOATS = 8;

/**
 * Preorder `min.xyz, link, max.xyz, leaf`: a leaf's `link` is its instance id; an
 * inner node's is the index after its subtree, its left child being the next node.
 */
export type TopLevel = {
  readonly nodes: Float32Array;
  readonly nodeCount: number;
};

const AXES = ["x", "y", "z"] as const;

export const buildTopLevel = (boxes: readonly Bounds[]): TopLevel => {
  if (boxes.length === 0) throw new RangeError("A top level needs an instance");
  const nodes = new Float32Array(
    (2 * boxes.length - 1) * TOP_LEVEL_NODE_FLOATS,
  );
  let nodeCount = 0;
  const boxOf = (instance: number): Bounds => {
    const box = boxes[instance];
    if (box === undefined) throw new RangeError(`No bounds for ${instance}`);
    return box;
  };
  const centre = (box: Bounds, axis: (typeof AXES)[number]): number =>
    box.min[axis] + box.max[axis];
  const emit = (ids: number[]): void => {
    const node = nodeCount++;
    const base = node * TOP_LEVEL_NODE_FLOATS;
    const min = { x: Infinity, y: Infinity, z: Infinity };
    const max = { x: -Infinity, y: -Infinity, z: -Infinity };
    for (const id of ids) {
      const box = boxes[id];
      if (box === undefined) continue;
      for (const axis of AXES) {
        min[axis] = Math.min(min[axis], box.min[axis]);
        max[axis] = Math.max(max[axis], box.max[axis]);
      }
    }
    nodes.set([min.x, min.y, min.z], base);
    nodes.set([max.x, max.y, max.z], base + 4);
    const [only] = ids;
    if (ids.length === 1 && only !== undefined) {
      nodes[base + 3] = only;
      nodes[base + 7] = 1;
      return;
    }
    let axis: (typeof AXES)[number] = "x";
    let widest = -Infinity;
    for (const candidate of AXES) {
      let lo = Infinity;
      let hi = -Infinity;
      for (const id of ids) {
        const box = boxes[id];
        if (box === undefined) continue;
        lo = Math.min(lo, centre(box, candidate));
        hi = Math.max(hi, centre(box, candidate));
      }
      if (hi - lo > widest) {
        widest = hi - lo;
        axis = candidate;
      }
    }
    const keyed = ids.map((instance) => ({
      instance,
      key: centre(boxOf(instance), axis),
    }));
    const sorted = keyed
      .sort((a, b) => a.key - b.key || a.instance - b.instance)
      .map(({ instance }) => instance);
    const half = sorted.length >> 1;
    emit(sorted.slice(0, half));
    emit(sorted.slice(half));
    nodes[base + 3] = nodeCount;
  };
  emit(boxes.map((_, id) => id));
  return {
    nodes: nodes.slice(0, nodeCount * TOP_LEVEL_NODE_FLOATS),
    nodeCount,
  };
};
