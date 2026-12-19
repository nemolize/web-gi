import { vec3 } from "@/gi/math";
import type { MeshMaterial } from "@/gi/mesh";

const dull = (r: number, g: number, b: number): MeshMaterial => ({
  albedo: vec3(r, g, b),
  emission: vec3(0, 0, 0),
});

// Chosen empirically, no fixed source: a warm white that reads as lit paper and tints what is near.
const PAPER_RADIANCE = vec3(0.3, 0.165, 0.066);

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
] as const;

export type MaterialName = (typeof MATERIAL_NAMES)[number];

export const MATERIALS: Record<MaterialName, MeshMaterial> = {
  ground: dull(0.1, 0.09, 0.08),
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
};

export const materialId = (name: MaterialName): number =>
  MATERIAL_NAMES.indexOf(name);

export const LANTERN_PAPER_ID = materialId("lanternPaper");
export const LANTERN_FRAME_ID = materialId("lanternFrame");
export const WATER_ID = materialId("water");
export const PAVING_ID = materialId("paving");
