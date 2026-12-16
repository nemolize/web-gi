// One atlas and one set of coordinates from every module that textures triangles.
import type { SourceImage } from "@/gi/mesh-atlas";
import { buildAtlas } from "@/gi/mesh-atlas";
import type { MeshTexture } from "@/gi/mesh-texture";

import type { Layer } from "./plateau-mesh";

export type Uv = readonly [number, number, number, number, number, number];
const NO_UV: Uv = [0, 0, 0, 0, 0, 0];

export type TextureSource = {
  readonly images: ReadonlyMap<number, SourceImage>;
  readonly uvs: ReadonlyMap<Layer, Uv>;
};

/** For `layers` in mesh order. */
export const sceneTexture = (
  materialCount: number,
  layers: readonly Layer[],
  sources: readonly TextureSource[],
): MeshTexture => {
  const images = new Map(sources.flatMap((source) => [...source.images]));
  const distinct = [...new Set(images.values())];
  const atlas = buildAtlas(distinct.map((colour) => ({ colour })));
  return {
    atlasSide: atlas.atlasSide,
    atlas: atlas.atlas,
    tiles: Array.from({ length: materialCount }, (_, id) => {
      const image = images.get(id);
      return image && atlas.tiles[distinct.indexOf(image)];
    }),
    uvs: Float32Array.from(
      layers.flatMap((layer) => {
        const uv = sources
          .map((source) => source.uvs.get(layer))
          .find((found) => found !== undefined);
        if (!uv && images.has(layer.material)) {
          throw new Error("A painted triangle lost its coordinates");
        }
        return uv ?? NO_UV;
      }),
    ),
  };
};
