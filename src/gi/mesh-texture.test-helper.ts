import type { MeshTexture, MeshTile, Tap } from "@/gi/mesh-texture";
import { bilinearTaps } from "@/gi/mesh-texture";
import { srgbToLinear } from "@/gi/tone";

export type LinearColour = {
  readonly r: number;
  readonly g: number;
  readonly b: number;
};

/** Mirrors `meshTexturedAlbedo`. */
export const blendColour = (
  taps: readonly Tap[],
  byteAt: (offset: number) => number,
): LinearColour => {
  const covered = taps.map(({ at, weight }) => ({
    at,
    weight: weight * (byteAt(at + 3) / 255),
  }));
  const total = covered.reduce((sum, { weight }) => sum + weight, 0);
  const noCoverage = total <= 1e-6;
  const weights = noCoverage
    ? taps
    : covered.map(({ at, weight }) => ({ at, weight: weight / total }));
  const channel = (offset: number): number =>
    weights.reduce(
      (sum, { at, weight }) =>
        sum + weight * srgbToLinear(byteAt(at + offset) / 255),
      0,
    );
  return { r: channel(0), g: channel(1), b: channel(2) };
};

export const sampleMeshColourBilinear = (
  texture: MeshTexture,
  tile: MeshTile,
  u: number,
  v: number,
): LinearColour =>
  blendColour(
    bilinearTaps(tile, texture.atlasSide, u, v),
    (offset) => texture.atlas[offset] ?? 0,
  );
