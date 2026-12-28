// The display the tone curve maps to, and the viewer's visibility threshold (ADR 0024).
// Luminances are in cd/m2.

export const DISPLAY_WHITE = 125;
export const DISPLAY_BLACK = 4;
export const LN_DISPLAY_RANGE = Math.log(DISPLAY_WHITE / DISPLAY_BLACK);

/** Just noticeable difference at adaptation `la`: Ferwerda's fit, Larson et al. table 1. */
export const thresholdAt = (la: number): number => {
  const l = Math.log10(la);
  if (l < -3.94) return 10 ** -2.86;
  if (l < -1.44) return 10 ** ((0.405 * l + 1.6) ** 2.18 - 2.86);
  if (l < -0.0184) return 10 ** (l - 0.395);
  if (l < 1.9) return 10 ** ((0.249 * l + 0.65) ** 2.7 - 0.72);
  return 10 ** (l - 1.255);
};
