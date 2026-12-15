// Road markings as texture tiles: thin lines would cost too many triangles.
import type { SourceImage } from "@/gi/mesh-atlas";
import { COLOUR_TILE_SIDE } from "@/gi/mesh-atlas";
import { linearToSrgb } from "@/gi/tone";

// Chosen as plausible reflectances of worn asphalt and paint, no fixed source.
export const ASPHALT_ALBEDO = 0.1;
export const PAINT_ALBEDO = 0.5;
// The MUTCD broken lane line: 10 ft of paint and a 30 ft gap.
export const DASH_PERIOD_METRES = 12;
const DASH_METRES = 3;
// Wider than a real 4 in line, which nearest sampling would lose.
const LINE_TEXELS = 2;
export const BAR_PERIOD_METRES = 1.2;
export const CROSSWALK_DEPTH_METRES = 3;

const SIDE = COLOUR_TILE_SIDE;

/** Under a material of `PAINT_ALBEDO`, unpainted texels read as asphalt. */
const tile = (painted: (x: number, y: number) => boolean): SourceImage => {
  const asphalt = Math.round(255 * linearToSrgb(ASPHALT_ALBEDO / PAINT_ALBEDO));
  const rgba = new Uint8Array(SIDE * SIDE * 4).fill(255);
  for (let y = 0; y < SIDE; y++) {
    for (let x = 0; x < SIDE; x++) {
      if (!painted(x, y)) {
        rgba.fill(asphalt, (y * SIDE + x) * 4, (y * SIDE + x) * 4 + 3);
      }
    }
  }
  return { width: SIDE, height: SIDE, rgba };
};

/** `u` across the whole road, `v` over one dash period. */
export const laneImage = (lanes: number): SourceImage => {
  const lines = Array.from({ length: lanes - 1 }, (_, i) =>
    Math.round(((i + 1) * SIDE) / lanes - LINE_TEXELS / 2),
  );
  const dash = (SIDE * DASH_METRES) / DASH_PERIOD_METRES;
  return tile(
    (x, y) => y < dash && lines.some((at) => x >= at && x < at + LINE_TEXELS),
  );
};

/** Bars along the traffic, `u` over one bar period. */
export const crosswalkImage = (): SourceImage => tile((x) => x < SIDE / 2);
