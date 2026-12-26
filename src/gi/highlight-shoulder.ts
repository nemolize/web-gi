// Keeps the adaptation luminance within 1% of linear. A perceptual choice (ADR 0025).
export const SHOULDER_SOFTNESS = 4;

/** [0, white] onto [0, 1], unit slope at black, in display ranges: asinh (Lupton et al. 2004)
 * plus the linear share that lands `white` on 1, or a clip where asinh alone passes 1. */
export const highlightShoulder = (
  x: number,
  white: number,
  adapted: number,
): number => {
  if (white <= 1) return Math.min(x, 1);
  const softness = SHOULDER_SOFTNESS * adapted;
  const curve = (v: number) => softness * Math.asinh(v / softness);
  const top = curve(white);
  // Softening until `white` fits would pull the midtones down with it.
  const linear = top < 1 ? (1 - top) / (white - top) : 0;
  return Math.min((1 - linear) * curve(x) + linear * x, 1);
};
