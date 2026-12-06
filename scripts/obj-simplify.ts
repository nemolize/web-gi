import { MeshoptSimplifier } from "meshoptimizer";

export { MeshoptSimplifier };

export type Group = {
  readonly positions: number[];
  readonly uvs: number[];
  readonly indices: number[];
};

export type Reduced = {
  readonly positions: number[];
  readonly uvs: number[];
  readonly materialIds: number[];
};

const SIMPLIFY_ERROR = 0.02;
// Chosen empirically: UV seams stop the stricter bound from reaching the target.
const TEXTURED_SIMPLIFY_ERROR = 0.1;
// Chosen empirically: only foliage-sized masked groups are worth thinning; the rest are small details.
const MIN_THINNED_CARD_TRIANGLES = 5000;
// The owner's choice after a preview: one card in four keeps foliage looking full.
const CARD_KEEP_RATIO = 0.25;
const MAX_RETARGET_PASSES = 8;
const TARGET_OVERSHOOT = 1.05;

/**
 * Keeps one connected piece of geometry in every `round(1 / ratio)`, whole.
 * Pieces are joined by shared positions, so a card split along a UV seam stays one.
 */
export const keepWholeCards = (group: Group, ratio: number): Uint32Array => {
  const vertexCount = group.positions.length / 3;
  const parent = Array.from({ length: vertexCount }, (_, i) => i);
  const find = (v: number): number => {
    let root = v;
    while (parent[root] !== root) root = parent[root] ?? root;
    parent[v] = root;
    return root;
  };
  const byPosition = new Map<string, number>();
  for (let v = 0; v < vertexCount; v++) {
    const key = group.positions.slice(v * 3, v * 3 + 3).join(",");
    const first = byPosition.get(key);
    if (first === undefined) byPosition.set(key, v);
    else parent[find(v)] = find(first);
  }
  for (let t = 0; t < group.indices.length; t += 3) {
    const a = find(group.indices[t] ?? 0);
    parent[find(group.indices[t + 1] ?? 0)] = a;
    parent[find(group.indices[t + 2] ?? 0)] = a;
  }
  const every = Math.max(1, Math.round(1 / ratio));
  const order = new Map<number, number>();
  const kept: number[] = [];
  for (let t = 0; t < group.indices.length; t += 3) {
    const root = find(group.indices[t] ?? 0);
    let card = order.get(root);
    if (card === undefined) {
      card = order.size;
      order.set(root, card);
    }
    if (card % every === 0) kept.push(...group.indices.slice(t, t + 3));
  }
  return Uint32Array.from(kept);
};

const reduceOnce = (
  groups: readonly Group[],
  cards: readonly boolean[],
  textured: boolean,
  ratio: number,
  cardRatio: number,
): Reduced => {
  const out: Reduced = { positions: [], uvs: [], materialIds: [] };
  groups.forEach((group, materialId) => {
    if (group.indices.length === 0) return;
    const positions = Float32Array.from(group.positions);
    const uvs = Float32Array.from(group.uvs);
    let indices = Uint32Array.from(group.indices);
    if (ratio < 1) {
      const wanted = Math.max(3, Math.floor((indices.length * ratio) / 3) * 3);
      if (cards[materialId] === true) {
        if (indices.length / 3 >= MIN_THINNED_CARD_TRIANGLES) {
          indices = Uint32Array.from(keepWholeCards(group, cardRatio));
        }
      } else if (textured) {
        indices = Uint32Array.from(
          MeshoptSimplifier.simplifyWithAttributes(
            indices,
            positions,
            3,
            uvs,
            2,
            [1, 1],
            null,
            wanted,
            TEXTURED_SIMPLIFY_ERROR,
            ["Permissive"],
          )[0],
        );
      } else {
        indices = Uint32Array.from(
          MeshoptSimplifier.simplify(
            indices,
            positions,
            3,
            wanted,
            SIMPLIFY_ERROR,
            [],
          )[0],
        );
      }
    }
    for (const index of indices) {
      out.positions.push(
        positions[index * 3] ?? 0,
        positions[index * 3 + 1] ?? 0,
        positions[index * 3 + 2] ?? 0,
      );
      out.uvs.push(uvs[index * 2] ?? 0, uvs[index * 2 + 1] ?? 0);
    }
    for (let t = 0; t < indices.length / 3; t++)
      out.materialIds.push(materialId);
  });
  return out;
};

// A `cards` (alpha-masked) group is thinned by whole cards at CARD_KEEP_RATIO, never
// decimated; the other groups retarget their ratio because UV seams stop them collapsing.
export const reduceGroups = (
  groups: readonly Group[],
  cards: readonly boolean[],
  textured: boolean,
  targetTriangles: number,
): Reduced => {
  const input = groups.reduce((n, g) => n + g.indices.length / 3, 0);
  let ratio = Math.min(1, targetTriangles / input);
  const cardRatio = CARD_KEEP_RATIO;
  let reduced = reduceOnce(groups, cards, textured, ratio, cardRatio);
  for (
    let pass = 0;
    textured && pass < MAX_RETARGET_PASSES && ratio < 1;
    pass++
  ) {
    const count = reduced.materialIds.length;
    if (count <= targetTriangles * TARGET_OVERSHOOT) break;
    ratio *= targetTriangles / count;
    reduced = reduceOnce(groups, cards, textured, ratio, cardRatio);
  }
  return reduced;
};
