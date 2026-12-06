import { describe, expect, it } from "vitest";

import type { SourceImage } from "@/gi/mesh-atlas";
import { buildAtlas, downscale, MASKED_TILE_SIDE } from "@/gi/mesh-atlas";

const flat = (
  width: number,
  height: number,
  rgba: readonly [number, number, number, number],
): SourceImage => ({
  width,
  height,
  rgba: Uint8Array.from(
    { length: width * height * 4 },
    (_, i) => rgba[i % 4] ?? 0,
  ),
});

describe("downscale", () => {
  it("averages colour in linear light and alpha as coverage", () => {
    const image: SourceImage = {
      width: 2,
      height: 1,
      rgba: Uint8Array.of(0, 0, 0, 255, 255, 255, 255, 0),
    };
    const out = downscale(image, 1, 1);
    expect(out.rgba[3]).toBe(128);
    expect(out.rgba[0]).toBeGreaterThan(170);
    expect(out.rgba[0]).toBeLessThan(200);
  });
});

describe("buildAtlas", () => {
  it("caps colour tiles at 128 px and masked tiles at 256 px, keeping the aspect", () => {
    const { tiles } = buildAtlas([
      { colour: flat(1024, 512, [9, 9, 9, 255]) },
      {
        colour: flat(2048, 1024, [9, 9, 9, 255]),
        mask: flat(64, 64, [0, 0, 0, 255]),
      },
      undefined,
    ]);
    expect(tiles[0]).toMatchObject({ width: 128, height: 64, masked: false });
    expect(tiles[1]).toMatchObject({
      width: MASKED_TILE_SIDE,
      height: 128,
      masked: true,
    });
    expect(tiles[2]).toBeUndefined();
  });

  it("takes alpha from the mask and makes unmasked tiles opaque", () => {
    const { atlas, tiles, atlasSide } = buildAtlas([
      {
        colour: flat(2, 2, [200, 100, 50, 7]),
        mask: flat(2, 2, [0, 0, 0, 90]),
      },
      { colour: flat(2, 2, [1, 2, 3, 7]) },
    ]);
    const alphaAt = (tile: number): number => {
      const t = tiles[tile];
      return atlas[((t?.y ?? 0) * atlasSide + (t?.x ?? 0)) * 4 + 3] ?? -1;
    };
    expect(alphaAt(0)).toBe(90);
    expect(alphaAt(1)).toBe(255);
  });

  it("sizes a mask-only material by its mask, not by the 1 x 1 colour stand-in", () => {
    const mask = flat(64, 64, [0, 0, 0, 255]);
    mask.rgba.fill(0, 0, (64 * 64 * 4) / 2);
    const { tiles } = buildAtlas([
      { colour: flat(1, 1, [255, 255, 255, 255]), mask },
    ]);
    expect(tiles[0]).toMatchObject({ width: 64, height: 64, masked: true });
  });

  it("never overlaps tiles and stays inside the atlas", () => {
    const sources = Array.from({ length: 60 }, (_, i) => ({
      colour: flat(40 + i, 30 + (i % 7) * 10, [i, 0, 0, 255]),
    }));
    const { tiles, atlasSide } = buildAtlas(sources);
    const placed = tiles.flatMap((tile) => (tile ? [tile] : []));
    for (const a of placed) {
      expect(a.x + a.width).toBeLessThanOrEqual(atlasSide);
      expect(a.y + a.height).toBeLessThanOrEqual(atlasSide);
      for (const b of placed) {
        if (a === b) continue;
        const apart =
          a.x + a.width <= b.x ||
          b.x + b.width <= a.x ||
          a.y + a.height <= b.y ||
          b.y + b.height <= a.y;
        expect(apart).toBe(true);
      }
    }
  });

  it("refuses textures that cannot fit 2048 x 2048", () => {
    const sources = Array.from({ length: 80 }, () => ({
      colour: flat(256, 256, [1, 1, 1, 255]),
      mask: flat(16, 16, [0, 0, 0, 255]),
    }));
    expect(() => buildAtlas(sources)).toThrow(/do not fit/);
  });
});
