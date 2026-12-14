import type { Rgb } from "./plateau-mesh";

export const PALETTE = {
  ground: [0.36, 0.34, 0.29],
  wall: [0.72, 0.66, 0.55],
  roof: [0.55, 0.2, 0.12],
  pyramid: [0.88, 0.84, 0.74],
  bridge: [0.8, 0.105, 0.035],
  water: [0.025, 0.105, 0.14],
  park: [0.18, 0.31, 0.12],
  road: [0.09, 0.09, 0.1],
  rail: [0.75, 0.72, 0.65],
  red: [0.6, 0.05, 0.04],
  trim: [0.85, 0.75, 0.5],
  white: [0.86, 0.84, 0.78],
  dark: [0.06, 0.06, 0.07],
  green: [0.1, 0.3, 0.12],
  rock: [0.36, 0.27, 0.18],
  cream: [0.85, 0.66, 0.3],
  pink: [0.82, 0.32, 0.3],
  blue: [0.25, 0.5, 0.78],
  mint: [0.3, 0.68, 0.46],
  glass: [0.36, 0.46, 0.56],
  pine: [0.07, 0.18, 0.08],
  distant: [0.2, 0.15, 0.3],
  coral: [0.85, 0.26, 0.16],
  sage: [0.4, 0.55, 0.25],
  lavender: [0.5, 0.38, 0.75],
  peach: [0.9, 0.5, 0.28],
  teal: [0.1, 0.45, 0.45],
  slate: [0.16, 0.2, 0.38],
  brown: [0.2, 0.1, 0.07],
  wood: [0.42, 0.24, 0.12],
  glassTeal: [0.22, 0.55, 0.55],
  glassRose: [0.7, 0.38, 0.34],
  glassGold: [0.78, 0.6, 0.3],
  window: [0.98, 0.85, 0.45],
} as const satisfies Record<string, Rgb>;

export type Colour = keyof typeof PALETTE;
export type Materials = Readonly<Record<Colour, number>>;

export const ALBEDOS: readonly Rgb[] = Object.values(PALETTE);

function indexNames<T extends object>(table: T): Record<keyof T, number>;
function indexNames(table: object): Record<string, number> {
  return Object.fromEntries(
    Object.keys(table).map((name, index) => [name, index]),
  );
}

export const MATERIALS: Materials = indexNames(PALETTE);
