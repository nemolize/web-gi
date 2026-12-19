import { vec3 } from "@/gi/math";
import type { MeshMaterial } from "@/gi/mesh";

const dull = (r: number, g: number, b: number): MeshMaterial => ({
  albedo: vec3(r, g, b),
  emission: vec3(0, 0, 0),
});

// Chosen empirically, no fixed source: a warm white that reads as lit paper and tints what is near.
const PAPER_RADIANCE = vec3(0.3, 0.165, 0.066);
// Chosen empirically, no fixed source: red paper passes mostly long wavelengths, so it glows red-orange.
const RED_PAPER_RADIANCE = vec3(0.42, 0.045, 0.018);

export const MATERIAL_NAMES = [
  "ground",
  "paving",
  "vermilion",
  "darkWood",
  "roofTile",
  "plaster",
  "bronze",
  "lanternPaper",
  "lanternFrame",
  "clothRed",
  "clothWhite",
  "goodsGold",
  "goodsPale",
  "trunk",
  "blossom",
  "water",
  "indigo",
  "cedar",
  "rock",
  "reed",
  "straw",
  "pavingB",
  "pavingC",
  "blossomB",
  "blossomC",
  "paperDim",
  "maple",
  "bamboo",
  "gravel",
  "grass",
  "petal",
  "hill",
  "roofTileB",
  "pastelBlue",
  "lanternPaperRed",
  "bambooCane",
  "lilyPad",
] as const;

export type MaterialName = (typeof MATERIAL_NAMES)[number];

export const MATERIALS: Record<MaterialName, MeshMaterial> = {
  ground: dull(0.075, 0.085, 0.065),
  paving: dull(0.36, 0.35, 0.33),
  vermilion: dull(0.62, 0.1, 0.05),
  darkWood: dull(0.12, 0.08, 0.06),
  roofTile: dull(0.14, 0.15, 0.17),
  plaster: dull(0.78, 0.76, 0.7),
  bronze: dull(0.5, 0.36, 0.14),
  lanternPaper: { albedo: vec3(0.9, 0.6, 0.35), emission: PAPER_RADIANCE },
  lanternFrame: dull(0.05, 0.04, 0.03),
  clothRed: dull(0.7, 0.07, 0.06),
  clothWhite: dull(0.82, 0.8, 0.74),
  goodsGold: dull(0.7, 0.45, 0.14),
  goodsPale: dull(0.85, 0.8, 0.7),
  trunk: dull(0.14, 0.1, 0.09),
  blossom: dull(0.86, 0.6, 0.68),
  water: { ...dull(0.02, 0.03, 0.04), surface: "water" },
  indigo: dull(0.06, 0.1, 0.28),
  cedar: dull(0.04, 0.09, 0.06),
  rock: dull(0.3, 0.3, 0.28),
  reed: dull(0.25, 0.3, 0.12),
  straw: dull(0.55, 0.45, 0.25),
  pavingB: dull(0.31, 0.3, 0.29),
  pavingC: dull(0.42, 0.4, 0.36),
  blossomB: dull(0.9, 0.7, 0.74),
  blossomC: dull(0.8, 0.5, 0.6),
  paperDim: dull(0.7, 0.45, 0.28),
  maple: dull(0.55, 0.12, 0.05),
  bamboo: dull(0.2, 0.32, 0.1),
  gravel: dull(0.28, 0.26, 0.23),
  grass: dull(0.12, 0.2, 0.07),
  petal: dull(0.9, 0.7, 0.76),
  hill: dull(0.05, 0.09, 0.07),
  roofTileB: dull(0.2, 0.18, 0.17),
  pastelBlue: dull(0.55, 0.75, 0.9),
  bambooCane: dull(1, 1, 1),
  lilyPad: dull(0.05, 0.17, 0.04),
  lanternPaperRed: {
    albedo: vec3(0.85, 0.07, 0.04),
    emission: RED_PAPER_RADIANCE,
  },
};

const TEXTURED_PLANTS = [
  "blossom",
  "blossomB",
  "blossomC",
  "maple",
  "cedar",
  "grass",
  "reed",
  "bambooCane",
  "trunk",
  "hill",
] as const satisfies readonly MaterialName[];

for (const name of TEXTURED_PLANTS) MATERIALS[name] = dull(1, 1, 1);

export const materialId = (name: MaterialName): number =>
  MATERIAL_NAMES.indexOf(name);

export const LANTERN_PAPER_ID = materialId("lanternPaper");
export const LANTERN_RED_ID = materialId("lanternPaperRed");
export const LANTERN_FRAME_ID = materialId("lanternFrame");
export const WATER_ID = materialId("water");
export const PAVING_ID = materialId("paving");
