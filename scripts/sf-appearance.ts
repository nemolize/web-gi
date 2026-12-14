import type { Point } from "./nyc-geojson";
import { MATERIALS as M } from "./sf-paint";

const NEIGHBOURHOOD_WALLS: readonly {
  readonly centre: Point;
  readonly walls: readonly number[];
}[] = [
  { centre: [700, -300], walls: [M.coral, M.cream, M.white, M.peach] },
  { centre: [450, -520], walls: [M.blue, M.white, M.mint, M.pink] },
  { centre: [50, -520], walls: [M.pink, M.cream, M.lavender, M.sage] },
  { centre: [-450, -420], walls: [M.cream, M.peach, M.white, M.pink] },
  { centre: [-550, 120], walls: [M.sage, M.cream, M.blue, M.pink] },
  { centre: [-200, 320], walls: [M.lavender, M.cream, M.blue, M.white] },
  { centre: [300, 340], walls: [M.coral, M.cream, M.mint, M.white] },
  { centre: [520, -50], walls: [M.peach, M.sage, M.blue, M.cream] },
];
const GLASS = [
  M.glass,
  M.glassTeal,
  M.glass,
  M.glassRose,
  M.white,
  M.glassGold,
];
const ROOFS = [M.roof, M.roof, M.coral, M.slate, M.teal, M.brown, M.wall];
const TOWER_METRES = 75;
const HIPPED = { belowMetres: 45, corners: 6, idDigitBelow: 6 };

export const paintOf = (
  id: string,
  [x, y]: Point,
  height: number,
): { readonly wall: number; readonly roof: number } => {
  const n = Number(id.slice(-4)) || 0;
  const roof = ROOFS[n % ROOFS.length] ?? M.roof;
  if (height > TOWER_METRES) {
    return { wall: GLASS[n % GLASS.length] ?? M.glass, roof };
  }
  const distance = ({ centre: [cx, cy] }: { readonly centre: Point }) =>
    Math.hypot(x - cx, y - cy);
  const { walls } = NEIGHBOURHOOD_WALLS.reduce((a, b) =>
    distance(b) < distance(a) ? b : a,
  );
  return { wall: walls[n % walls.length] ?? M.wall, roof };
};

const isConvex = (ring: readonly Point[]): boolean => {
  const corners = ring.filter(([x, y], i) => {
    const [nx, ny] = ring[(i + 1) % ring.length] ?? [x, y];
    return x !== nx || y !== ny;
  });
  const turns = corners.map(([x, y], i) => {
    const [bx, by] = corners[(i + 1) % corners.length] ?? [x, y];
    const [cx, cy] = corners[(i + 2) % corners.length] ?? [x, y];
    return Math.sign((bx - x) * (cy - by) - (by - y) * (cx - bx));
  });
  return !(turns.includes(1) && turns.includes(-1));
};

/** A pyramid from the outline's middle only fits a convex, unholed roof. */
export const hasHippedRoof = (
  id: string,
  height: number,
  [shell = [], ...holes]: readonly (readonly Point[])[],
): boolean =>
  height < HIPPED.belowMetres &&
  Number(id.slice(-1)) < HIPPED.idDigitBelow &&
  holes.length === 0 &&
  shell.length <= HIPPED.corners &&
  isConvex(shell);
