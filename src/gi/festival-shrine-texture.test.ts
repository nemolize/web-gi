import { describe, expect, it } from "vitest";

import { makeFestivalShrineMesh } from "@/gi/festival-shrine";
import { MATERIAL_NAMES } from "@/gi/festival-shrine-materials";
import {
  buildPlantAtlas,
  planarUvs,
  PLANT_TILES,
} from "@/gi/festival-shrine-texture";

const atlas = buildPlantAtlas(610);

describe("Festival shrine plant textures", () => {
  it("gives every plant a tile that lies inside the atlas", () => {
    for (const { name } of PLANT_TILES) {
      const tile = atlas.tiles.get(name);
      expect(tile).toBeDefined();
      if (tile === undefined) continue;
      expect(tile.x + tile.width).toBeLessThanOrEqual(atlas.atlasSide);
      expect(tile.y + tile.height).toBeLessThanOrEqual(atlas.atlasSide);
      expect(MATERIAL_NAMES).toContain(name);
    }
  });

  it("varies within each tile instead of painting one flat colour", () => {
    for (const { name } of PLANT_TILES) {
      const tile = atlas.tiles.get(name);
      if (tile === undefined) continue;
      const seen = new Set<number>();
      for (let y = 0; y < tile.height; y++)
        for (let x = 0; x < tile.width; x++)
          seen.add(
            atlas.atlas[
              ((tile.y + y) * atlas.atlasSide + tile.x + x) * 4 + 1
            ] ?? 0,
          );
      expect(seen.size, name).toBeGreaterThan(8);
    }
  });

  it("leaves holes in the masked tiles and none in the rest", () => {
    for (const { name, masked } of PLANT_TILES) {
      const tile = atlas.tiles.get(name);
      if (tile === undefined) continue;
      let clear = 0;
      for (let y = 0; y < tile.height; y++)
        for (let x = 0; x < tile.width; x++)
          if (
            (atlas.atlas[
              ((tile.y + y) * atlas.atlasSide + tile.x + x) * 4 + 3
            ] ?? 255) < 128
          )
            clear++;
      if (masked) {
        expect(clear, name).toBeGreaterThan(tile.width);
        expect(clear, name).toBeLessThan(tile.width * tile.height * 0.5);
      } else expect(clear, name).toBe(0);
    }
  });

  it("projects a triangle along the axis it faces", () => {
    const ground = [0, 0, 0, 2, 0, 0, 0, 0, 2];
    const wall = [0, 0, 0, 2, 0, 0, 0, 2, 0];
    expect([...planarUvs(ground, [0], () => 1)]).toEqual([0, 0, 2, 0, 0, 2]);
    expect([...planarUvs(wall, [0], () => 1)]).toEqual([0, 0, 2, 0, 0, 2]);
  });

  it("textures the mesh only where a plant material is used", () => {
    const { texture, materialIds, materials } = makeFestivalShrineMesh();
    expect(texture?.uvs.length).toBe(materialIds.length * 6);
    expect(texture?.tiles.length).toBe(materials.length);
    const textured = new Set(
      MATERIAL_NAMES.flatMap((name, i) =>
        texture?.tiles[i] === undefined ? [] : [name],
      ),
    );
    expect([...textured].sort()).toEqual(
      PLANT_TILES.map((tile) => tile.name).sort(),
    );
  });
});
