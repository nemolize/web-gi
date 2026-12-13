import { vec3 } from "@/gi/math";

import type { Layer } from "./plateau-mesh";
import { quad } from "./sf-solids";
import type { Terrain } from "./sf-terrain";

export type Bay = {
  readonly shore: number;
  readonly northReach: number;
  readonly eastReach: number;
};

export const coastLayers = (
  terrain: Terrain,
  { shore, northReach, eastReach }: Bay,
  material: { readonly ground: number; readonly water: number },
): Layer[] => {
  const { west, south, spacing, size, heights } = terrain;
  const top = south + (size - 1) * spacing;
  const right = west + (size - 1) * spacing;
  const layers: Layer[] = [];
  const at = (i: number, j: number): number => heights[j * size + i] ?? 0;
  for (let i = 0; i + 1 < size; i++) {
    const [a, b] = [west + i * spacing, west + (i + 1) * spacing];
    const [c, d] = [south + i * spacing, south + (i + 1) * spacing];
    layers.push(
      ...quad(
        [
          vec3(a, top, at(i, size - 1)),
          vec3(b, top, at(i + 1, size - 1)),
          vec3(b, top + shore, 0),
          vec3(a, top + shore, 0),
        ],
        material.ground,
      ),
      ...quad(
        [
          vec3(right, c, at(size - 1, i)),
          vec3(right + shore, c, 0),
          vec3(right + shore, d, 0),
          vec3(right, d, at(size - 1, i + 1)),
        ],
        material.ground,
      ),
    );
  }
  layers.push(
    ...quad(
      [
        vec3(right, top, at(size - 1, size - 1)),
        vec3(right + shore, top, 0),
        vec3(right + shore, top + shore, 0),
        vec3(right, top + shore, 0),
      ],
      material.ground,
    ),
  );
  const sheet = (x0: number, y0: number, x1: number, y1: number) =>
    quad(
      [vec3(x0, y0, 0), vec3(x1, y0, 0), vec3(x1, y1, 0), vec3(x0, y1, 0)],
      material.water,
    );
  layers.push(
    ...sheet(west, top + shore, right + shore, top + northReach),
    ...sheet(right + shore, south, right + eastReach, top + northReach),
  );
  return layers;
};
