import type { Bounds } from "@/gi/mesh-instances";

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
