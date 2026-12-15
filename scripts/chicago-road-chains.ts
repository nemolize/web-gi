import type { Road } from "./chicago-road-network";
import { simplifyPath } from "./lidar-outline";
import type { Point } from "./nyc-geojson";

export const TOLERANCE_METRES = 2;

const keyOf = ([x, y]: Point): string => `${x.toFixed(1)},${y.toFixed(1)}`;

export const chainRoads = (roads: readonly Road[]): Road[] => {
  const kindOf = ({ name, roadClass, divided }: Road) =>
    `${String(roadClass)}:${name}:${String(divided)}`;
  const ends = new Map<string, Road[]>();
  const endKeys = ({ line }: Road) =>
    [line[0], line.at(-1)].flatMap((point) => (point ? [keyOf(point)] : []));
  for (const road of roads) {
    for (const key of endKeys(road)) {
      const id = `${kindOf(road)}|${key}`;
      ends.set(id, [...(ends.get(id) ?? []), road]);
    }
  }
  const used = new Set<Road>();
  const extend = (line: Point[], kind: Road) => {
    for (;;) {
      const tail = line.at(-1);
      if (!tail) return;
      const next = ends
        .get(`${kindOf(kind)}|${keyOf(tail)}`)
        ?.find((road) => !used.has(road));
      if (!next) return;
      used.add(next);
      const forward = keyOf(next.line[0] ?? tail) === keyOf(tail);
      const points = forward ? next.line : [...next.line].reverse();
      line.push(...points.slice(1));
    }
  };
  return roads.flatMap((road) => {
    if (used.has(road)) return [];
    used.add(road);
    const line = [...road.line];
    extend(line, road);
    line.reverse();
    extend(line, road);
    return [{ ...road, line: simplifyPath(line, TOLERANCE_METRES) }];
  });
};
