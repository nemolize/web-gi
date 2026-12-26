// The angular model of the glare (ADR 0025): which Gaussians, how strong, and where each is blurred.

/** The share of light scattered. A choice of look, about a good camera lens's (ADR 0025). */
export const GLARE_STRENGTH = 0.01;
/** Gaussians an octave apart from this sigma up, in the proportions of a fit to the CIE disability
 * glare equation: the long faint tail keeps the halo from ending in a rim. */
export const GLARE_FIRST_SIGMA_DEG = 0.1;
const GLARE_SHAPE = [0.11107, 0.05989, 0.03349, 0.01964, 0.01437];
const SHAPE_TOTAL = GLARE_SHAPE.reduce((sum, share) => sum + share, 0);
export const GLARE_WEIGHTS: readonly number[] = GLARE_SHAPE.map(
  (share) => (share * GLARE_STRENGTH) / SHAPE_TOTAL,
);
export const FINE_PASSES = 2;
/** Level `l` is the render size over `2^l`. */
export const MAX_BASE_LEVEL = 4;
/**
 * Where each Gaussian is blurred and the sigma its pass adds, in that level's texels. The narrow
 * ones run at `level` and the rest one level coarser, each widening the last one at its level.
 */
export const glarePlan = (renderHeight: number, tanHalfFov: number) => {
  const pixels =
    (renderHeight / (2 * tanHalfFov)) *
    Math.tan((GLARE_FIRST_SIGMA_DEG * Math.PI) / 180);
  const level = Math.min(
    Math.max(Math.floor(Math.log2(pixels)), 1),
    MAX_BASE_LEVEL,
  );
  const passes = GLARE_WEIGHTS.map((_, i) => {
    const at = i < FINE_PASSES ? level : level + 1;
    const target = (pixels * 2 ** i) / 2 ** at;
    // Halving and reading back bilinearly already spread a texel by about half a texel.
    const before =
      i === 0 || i === FINE_PASSES ? 0.5 : (pixels * 2 ** (i - 1)) / 2 ** at;
    return {
      level: at,
      sigma: Math.sqrt(Math.max(target * target - before * before, 0.01)),
    };
  });
  return { level, passes };
};

export type GlarePlan = ReturnType<typeof glarePlan>;
