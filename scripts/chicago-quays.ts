// Ground the survey found where the shoreline data puts water: quays and piers.
import type { Pair } from "polygon-clipping";
import polygonClipping from "polygon-clipping";

import type { Road } from "./chicago-road-network";
import { roadWidth } from "./chicago-road-network";
import { traceRings } from "./lidar-outline";
import type { Point, Polygon } from "./nyc-geojson";

const CELL_METRES = 3;
// Water returns almost no ground points; a road's quay returns hundreds.
const MIN_RETURNS = 2;

export const groundReturns = (halfWidth: number) => {
  const side = Math.ceil((2 * halfWidth) / CELL_METRES);
  const counts = new Uint8Array(side * side);
  const cellOf = (metres: number) =>
    Math.floor((metres + halfWidth) / CELL_METRES);
  const metresOf = ([i, j]: Point): Point => [
    i * CELL_METRES - halfWidth,
    j * CELL_METRES - halfWidth,
  ];

  return {
    add: (x: number, y: number): void => {
      const i = cellOf(x);
      const j = cellOf(y);
      if (i < 0 || j < 0 || i >= side || j >= side) return;
      counts[j * side + i] = Math.min(255, (counts[j * side + i] ?? 0) + 1);
    },
    besideRoads: (
      roads: readonly Road[],
      blocked: (x: number, y: number) => boolean,
    ): Polygon[] => {
      const found = new Set<number>();
      for (const road of roads) {
        const reach = roadWidth(road) / 2 + CELL_METRES;
        road.line.slice(1).forEach(([bx, by], n) => {
          const [ax, ay] = road.line[n] ?? [bx, by];
          const steps = Math.ceil(Math.hypot(bx - ax, by - ay) / CELL_METRES);
          for (let s = 0; s <= steps; s++) {
            const x = ax + ((bx - ax) * s) / (steps || 1);
            const y = ay + ((by - ay) * s) / (steps || 1);
            for (let dx = -reach; dx <= reach; dx += CELL_METRES) {
              for (let dy = -reach; dy <= reach; dy += CELL_METRES) {
                const i = cellOf(x + dx);
                const j = cellOf(y + dy);
                const at = j * side + i;
                const inside = i >= 0 && j >= 0 && i < side && j < side;
                if (inside && (counts[at] ?? 0) >= MIN_RETURNS) {
                  // Below a bridge, the bank's returns are at the water's level.
                  if (!blocked(x + dx, y + dy)) found.add(at);
                }
              }
            }
          }
        });
      }
      const rings = traceRings([...found], side).map((ring) =>
        ring.map(metresOf),
      );
      const [first, ...others] = rings.map((ring) => [
        [ring.map(([x, y]): Pair => [x, y])],
      ]);
      if (!first) return [];
      return polygonClipping
        .xor(first, ...others)
        .map((polygon) => polygon.map((ring) => ring.slice(0, -1)));
    },
  };
};
