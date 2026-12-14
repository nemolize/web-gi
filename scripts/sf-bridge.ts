import { vec3 } from "@/gi/math";

import type { Point } from "./nyc-geojson";
import type { Layer } from "./plateau-mesh";
import { beam } from "./sf-solids";

const TOWER_X = 265;
const END_X = 500;
const TOWER_TOP = 295;
const DECK_TOP = 72;
const DECK_DEPTH = 16;
const DECK_WIDTH = 55;
const CABLE_Y = 30;
const CABLE_WIDTH = 10;
const HANGER_WIDTH = 5;
const HANGER_SPACING = 53;
const LEG_WIDTH = 26;
const CROSSBARS = [140, 205, 255, 289];
const CABLE_LOW = DECK_TOP + 12;
const SIDE_SPAN_SAG = 30;

// The towers are stations too, so the cable meets their tops.
const CABLE_STATIONS = [
  ...new Set([
    ...Array.from(
      { length: Math.ceil((2 * END_X) / HANGER_SPACING) },
      (_, i) => -END_X + i * HANGER_SPACING,
    ),
    -TOWER_X,
    TOWER_X,
    END_X,
  ]),
].sort((a, b) => a - b);

const cableHeight = (along: number): number => {
  const distance = Math.abs(along);
  if (distance <= TOWER_X) {
    return CABLE_LOW + (TOWER_TOP - CABLE_LOW) * (distance / TOWER_X) ** 2;
  }
  const down = (distance - TOWER_X) / (END_X - TOWER_X);
  return (
    TOWER_TOP +
    (DECK_TOP - TOWER_TOP) * down -
    SIDE_SPAN_SAG * down * (1 - down)
  );
};

export const bridgeLayers = (
  [[ax, ay], [bx, by]]: readonly [Point, Point],
  material: number,
): Layer[] => {
  const span = Math.hypot(bx - ax, by - ay);
  const [ux, uy] = [(bx - ax) / span, (by - ay) / span];
  const stretch = span / (2 * END_X);
  const at = (along: number, across: number, z: number) =>
    vec3(
      (ax + bx) / 2 + ux * along * stretch - uy * across,
      (ay + by) / 2 + uy * along * stretch + ux * across,
      z,
    );
  const layers: Layer[] = [];
  const bar = (
    from: ReturnType<typeof vec3>,
    to: ReturnType<typeof vec3>,
    width: number,
    depth: number,
  ) => beam(from, to, width, depth, material, vec3(ux, uy, 0));
  layers.push(
    ...bar(
      at(-END_X, 0, DECK_TOP - DECK_DEPTH / 2),
      at(END_X, 0, DECK_TOP - DECK_DEPTH / 2),
      DECK_WIDTH,
      DECK_DEPTH,
    ),
  );
  for (const tower of [-TOWER_X, TOWER_X]) {
    for (const leg of [-CABLE_Y, CABLE_Y]) {
      layers.push(
        ...bar(
          at(tower, leg, 0),
          at(tower, leg, TOWER_TOP),
          LEG_WIDTH,
          LEG_WIDTH,
        ),
      );
    }
    for (const height of CROSSBARS) {
      layers.push(
        ...bar(
          at(tower, -CABLE_Y, height),
          at(tower, CABLE_Y, height),
          LEG_WIDTH * 0.7,
          14,
        ),
      );
    }
  }
  for (const end of [-END_X, END_X]) {
    layers.push(...bar(at(end, 0, 0), at(end, 0, DECK_TOP), DECK_WIDTH, 50));
  }
  for (const line of [-CABLE_Y, CABLE_Y]) {
    for (const [i, from] of CABLE_STATIONS.slice(0, -1).entries()) {
      const to = CABLE_STATIONS[i + 1] ?? END_X;
      layers.push(
        ...bar(
          at(from, line, cableHeight(from)),
          at(to, line, cableHeight(to)),
          CABLE_WIDTH,
          CABLE_WIDTH,
        ),
      );
      if (from > -END_X && Math.abs(from) !== TOWER_X) {
        layers.push(
          ...bar(
            at(from, line, DECK_TOP),
            at(from, line, cableHeight(from)),
            HANGER_WIDTH,
            HANGER_WIDTH,
          ),
        );
      }
    }
  }
  return layers;
};
