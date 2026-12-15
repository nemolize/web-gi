import { describe, expect, it } from "vitest";

import { srgbToLinear } from "@/gi/tone";

import { berlinStyle } from "./berlin-style";
import { soupTriangle } from "./plateau-city";
import { cityMaterial } from "./plateau-mesh";
import { FACADE_METRES, windowTiles } from "./window-tiles";

const ROLES = { wall: 1, roof: 2, tiled: 3 };
const style = berlinStyle(4);
const base = [0, 1, 2, 3].map(() => cityMaterial([0.5, 0.5, 0.5]));

// A wall 11.2 m long and 12.8 m high, facing -y.
const wall = {
  material: ROLES.wall,
  triangle: soupTriangle(
    [0, 0, 0, FACADE_METRES.width, 0, 0, 0, 0, FACADE_METRES.height],
    0,
    1,
    2,
  ),
};

const styled = (id: string) =>
  style.building(
    [wall, { ...wall, material: ROLES.roof }, { ...wall, material: 0 }],
    id,
    [0, 0],
    ROLES,
  );

describe("berlinStyle", () => {
  it("repeats the windows once over a facade's width and height", () => {
    const [layer] = styled("A");
    expect(layer?.uv?.map((v) => v || 0)).toEqual([0, 0, 1, 0, 0, 1]);
  });

  it("paints a building the same way every time, and buildings differently", () => {
    expect(styled("A")).toEqual(styled("A"));
    const painted = new Set(
      Array.from(
        { length: 50 },
        (_, i) => styled(`B${String(i)}`)[0]?.material,
      ),
    );
    expect(painted.size).toBeGreaterThan(6);
    expect(styled("A")[2]?.material).toBe(0);
  });

  it("gives each painted wall a window tile that keeps its mean colour", () => {
    const [layer] = styled("A");
    const painted = layer?.material ?? 0;
    const { materials, texture } = style.paint(base, styled("A"));
    const tile = texture.tiles[painted];
    expect(tile).toBeDefined();
    let sum = 0;
    for (let y = 0; y < (tile?.height ?? 0); y++) {
      for (let x = 0; x < (tile?.width ?? 0); x++) {
        const at =
          ((tile?.y ?? 0) + y) * texture.atlasSide + (tile?.x ?? 0) + x;
        sum += srgbToLinear((texture.atlas[at * 4] ?? 0) / 255);
      }
    }
    const means = windowTiles().map(({ meanLinear }) => meanLinear);
    const mean = sum / 256 ** 2;
    expect(means.some((m) => Math.abs(m - mean) < 1e-9)).toBe(true);
    expect(materials[painted]?.albedo.x).toBeLessThanOrEqual(1);
  });

  it("tells walls and crowns from the rest, for their crease angles", () => {
    const [layer, roof] = styled("A");
    expect(style.isWall(layer?.material ?? 0)).toBe(true);
    expect(style.isLeaf(style.leaf(0))).toBe(true);
    expect(style.isWall(style.leaf(0))).toBe(false);
    expect(style.isWall(roof?.material ?? 0)).toBe(false);
  });
});
