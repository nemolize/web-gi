import { MESH_TILE_MAX } from "@/gi/mesh-texture";
import { srgbToLinear } from "@/gi/tone";

export const TILE_SIDE = MESH_TILE_MAX;
/** The wall a window tile covers: four bays by four storeys, in metres. */
export const FACADE_METRES = { width: 11.2, height: 12.8 };
const BAY_TEXELS = TILE_SIDE / 4;
const FRAME_TEXELS = 3;
const SILL_FROM = 60;
// Grey levels, chosen by eye: softer glass leaves less grain from afar.
const GREY = { wall: 0.93, frame: 1, glass: 0.55, sill: 0.82 };

// The frame of one window within its bay, in texels.
const SHAPES = [
  { left: 20, right: 44, top: 16, bottom: 48 },
  { left: 24, right: 40, top: 8, bottom: 56 },
  { left: 6, right: 58, top: 20, bottom: 46 },
] as const;
export const WINDOW_STYLES = SHAPES.length;

const inside = (
  x: number,
  y: number,
  { left, right, top, bottom }: (typeof SHAPES)[number],
  inset: number,
) =>
  x >= left + inset &&
  x < right - inset &&
  y >= top + inset &&
  y < bottom - inset;

/** One grey RGBA tile per window style, with its mean linear brightness. */
export const windowTiles = () =>
  SHAPES.map((shape) => {
    const pixels = new Uint8Array(TILE_SIDE * TILE_SIDE * 4);
    let sum = 0;
    for (let y = 0; y < TILE_SIDE; y++) {
      for (let x = 0; x < TILE_SIDE; x++) {
        const bx = x % BAY_TEXELS;
        const by = y % BAY_TEXELS;
        let grey = by >= SILL_FROM ? GREY.sill : GREY.wall;
        if (inside(bx, by, shape, 0)) {
          grey = inside(bx, by, shape, FRAME_TEXELS) ? GREY.glass : GREY.frame;
        }
        const byte = Math.round(grey * 255);
        sum += srgbToLinear(byte / 255);
        pixels.set([byte, byte, byte, 255], (y * TILE_SIDE + x) * 4);
      }
    }
    return { pixels, meanLinear: sum / (TILE_SIDE * TILE_SIDE) };
  });
