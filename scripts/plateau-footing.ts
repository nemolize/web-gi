import type { Piece, SoupTriangle } from "./plateau-city";
import { pieceTriangles, soupTriangle } from "./plateau-city";
import type { GroundHeight, OwnHeight } from "./plateau-drape";

const CELL_METRES = 50;
const BOTTOM_UP_THRESHOLD = -0.5;

type Shape = readonly [number, number, number, number, number, number];
type Footing = { readonly shapes: readonly Shape[]; readonly base: number };

const footingOf = (piece: Piece): Footing => {
  let base = Infinity;
  const shapes: Shape[] = [];
  for (const { corners: k, up } of pieceTriangles(piece)) {
    base = Math.min(base, k[2], k[5], k[8]);
    if (up < BOTTOM_UP_THRESHOLD)
      shapes.push([k[0], k[1], k[3], k[4], k[6], k[7]]);
  }
  if (shapes.length === 0) {
    const [[x0, y0], [x1, y1]] = [piece.min, piece.max];
    shapes.push([x0, y0, x1, y0, x1, y1], [x0, y0, x1, y1, x0, y1]);
  }
  return { shapes, base };
};

const distanceToSegment = (
  [x, y]: readonly [number, number],
  [ax, ay, bx, by]: readonly [number, number, number, number],
): number => {
  const [dx, dy] = [bx - ax, by - ay];
  const length = dx * dx + dy * dy;
  const t = length === 0 ? 0 : ((x - ax) * dx + (y - ay) * dy) / length;
  const along = Math.max(0, Math.min(1, t));
  return Math.hypot(x - (ax + along * dx), y - (ay + along * dy));
};

const distanceToShape = (
  x: number,
  y: number,
  [ax, ay, bx, by, cx, cy]: Shape,
): number => {
  const side = (px: number, py: number, qx: number, qy: number): number =>
    (qx - px) * (y - py) - (qy - py) * (x - px);
  const signs = [
    side(ax, ay, bx, by),
    side(bx, by, cx, cy),
    side(cx, cy, ax, ay),
  ];
  if (signs.every((v) => v >= 0) || signs.every((v) => v <= 0)) return 0;
  return Math.min(
    distanceToSegment([x, y], [ax, ay, bx, by]),
    distanceToSegment([x, y], [bx, by, cx, cy]),
    distanceToSegment([x, y], [cx, cy, ax, ay]),
  );
};

const cellOf = (metres: number): number => Math.floor(metres / CELL_METRES);
const cellKey = (i: number, j: number): string => `${String(i)},${String(j)}`;

/** Lowers terrain near a building to its lowest point, by at most `maxDrop`. */
export const lowerGroundAtFootings = (
  ground: readonly SoupTriangle[],
  buildings: readonly Piece[],
  margin: number,
  maxDrop: number,
): SoupTriangle[] => {
  const cells = new Map<string, Footing[]>();
  for (const piece of buildings) {
    const footing = footingOf(piece);
    const seen = new Set<string>();
    for (const [ax, ay, bx, by, cx, cy] of footing.shapes) {
      const xs = [ax, bx, cx];
      const ys = [ay, by, cy];
      for (
        let i = cellOf(Math.min(...xs) - margin);
        i <= cellOf(Math.max(...xs) + margin);
        i++
      ) {
        for (
          let j = cellOf(Math.min(...ys) - margin);
          j <= cellOf(Math.max(...ys) + margin);
          j++
        ) {
          const key = cellKey(i, j);
          if (seen.has(key)) continue;
          seen.add(key);
          const list = cells.get(key) ?? [];
          list.push(footing);
          cells.set(key, list);
        }
      }
    }
  }
  const lowered = (x: number, y: number, z: number): number => {
    let target = z;
    for (const { shapes, base } of cells.get(cellKey(cellOf(x), cellOf(y))) ??
      []) {
      if (shapes.some((shape) => distanceToShape(x, y, shape) <= margin)) {
        target = Math.min(target, base);
      }
    }
    return Math.max(z - maxDrop, target);
  };
  return ground.map(({ corners: k }) => {
    const flat = [0, 3, 6].flatMap((i) => [
      k[i] ?? 0,
      k[i + 1] ?? 0,
      lowered(k[i] ?? 0, k[i + 1] ?? 0, k[i + 2] ?? 0),
    ]);
    return soupTriangle(flat, 0, 1, 2);
  });
};

/**
 * A road's own height where it sits within `deckClearance` metres of the
 * original ground moves down by the ground's drop there; decks stay.
 */
export const followingLoweredGround =
  (
    before: GroundHeight,
    after: GroundHeight,
    deckClearance: number,
  ): OwnHeight =>
  (x, y, z) => {
    const [was, now] = [before(x, y), after(x, y)];
    return was !== undefined && now !== undefined && z - was <= deckClearance
      ? z - (was - now)
      : z;
  };
