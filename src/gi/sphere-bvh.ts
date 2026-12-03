import type { Vec3 } from "@/gi/math";
import type { DiffuseSphere } from "@/gi/scene";

const SPHERE_BVH_MIN_COUNT = 32;
export const usesSphereBvh = (diffuseSphereCount: number): boolean =>
  diffuseSphereCount >= SPHERE_BVH_MIN_COUNT;
const LEAF_SIZE = 4;

type Entry = {
  readonly index: number;
  readonly center: Vec3;
  readonly radius: number;
};

type Node = {
  readonly lo: Vec3;
  readonly hi: Vec3;
  readonly indices: readonly number[];
  end: number;
};

const AXES = ["x", "y", "z"] as const;

export const buildSphereBvh = (
  spheres: readonly DiffuseSphere[],
  firstShape: number,
): readonly Node[] => {
  const nodes: Node[] = [];
  const append = (entries: Entry[]): void => {
    const lo = { x: Infinity, y: Infinity, z: Infinity };
    const hi = { x: -Infinity, y: -Infinity, z: -Infinity };
    for (const { center, radius } of entries) {
      for (const axis of AXES) {
        lo[axis] = Math.min(lo[axis], center[axis] - radius);
        hi[axis] = Math.max(hi[axis], center[axis] + radius);
      }
    }
    const leaf = entries.length <= LEAF_SIZE;
    const node: Node = {
      lo,
      hi,
      indices: leaf ? entries.map(({ index }) => index) : [],
      end: 0,
    };
    nodes.push(node);
    if (!leaf) {
      const width = (axis: keyof Vec3) => hi[axis] - lo[axis];
      const axis = AXES.reduce((best, next) =>
        width(next) > width(best) ? next : best,
      );
      entries.sort((a, b) => a.center[axis] - b.center[axis]);
      const middle = Math.floor(entries.length / 2);
      append(entries.slice(0, middle));
      append(entries.slice(middle));
    }
    node.end = nodes.length;
  };
  if (usesSphereBvh(spheres.length)) {
    append(
      spheres.map(({ center, radius }, index) => ({
        index: firstShape + index,
        center: {
          x: Math.fround(center.x),
          y: Math.fround(center.y),
          z: Math.fround(center.z),
        },
        radius: Math.fround(radius),
      })),
    );
  }
  return nodes;
};
