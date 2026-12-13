import { vec3 } from "@/gi/math";

import type { Layer } from "./plateau-mesh";
import { beam } from "./sf-solids";

const TOWER_X = 350;
const END_X = 700;
const TOWER_TOP = 260;
const DECK_TOP = 75;
const DECK_DEPTH = 16;
const DECK_WIDTH = 70;
const CABLE_Y = 30;
const CABLE_WIDTH = 10;
const HANGER_WIDTH = 5;
const HANGER_SPACING = 50;
const LEG_WIDTH = 26;
const CROSSBARS = [135, 185, 228, 254];
const CABLE_LOW = DECK_TOP + 12;
const SIDE_SPAN_SAG = 30;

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
  x: number,
  y: number,
  material: number,
  scale = 1,
): Layer[] => {
  const at = (dx: number, dy: number, z: number) =>
    vec3(x + dx * scale, y + dy * scale, z * scale);
  const layers: Layer[] = [];
  const bar = (
    from: ReturnType<typeof vec3>,
    to: ReturnType<typeof vec3>,
    width: number,
    depth: number,
  ) => beam(from, to, width * scale, depth * scale, material);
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
    for (let from = -END_X; from < END_X; from += HANGER_SPACING) {
      const to = from + HANGER_SPACING;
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
