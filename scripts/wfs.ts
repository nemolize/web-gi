/** Stops unless a WFS answer holds every feature its query matched. */
export const assertWholeAnswer = (
  source: unknown,
  features: number,
  what: string,
): void => {
  const matched =
    typeof source === "object" && source !== null && "numberMatched" in source
      ? source.numberMatched
      : undefined;
  if (matched !== features) {
    throw new Error(
      `The ${what} query was truncated: ${String(features)} of ${String(matched)} features`,
    );
  }
};
